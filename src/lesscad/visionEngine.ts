import type { WorldBox2D } from './types';
import {
  analyzeCameraFrame,
  cosineDot,
  extractRectifiedDescriptor,
  type Point2D,
  rotateDescriptor180,
  rotateGray90CW,
  VISION_RECT_H,
  VISION_RECT_W,
  type VisionDescriptor,
  type VisionOverlayTelemetry,
  warpGrayscaleRectified,
} from './visionFeatures';

export type VisionSearchMode = 'auto' | 'document' | 'figure' | 'text' | 'compare';

export type VisionPipelineStage =
  | 'searching_doc'
  | 'doc_located'
  | 'rectifying'
  | 'analyzing_lines'
  | 'recognizing_text'
  | 'comparing_geometry'
  | 'verifying_candidates'
  | 'confirmed'
  | 'insufficient';

export interface VisionCatalogEntry {
  id: string;
  index: number;
  code: string;
  title: string;
  isEmptyTemplate: boolean;
  geometryCount: number;
  bounds: WorldBox2D;
  edgeGrid: Float32Array;
  densityGrid: Float32Array;
  keywords: string[];
}

export interface VisionCandidate {
  entry: VisionCatalogEntry;
  score: number;
  visualScore: number;
  textScore: number;
  rotated180: boolean;
  confidenceBand: 'Alta' | 'Media' | 'Baja';
  matchedTokens: string[];
}

export interface VisionFrameResult {
  stage: VisionPipelineStage;
  status:
    | 'searching'
    | 'blurry'
    | 'low_light'
    | 'verifying'
    | 'ambiguous'
    | 'confirmed'
    | 'rejected';
  message: string;
  telemetry: VisionOverlayTelemetry;
  candidates: VisionCandidate[];
  confirmedEntry: VisionCatalogEntry | null;
  evidences: string[];
  processTimeMs: number;
}

export const VISION_MIN_SCORE = 0.44;
export const VISION_TEXT_ONLY_MIN = 0.18;
export const VISION_CLEAR_MARGIN = 0.045;
export const VISION_CONFIRM_FRAMES = 3;

let cachedCatalog: VisionCatalogEntry[] | null = null;

export async function loadVisionCatalog(): Promise<VisionCatalogEntry[]> {
  if (cachedCatalog) return cachedCatalog;
  const res = await fetch('/vision/calco-vision-index.json');
  if (!res.ok) {
    throw new Error('No se pudo cargar el índice visual de LessCAD Vision.');
  }
  const raw = (await res.json()) as {
    entries: Array<{
      id: string;
      index: number;
      code: string;
      title: string;
      isEmptyTemplate: boolean;
      geometryCount: number;
      bounds: WorldBox2D;
      edgeGrid: number[];
      densityGrid: number[];
      keywords: string[];
    }>;
  };
  cachedCatalog = raw.entries.map((e) => ({
    ...e,
    edgeGrid: new Float32Array(e.edgeGrid),
    densityGrid: new Float32Array(e.densityGrid),
  }));
  return cachedCatalog;
}

export function clearVisionCatalogMemory(): void {
  cachedCatalog = null;
}

