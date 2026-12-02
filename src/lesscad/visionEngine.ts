import type { WorldBox2D } from './types';
import {
  analyzeCameraFrame,
  cosineDot,
  extractRectifiedDescriptor,
  type Point2D,
  rotateDescriptor180,
  rotateGray90CW,
  TOPOLOGY_DIMS,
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
  topology: Float32Array;
  keywords: string[];
}

export interface VisionCandidate {
  entry: VisionCatalogEntry;
  score: number;
  visualScore: number;
  topologyScore: number;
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
  rejectionReason?: string;
  telemetry: VisionOverlayTelemetry;
  candidates: VisionCandidate[];
  confirmedEntry: VisionCatalogEntry | null;
  evidences: string[];
  processTimeMs: number;
}

export interface VisionEvalOptions {
  enhancePencil?: boolean;
  contrastBoost?: number;
}

export const VISION_MIN_SCORE = 0.45;
export const VISION_TEXT_ONLY_MIN = 0.2;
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
      topology?: number[];
      keywords: string[];
    }>;
  };
  cachedCatalog = raw.entries.map((e) => ({
    ...e,
    edgeGrid: new Float32Array(e.edgeGrid),
    densityGrid: new Float32Array(e.densityGrid),
    topology: new Float32Array(e.topology ?? new Array(TOPOLOGY_DIMS).fill(0)),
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

  const edgeWeight = mode === 'figure' ? 0.54 : 0.68;
  const densWeight = mode === 'figure' ? 0.34 : 0.22;
  const topoWeight = 0.1;

  const scored: VisionCandidate[] = [];

  for (let i = 0; i < catalog.length; i++) {
    const entry = catalog[i];
    // Never let empty template sheets compete in geometric matching
    if (entry.isEmptyTemplate && mode !== 'text') continue;

    let visualScore = 0;
    let topologyScore = 0;
    let rotated180 = false;

    if (mode !== 'text') {
      const t0 = cosineDot(desc.topology, entry.topology);
      const t90 = desc90 ? cosineDot(desc90.topology, entry.topology) : t0;

      const s0 =
        edgeWeight * cosineDot(desc.edgeGrid, entry.edgeGrid) +
        densWeight * cosineDot(desc.densityGrid, entry.densityGrid) +
        topoWeight * t0;
      const s180 =
        edgeWeight * cosineDot(desc180.edgeGrid, entry.edgeGrid) +
        densWeight * cosineDot(desc180.densityGrid, entry.densityGrid) +
        topoWeight * t0;
      const s90 = desc90
        ? edgeWeight * cosineDot(desc90.edgeGrid, entry.edgeGrid) +
          densWeight * cosineDot(desc90.densityGrid, entry.densityGrid) +
          topoWeight * t90
        : 0;
      const s270 = desc270
        ? edgeWeight * cosineDot(desc270.edgeGrid, entry.edgeGrid) +
          densWeight * cosineDot(desc270.densityGrid, entry.densityGrid) +
          topoWeight * t90
        : 0;

      const bestSide = Math.max(s0, s180, s90, s270);
      rotated180 = bestSide === s180 || bestSide === s270;
      visualScore = bestSide;
      topologyScore = bestSide === s90 || bestSide === s270 ? t90 : t0;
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
        textScore = matchedTokens.length / Math.max(2, normTokens.length);
      } else {
        textScore = Math.min(0.28, matchedTokens.length * 0.07);
      }
    }

    const emptyTieBreak = entry.isEmptyTemplate ? -0.02 : 0;
    const total = Math.max(
      0,
      Math.min(1, (mode === 'text' ? textScore : visualScore + textScore) + emptyTieBreak)
    );

    const threshold = mode === 'text' ? VISION_TEXT_ONLY_MIN : VISION_MIN_SCORE;
    const confidenceBand: VisionCandidate['confidenceBand'] =
      total >= 0.65 ? 'Alta' : total >= threshold ? 'Media' : 'Baja';

    scored.push({
      entry,
      score: total,
      visualScore,
      topologyScore,
      textScore,
      rotated180,
      confidenceBand,
      matchedTokens,
    });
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
    mode: VisionSearchMode = 'auto',
    opts: VisionEvalOptions = {}
  ): VisionFrameResult {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const telemetry = analyzeCameraFrame(
      grayFrame,
      frameW,
      frameH,
      opts.enhancePencil ?? true,
      opts.contrastBoost ?? 1.0
    );
    const nowMs = () =>
      Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 10) /
      10;

    if (telemetry.isLowLight) {
      this.reset();
      return {
        stage: 'searching_doc',
        status: 'low_light',
        message: 'Hay poca luz. Ilumina un poquito más la hoja.',
        rejectionReason: 'Luminancia promedio demasiado baja',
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
        rejectionReason: `Nitidez insuficiente (${telemetry.sharpness})`,
        telemetry,
        candidates: [],
        confirmedEntry: null,
        evidences: [],
        processTimeMs: nowMs(),
      };
    }

    // Strict evidence gate: NEVER invent top-3 candidates when no lines or text were found
    if (
      mode !== 'text' &&
      telemetry.lines.length < 3 &&
      telemetry.keypoints.length < 5 &&
      ocrTokens.length === 0
    ) {
      this.reset();
      return {
        stage: 'insufficient',
        status: 'rejected',
        message: 'No encontré una coincidencia fiable. Mejora la luz o acerca el dibujo.',
        rejectionReason: `Evidencia insuficiente (líneas=${telemetry.lines.length}, puntos=${telemetry.keypoints.length})`,
        telemetry,
        candidates: [],
        confirmedEntry: null,
        evidences: [],
        processTimeMs: nowMs(),
      };
    }

    if (mode === 'document' && !telemetry.quad) {
      this.reset();
      return {
        stage: 'searching_doc',
        status: 'searching',
        message: 'Tiquita, apunta hacia la hojita completa.',
        rejectionReason: 'No se detectaron las 4 esquinas del documento',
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
        rejectionReason: 'Sin texto legible detectado aún por OCR',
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
        { x: frameW * 0.04, y: frameH * 0.04 },
        { x: frameW * 0.96, y: frameH * 0.04 },
        { x: frameW * 0.96, y: frameH * 0.96 },
        { x: frameW * 0.04, y: frameH * 0.96 },
      ];
    }

    // Use illumination-normalized gray so shadows & paper tint don't corrupt matching
    const sourceNorm = telemetry.normalizedGray ?? grayFrame;
    const rectified = warpGrayscaleRectified(
      sourceNorm,
      frameW,
      frameH,
      quadPx,
      VISION_RECT_W,
      VISION_RECT_H
    );
    const desc = extractRectifiedDescriptor(rectified, VISION_RECT_W, VISION_RECT_H);

    const rotNorm = rotateGray90CW(sourceNorm, frameW, frameH);
    const rotQuadPx: [Point2D, Point2D, Point2D, Point2D] = [
      { x: frameH - 1 - quadPx[3].y, y: quadPx[3].x },
      { x: frameH - 1 - quadPx[0].y, y: quadPx[0].x },
      { x: frameH - 1 - quadPx[1].y, y: quadPx[1].x },
      { x: frameH - 1 - quadPx[2].y, y: quadPx[2].x },
    ];
    const rectified90 = warpGrayscaleRectified(
      rotNorm,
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
        stage: 'insufficient',
        status: 'rejected',
        message: 'No encontré una coincidencia fiable. Prueba girar o recortar el ejercicio.',
        rejectionReason: `Similitud insuficiente (${best ? best.score.toFixed(2) : '0'} < ${minThresh})`,
        telemetry,
        candidates: [],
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
        rejectionReason: `Margen estrecho entre #1 y #2 (${margin.toFixed(3)})`,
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
