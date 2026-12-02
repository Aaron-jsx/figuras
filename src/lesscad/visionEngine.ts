import type { WorldBox2D } from './types';
import {
  analyzeCameraFrame,
  cosineDot,
  extractRectifiedDescriptor,
  type Point2D,
  rotateDescriptor180,
  VISION_RECT_H,
  VISION_RECT_W,
  type VisionDescriptor,
  type VisionOverlayTelemetry,
  warpGrayscaleRectified,
} from './visionFeatures';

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
}

export type VisionMatchStatus =
  | 'searching'
  | 'blurry'
  | 'low_light'
  | 'verifying'
  | 'ambiguous'
  | 'confirmed'
  | 'rejected';

export interface VisionFrameResult {
  status: VisionMatchStatus;
  message: string;
  telemetry: VisionOverlayTelemetry;
  candidates: VisionCandidate[];
  confirmedEntry: VisionCatalogEntry | null;
  processTimeMs: number;
}

export const VISION_MIN_SCORE = 0.44;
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
  ocrTokens: string[] = []
): VisionCandidate[] {
  const desc180 = rotateDescriptor180(desc);
  const normTokens = ocrTokens
    .map((t) =>
      t
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
    )
    .filter((t) => t.length >= 2);

  const scored: VisionCandidate[] = new Array(catalog.length);

  for (let i = 0; i < catalog.length; i++) {
    const entry = catalog[i];
    const s0 =
      0.72 * cosineDot(desc.edgeGrid, entry.edgeGrid) +
      0.28 * cosineDot(desc.densityGrid, entry.densityGrid);
    const s180 =
      0.72 * cosineDot(desc180.edgeGrid, entry.edgeGrid) +
      0.28 * cosineDot(desc180.densityGrid, entry.densityGrid);

    const rotated180 = s180 > s0;
    const visualScore = rotated180 ? s180 : s0;

    let textScore = 0;
    if (normTokens.length > 0 && entry.keywords.length > 0) {
      let hits = 0;
      for (const tk of normTokens) {
        if (entry.keywords.includes(tk)) hits++;
      }
      textScore = Math.min(0.22, hits * 0.06);
    }

    // Slightly penalize empty template frames when matching populated drawings
    const templatePenalty = entry.isEmptyTemplate ? -0.08 : 0;
    const total = Math.max(0, Math.min(1, visualScore + textScore + templatePenalty));

    const confidenceBand: VisionCandidate['confidenceBand'] =
      total >= 0.65 ? 'Alta' : total >= VISION_MIN_SCORE ? 'Media' : 'Baja';

    scored[i] = {
      entry,
      score: total,
      visualScore,
      textScore,
      rotated180,
      confidenceBand,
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
    ocrTokens: string[] = []
  ): VisionFrameResult {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const telemetry = analyzeCameraFrame(grayFrame, frameW, frameH);

    if (telemetry.isLowLight) {
      this.reset();
      return {
        status: 'low_light',
        message: 'Tiquita, hay poca luz. Ilumina un poquito más la hoja.',
        telemetry,
        candidates: [],
        confirmedEntry: null,
        processTimeMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
      };
    }

    if (telemetry.isBlurry) {
      return {
        status: 'blurry',
        message: 'Enana, mueve la cámara despacito para que enfoque bien.',
        telemetry,
        candidates: [],
        confirmedEntry: null,
        processTimeMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
      };
    }

    // Rectify sheet quad if detected; otherwise center-crop canonical aspect
    const quadPx: [Point2D, Point2D, Point2D, Point2D] = telemetry.quad
      ? [
          { x: telemetry.quad[0].x * frameW, y: telemetry.quad[0].y * frameH },
          { x: telemetry.quad[1].x * frameW, y: telemetry.quad[1].y * frameH },
          { x: telemetry.quad[2].x * frameW, y: telemetry.quad[2].y * frameH },
          { x: telemetry.quad[3].x * frameW, y: telemetry.quad[3].y * frameH },
        ]
      : [
          { x: frameW * 0.06, y: frameH * 0.08 },
          { x: frameW * 0.94, y: frameH * 0.08 },
          { x: frameW * 0.94, y: frameH * 0.92 },
          { x: frameW * 0.06, y: frameH * 0.92 },
        ];

    const rectified = warpGrayscaleRectified(
      grayFrame,
      frameW,
      frameH,
      quadPx,
      VISION_RECT_W,
      VISION_RECT_H
    );
    const desc = extractRectifiedDescriptor(rectified, VISION_RECT_W, VISION_RECT_H);
    const topCandidates = matchDescriptorAgainstCatalog(desc, catalog, ocrTokens);
    const best = topCandidates[0];
    const second = topCandidates[1];

    const elapsed = Math.round(
      ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 10
    ) / 10;

    if (!best || best.score < VISION_MIN_SCORE) {
      this.reset();
      return {
        status: telemetry.quad ? 'rejected' : 'searching',
        message: telemetry.quad
          ? 'Bot, acércate un poquito o encuadra toda la lámina para reconocerla.'
          : 'Tiquita, apunta la camarita hacia el ejercicio.',
        telemetry,
        candidates: topCandidates.slice(0, 3),
        confirmedEntry: null,
        processTimeMs: elapsed,
      };
    }

    const margin = second ? best.score - second.score : best.score;

    if (margin < VISION_CLEAR_MARGIN && ocrTokens.length === 0) {
      this.reset();
      return {
        status: 'ambiguous',
        message: 'Hay láminas muy parecidas; elige la correcta o acerca más al título.',
        telemetry,
        candidates: topCandidates.slice(0, 3),
        confirmedEntry: null,
        processTimeMs: elapsed,
      };
    }

    if (this.streakId === best.entry.id) {
      this.streakCount++;
    } else {
      this.streakId = best.entry.id;
      this.streakCount = 1;
    }

    if (this.streakCount >= VISION_CONFIRM_FRAMES) {
      return {
        status: 'confirmed',
        message: 'Listooo, encontré tu lámina.',
        telemetry,
        candidates: topCandidates.slice(0, 3),
        confirmedEntry: best.entry,
        processTimeMs: elapsed,
      };
    }

    return {
      status: 'verifying',
      message: 'Creo que ya encontré tu ejercicio, déjame comprobarlo…',
      telemetry,
      candidates: topCandidates.slice(0, 3),
      confirmedEntry: null,
      processTimeMs: elapsed,
    };
  }
}