export function matchDescriptorAgainstCatalog(
  desc: VisionDescriptor,
  catalog: VisionCatalogEntry[],
  ocrTokens: string[] = [],
  mode: VisionSearchMode = 'auto',
  desc90?: VisionDescriptor | null
): VisionCandidate[] {
  const desc180 = rotateDescriptor180(desc);
  const desc270 = desc90 ? rotateDescriptor180(desc90) : null;
  const normTokens = ocrTokens
    .map((t) =>
      t
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
    )
    .filter((t) => t.length >= 2);

  const edgeWeight = mode === 'figure' ? 0.58 : 0.74;
  const densWeight = 1 - edgeWeight;
  const scored: VisionCandidate[] = new Array(catalog.length);

  for (let i = 0; i < catalog.length; i++) {
    const entry = catalog[i];
    let visualScore = 0;
    let rotated180 = false;

    if (mode !== 'text') {
      const s0 =
        edgeWeight * cosineDot(desc.edgeGrid, entry.edgeGrid) +
        densWeight * cosineDot(desc.densityGrid, entry.densityGrid);
      const s180 =
        edgeWeight * cosineDot(desc180.edgeGrid, entry.edgeGrid) +
        densWeight * cosineDot(desc180.densityGrid, entry.densityGrid);
      const s90 = desc90
        ? edgeWeight * cosineDot(desc90.edgeGrid, entry.edgeGrid) +
          densWeight * cosineDot(desc90.densityGrid, entry.densityGrid)
        : 0;
      const s270 = desc270
        ? edgeWeight * cosineDot(desc270.edgeGrid, entry.edgeGrid) +
          densWeight * cosineDot(desc270.densityGrid, entry.densityGrid)
        : 0;

      const bestSide = Math.max(s0, s180, s90, s270);
      rotated180 = bestSide === s180 || bestSide === s270;
      visualScore = bestSide;
    }

    const matchedTokens: string[] = [];
    let textScore = 0;
    if (normTokens.length > 0 && entry.keywords.length > 0) {
      for (const tk of normTokens) {
        if (entry.keywords.includes(tk)) {
          matchedTokens.push(tk);
        }
      }
      if (mode === 'text') {
        textScore = Math.min(1, matchedTokens.length / Math.max(2, Math.min(5, entry.keywords.length)));
      } else {
        textScore = Math.min(0.24, matchedTokens.length * 0.065);
      }
    }

    const templatePenalty = entry.isEmptyTemplate && mode !== 'text' ? -0.08 : 0;
    const total = Math.max(
      0,
      Math.min(1, (mode === 'text' ? textScore : visualScore + textScore) + templatePenalty)
    );

    const threshold = mode === 'text' ? VISION_TEXT_ONLY_MIN : VISION_MIN_SCORE;
    const confidenceBand: VisionCandidate['confidenceBand'] =
      total >= 0.65 ? 'Alta' : total >= threshold ? 'Media' : 'Baja';

    scored[i] = {
      entry,
      score: total,
      visualScore,
      textScore,
      rotated180,
      confidenceBand,
      matchedTokens,
    };
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 5);
}

export class VisionTemporalTracker {
  private streakId: string | null = null;
  private streakCount = 0;

  public reset(): void {
    this.streakId = null;
    this.streakCount = 0;
  }

  public evaluate(
    grayFrame: Uint8Array,
    frameW: number,
    frameH: number,
    catalog: VisionCatalogEntry[],
    ocrTokens: string[] = [],
    mode: VisionSearchMode = 'auto'
  ): VisionFrameResult {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const telemetry = analyzeCameraFrame(grayFrame, frameW, frameH);
    const nowMs = () =>
      Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 10) /
      10;

    if (telemetry.isLowLight) {
      this.reset();
      return {
        stage: 'searching_doc',
        status: 'low_light',
        message: 'Hay poca luz. Ilumina un poquito más la hoja.',
        telemetry,
        candidates: [],
        confirmedEntry: null,
        evidences: [],
        processTimeMs: nowMs(),
      };
    }

    if (telemetry.isBlurry) {
      return {
        stage: 'searching_doc',
        status: 'blurry',
        message: 'Enana, mueve la cámara despacito para que enfoque bien.',
        telemetry,
        candidates: [],
        confirmedEntry: null,
        evidences: [],
        processTimeMs: nowMs(),
      };
    }

    // Mode-specific ROI selection
    if (mode === 'document' && !telemetry.quad) {
      this.reset();
      return {
        stage: 'searching_doc',
        status: 'searching',
        message: 'Tiquita, apunta hacia la hojita completa.',
        telemetry,
        candidates: [],
        confirmedEntry: null,
        evidences: [],
        processTimeMs: nowMs(),
      };
    }

    if (mode === 'text' && ocrTokens.length === 0) {
      return {
        stage: 'recognizing_text',
        status: 'searching',
        message: 'Enana, déjame ver el nombre del ejercicio.',
        telemetry,
        candidates: [],
        confirmedEntry: null,
        evidences: [],
        processTimeMs: nowMs(),
      };
    }

    let quadPx: [Point2D, Point2D, Point2D, Point2D];
    if (mode === 'figure' && telemetry.figureBox) {
      const fb = telemetry.figureBox;
      quadPx = [
        { x: fb.minX * frameW, y: fb.minY * frameH },
        { x: fb.maxX * frameW, y: fb.minY * frameH },
        { x: fb.maxX * frameW, y: fb.maxY * frameH },
        { x: fb.minX * frameW, y: fb.maxY * frameH },
      ];
    } else if (telemetry.quad) {
      quadPx = [
        { x: telemetry.quad[0].x * frameW, y: telemetry.quad[0].y * frameH },
        { x: telemetry.quad[1].x * frameW, y: telemetry.quad[1].y * frameH },
        { x: telemetry.quad[2].x * frameW, y: telemetry.quad[2].y * frameH },
        { x: telemetry.quad[3].x * frameW, y: telemetry.quad[3].y * frameH },
      ];
    } else {
      quadPx = [
        { x: frameW * 0.06, y: frameH * 0.08 },
        { x: frameW * 0.94, y: frameH * 0.08 },
        { x: frameW * 0.94, y: frameH * 0.92 },
        { x: frameW * 0.06, y: frameH * 0.92 },
      ];
    }

    const rectified = warpGrayscaleRectified(
      grayFrame,
      frameW,
      frameH,
      quadPx,
      VISION_RECT_W,
      VISION_RECT_H
    );
    const desc = extractRectifiedDescriptor(rectified, VISION_RECT_W, VISION_RECT_H);

    // Also evaluate 90°/270° rotated orientation for portrait phone captures
    const rotGray = rotateGray90CW(grayFrame, frameW, frameH);
    const rotQuadPx: [Point2D, Point2D, Point2D, Point2D] = [
      { x: frameH - 1 - quadPx[3].y, y: quadPx[3].x },
      { x: frameH - 1 - quadPx[0].y, y: quadPx[0].x },
      { x: frameH - 1 - quadPx[1].y, y: quadPx[1].x },
      { x: frameH - 1 - quadPx[2].y, y: quadPx[2].x },
    ];
    const rectified90 = warpGrayscaleRectified(
      rotGray,
      frameH,
      frameW,
      rotQuadPx,
      VISION_RECT_W,
      VISION_RECT_H
    );
    const desc90 = extractRectifiedDescriptor(rectified90, VISION_RECT_W, VISION_RECT_H);

    const topCandidates = matchDescriptorAgainstCatalog(
      desc,
      catalog,
      ocrTokens,
      mode,
      desc90
    );
    const best = topCandidates[0];
    const second = topCandidates[1];

    const minThresh = mode === 'text' ? VISION_TEXT_ONLY_MIN : VISION_MIN_SCORE;

    if (!best || best.score < minThresh) {
      this.reset();
      return {
        stage: telemetry.lines.length > 3 ? 'insufficient' : 'searching_doc',
        status: telemetry.quad ? 'rejected' : 'searching',
        message: telemetry.quad
          ? 'Bot, acércate un poquito más para ver los trazos completos.'
          : 'Tiquita, apunta hacia la hojita.',
        telemetry,
        candidates: topCandidates.slice(0, 3),
        confirmedEntry: null,
        evidences: [],
        processTimeMs: nowMs(),
      };
    }

    const margin = second ? best.score - second.score : best.score;
    const clearMargin = mode === 'text' ? 0.08 : VISION_CLEAR_MARGIN;

    if (margin < clearMargin && best.matchedTokens.length === 0) {
      this.reset();
      return {
        stage: 'verifying_candidates',
        status: 'ambiguous',
        message: 'Hay varios ejercicios parecidos. Muéstrame un poquito más de la hoja.',
        telemetry,
        candidates: topCandidates.slice(0, 3),
        confirmedEntry: null,
        evidences: [],
        processTimeMs: nowMs(),
      };
    }

    if (this.streakId === best.entry.id) {
      this.streakCount++;
    } else {
      this.streakId = best.entry.id;
      this.streakCount = 1;
    }

    const evidences: string[] = [];
    if (telemetry.quad) evidences.push('Documento localizado (4 esquinas)');
    if (telemetry.lines.length > 0) {
      evidences.push(
        `${telemetry.lines.length} líneas · ${telemetry.intersections.length} intersecciones`
      );
    }
    if (best.matchedTokens.length > 0) {
      evidences.push(`Texto: ${best.matchedTokens.slice(0, 3).join(', ')}`);
    }
    if (best.rotated180) evidences.push('Orientación corregida (180°)');

    if (this.streakCount >= VISION_CONFIRM_FRAMES) {
      return {
        stage: 'confirmed',
        status: 'confirmed',
        message: 'Listooo, encontré tu lámina.',
        telemetry,
        candidates: topCandidates.slice(0, 3),
        confirmedEntry: best.entry,
        evidences,
        processTimeMs: nowMs(),
      };
    }

    return {
      stage: 'comparing_geometry',
      status: 'verifying',
      message: 'Analizando líneas y verificando candidatos…',
      telemetry,
      candidates: topCandidates.slice(0, 3),
      confirmedEntry: null,
      evidences,
      processTimeMs: nowMs(),
    };
  }
}
