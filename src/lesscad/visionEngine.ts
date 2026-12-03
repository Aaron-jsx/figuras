import type { WorldBox2D } from './types';
import {
  analyzeCameraFrame,
  chamferDistanceTransform,
  computeOrientationHistogram,
  computeOrientedEdgeDescriptor,
  computeSymmetricChamfer,
  cosineDot,
  detectPencilLineSegments,
  extractPencilStrokeMap,
  extractRectifiedDescriptor,
  matchSegmentsRansac,
  type NormSegment,
  ORIENT_DIM,
  type Point2D,
  rasterizeNormSegments,
  rotateDescriptor180,
  rotateGray90CW,
  type SegmentCorrespondence,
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

export interface VisionSubRegionIndex {
  kind: 'tl' | 'tr' | 'bl' | 'br';
  orientGrid: Float32Array;
  orientHist: Float32Array;
  segments: NormSegment[];
  refMask: Uint8Array;
  refDt: Float32Array;
}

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
  orientGrid?: Float32Array;
  orientHist?: Float32Array;
  segments?: NormSegment[];
  refMask?: Uint8Array;
  refDt?: Float32Array;
  subRegions?: VisionSubRegionIndex[];
  keywords: string[];
}

export interface VisionCandidate {
  entry: VisionCatalogEntry;
  score: number;
  visualScore: number;
  topologyScore: number;
  textScore: number;
  chamferScore?: number;
  inlierRatio?: number;
  inliers?: number;
  orientScore?: number;
  matchedRegion?: 'full' | 'tl' | 'tr' | 'bl' | 'br';
  rotationDeg?: 0 | 90 | 180 | 270;
  correspondences?: SegmentCorrespondence[];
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

export const VISION_MIN_SCORE = 0.35;
export const VISION_TEXT_ONLY_MIN = 0.2;
export const VISION_CLEAR_MARGIN = 0.035;
export const VISION_CONFIRM_FRAMES = 3;

const SUB_REGION_BOXES: Array<{
  kind: 'tl' | 'tr' | 'bl' | 'br';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}> = [
  { kind: 'tl', x0: 0.0, y0: 0.0, x1: 0.62, y1: 0.62 },
  { kind: 'tr', x0: 0.38, y0: 0.0, x1: 1.0, y1: 0.62 },
  { kind: 'bl', x0: 0.0, y0: 0.38, x1: 0.62, y1: 1.0 },
  { kind: 'br', x0: 0.38, y0: 0.38, x1: 1.0, y1: 1.0 },
];

let cachedCatalog: VisionCatalogEntry[] | null = null;

function hydrateEntryGeometry(entry: VisionCatalogEntry): VisionCatalogEntry {
  const segs = entry.segments ?? [];
  if (entry.isEmptyTemplate || segs.length < 4) return entry;

  const { mask, stroke } = rasterizeNormSegments(segs, VISION_RECT_W, VISION_RECT_H);
  const refDt = chamferDistanceTransform(mask, VISION_RECT_W, VISION_RECT_H);
  const orientHist = computeOrientationHistogram(segs);
  const orientGrid =
    entry.orientGrid && entry.orientGrid.length === ORIENT_DIM
      ? entry.orientGrid
      : computeOrientedEdgeDescriptor(stroke, VISION_RECT_W, VISION_RECT_H);

  // Build partial sub-region indices for partial-construction matching
  const subRegions: VisionSubRegionIndex[] = [];
  for (const box of SUB_REGION_BOXES) {
    const cw = box.x1 - box.x0;
    const ch = box.y1 - box.y0;
    const subSegs: NormSegment[] = [];
    for (let i = 0; i < segs.length; i++) {
      const [x1, y1, x2, y2] = segs[i];
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5;
      if (mx >= box.x0 && mx <= box.x1 && my >= box.y0 && my <= box.y1) {
        subSegs.push([
          Math.max(0, Math.min(1, (x1 - box.x0) / cw)),
          Math.max(0, Math.min(1, (y1 - box.y0) / ch)),
          Math.max(0, Math.min(1, (x2 - box.x0) / cw)),
          Math.max(0, Math.min(1, (y2 - box.y0) / ch)),
        ]);
      }
    }
    if (subSegs.length < 8) continue;
    const { mask: subMask, stroke: subStroke } = rasterizeNormSegments(
      subSegs,
      VISION_RECT_W,
      VISION_RECT_H
    );
    let pix = 0;
    for (let k = 0; k < subMask.length; k++) pix += subMask[k];
    if (pix < 160) continue;
    subRegions.push({
      kind: box.kind,
      orientGrid: computeOrientedEdgeDescriptor(subStroke, VISION_RECT_W, VISION_RECT_H),
      orientHist: computeOrientationHistogram(subSegs),
      segments: subSegs,
      refMask: subMask,
      refDt: chamferDistanceTransform(subMask, VISION_RECT_W, VISION_RECT_H),
    });
  }

  return {
    ...entry,
    orientGrid,
    orientHist,
    refMask: mask,
    refDt,
    subRegions,
  };
}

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
      orientGrid?: number[];
      segments?: number[];
      keywords: string[];
    }>;
  };
  cachedCatalog = raw.entries.map((e) => {
    const flatSegs = e.segments ?? [];
    const segments: NormSegment[] = [];
    for (let i = 0; i + 3 < flatSegs.length; i += 4) {
      segments.push([
        flatSegs[i] / 255,
        flatSegs[i + 1] / 255,
        flatSegs[i + 2] / 255,
        flatSegs[i + 3] / 255,
      ]);
    }
    return hydrateEntryGeometry({
      ...e,
      edgeGrid: new Float32Array(e.edgeGrid),
      densityGrid: new Float32Array(e.densityGrid),
      topology: new Float32Array(e.topology ?? new Array(TOPOLOGY_DIMS).fill(0)),
      orientGrid: e.orientGrid ? new Float32Array(e.orientGrid) : undefined,
      segments,
    });
  });
  return cachedCatalog;
}

export function clearVisionCatalogMemory(): void {
  cachedCatalog = null;
}

function normalizeOcrTokens(ocrTokens: string[]): string[] {
  return ocrTokens
    .map((t) =>
      t
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
    )
    .filter((t) => t.length >= 2);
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
  const normTokens = normalizeOcrTokens(ocrTokens);

  const edgeWeight = mode === 'figure' ? 0.54 : 0.68;
  const densWeight = mode === 'figure' ? 0.34 : 0.22;
  const topoWeight = 0.1;

  const scored: VisionCandidate[] = [];

  for (let i = 0; i < catalog.length; i++) {
    const entry = catalog[i];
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
        if (entry.keywords.includes(tk)) matchedTokens.push(tk);
      }
      textScore =
        mode === 'text'
          ? matchedTokens.length / Math.max(2, normTokens.length)
          : Math.min(0.28, matchedTokens.length * 0.07);
    }

    const emptyTieBreak = entry.isEmptyTemplate ? -0.02 : 0;
    const total = Math.max(
      0,
      Math.min(1, (mode === 'text' ? textScore : visualScore + textScore) + emptyTieBreak)
    );

    const threshold = mode === 'text' ? VISION_TEXT_ONLY_MIN : 0.45;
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

/**
 * 5-Stage Hybrid Matching over a rectified normalized grayscale buffer across 0/90/180/270 deg:
 *  Stage 1: Oriented Edge Spatial Retrieval (Full sheet + 4 partial sub-regions)
 *  Stage 2: Symmetric Chamfer Distance Transform + Orientation Histogram
 *  Stage 3: 2D Segment RANSAC Geometric Correspondence Verification
 *  Stage 4: Complementary OCR Keyword Evidence
 *  Stage 5: Multi-metric calibrated scoring & confidence classification
 */
export function matchMultiStageRectified(
  rectified0: Uint8Array,
  catalog: VisionCatalogEntry[],
  ocrTokens: string[] = [],
  mode: VisionSearchMode = 'auto'
): VisionCandidate[] {
  const normTokens = normalizeOcrTokens(ocrTokens);
  const hasRichCatalog = catalog.some((c) => c.orientGrid && c.refDt && c.segments?.length);

  if (mode === 'text' || !hasRichCatalog) {
    const desc0 = extractRectifiedDescriptor(rectified0, VISION_RECT_W, VISION_RECT_H);
    const rot90 = rotateGray90CW(rectified0, VISION_RECT_W, VISION_RECT_H);
    const desc90 = extractRectifiedDescriptor(rot90, VISION_RECT_H, VISION_RECT_W);
    return matchDescriptorAgainstCatalog(desc0, catalog, ocrTokens, mode, desc90);
  }

  // Generate 4 orientations: 0, 90, 180, 270
  const rot180 = new Uint8Array(rectified0.length);
  for (let i = 0; i < rectified0.length; i++) {
    rot180[rectified0.length - 1 - i] = rectified0[i];
  }
  const rot90Raw = rotateGray90CW(rectified0, VISION_RECT_W, VISION_RECT_H);
  // Resample 136x192 rotated buffer back into 192x136 canonical aspect for 90/270
  const rot90 = warpGrayscaleRectified(
    rot90Raw,
    VISION_RECT_H,
    VISION_RECT_W,
    [
      { x: 0, y: 0 },
      { x: VISION_RECT_H - 1, y: 0 },
      { x: VISION_RECT_H - 1, y: VISION_RECT_W - 1 },
      { x: 0, y: VISION_RECT_W - 1 },
    ],
    VISION_RECT_W,
    VISION_RECT_H
  );
  const rot270 = new Uint8Array(rot90.length);
  for (let i = 0; i < rot90.length; i++) {
    rot270[rot90.length - 1 - i] = rot90[i];
  }

  const orientations: Array<{ deg: 0 | 90 | 180 | 270; buf: Uint8Array }> = [
    { deg: 0, buf: rectified0 },
    { deg: 270, buf: rot270 },
    { deg: 180, buf: rot180 },
    { deg: 90, buf: rot90 },
  ];

  const bestBySheet = new Map<string, VisionCandidate>();

  for (const { deg, buf } of orientations) {
    const stroke = extractPencilStrokeMap(buf, VISION_RECT_W, VISION_RECT_H);
    const qMask = new Uint8Array(stroke.length);
    let qStrokePix = 0;
    for (let i = 0; i < stroke.length; i++) {
      if (stroke[i] > 0.28) {
        qMask[i] = 1;
        qStrokePix++;
      }
    }
    if (qStrokePix < 20) continue;

    const qOrient = computeOrientedEdgeDescriptor(stroke, VISION_RECT_W, VISION_RECT_H);
    const qSegsRaw = detectPencilLineSegments(buf, VISION_RECT_W, VISION_RECT_H);
    const qSegs: NormSegment[] = qSegsRaw.map((s) => [s.x1, s.y1, s.x2, s.y2]);

    // Stage 1: Fast Stage-1 retrieval across full sheets + partial sub-regions
    const fullHits: Array<{ entry: VisionCatalogEntry; s1: number }> = [];
    const partHits: Array<{
      entry: VisionCatalogEntry;
      sub: VisionSubRegionIndex;
      s1: number;
    }> = [];

    for (let i = 0; i < catalog.length; i++) {
      const entry = catalog[i];
      if (entry.isEmptyTemplate || !entry.orientGrid || !entry.refDt) continue;
      const s1Full = cosineDot(qOrient, entry.orientGrid);
      fullHits.push({ entry, s1: s1Full });

      if (mode === 'figure' || mode === 'auto') {
        const subs = entry.subRegions ?? [];
        for (let j = 0; j < subs.length; j++) {
          const sub = subs[j];
          partHits.push({
            entry,
            sub,
            s1: cosineDot(qOrient, sub.orientGrid),
          });
        }
      }
    }

    fullHits.sort((a, b) => b.s1 - a.s1);
    partHits.sort((a, b) => b.s1 - a.s1);

    const qDt = chamferDistanceTransform(qMask, VISION_RECT_W, VISION_RECT_H);
    const qOrientHist = computeOrientationHistogram(qSegs);

    const evalRegion = (
      entry: VisionCatalogEntry,
      s1: number,
      refMask: Uint8Array,
      refDt: Float32Array,
      refOrientHist: Float32Array,
      refSegs: NormSegment[],
      kind: 'full' | 'tl' | 'tr' | 'bl' | 'br'
    ) => {
      // Stage 2: Symmetric Chamfer + Orientation Histogram
      const ch = computeSymmetricChamfer(qMask, qDt, refMask, refDt);
      const oh = qSegs.length >= 4 ? cosineDot(qOrientHist, refOrientHist) : 0;

      // Stage 3: Geometric Segment RANSAC
      const ransac = matchSegmentsRansac(qSegs, refSegs);

      // Stage 4: Complementary OCR Tokens
      const matchedTokens: string[] = [];
      let textScore = 0;
      if (normTokens.length > 0 && entry.keywords.length > 0) {
        for (const tk of normTokens) {
          if (entry.keywords.includes(tk)) matchedTokens.push(tk);
        }
        textScore = Math.min(0.24, matchedTokens.length * 0.06);
      }

      const partialPenalty = kind === 'full' ? 0 : mode === 'figure' ? -0.035 : -0.075;
      const total = Math.max(
        0,
        Math.min(
          1,
          0.28 * s1 +
            0.42 * ch +
            0.12 * oh +
            0.18 * Math.min(1, ransac.inlierRatio * 1.4) +
            partialPenalty +
            textScore
        )
      );

      const prev = bestBySheet.get(entry.id);
      if (!prev || total > prev.score) {
        const confidenceBand: VisionCandidate['confidenceBand'] =
          total >= 0.52 ? 'Alta' : total >= VISION_MIN_SCORE ? 'Media' : 'Baja';
        bestBySheet.set(entry.id, {
          entry,
          score: total,
          visualScore: s1,
          topologyScore: ch,
          textScore,
          chamferScore: ch,
          inlierRatio: ransac.inlierRatio,
          inliers: ransac.inliers,
          orientScore: oh,
          matchedRegion: kind,
          rotationDeg: deg,
          correspondences: ransac.correspondences,
          rotated180: deg === 180 || deg === 270,
          confidenceBand,
          matchedTokens,
        });
      }
    };

    const topFull = fullHits.slice(0, 14);
    for (const h of topFull) {
      evalRegion(
        h.entry,
        h.s1,
        h.entry.refMask!,
        h.entry.refDt!,
        h.entry.orientHist!,
        h.entry.segments!,
        'full'
      );
    }

    const topPart = partHits.slice(0, mode === 'figure' ? 14 : 10);
    for (const p of topPart) {
      evalRegion(
        p.entry,
        p.s1,
        p.sub.refMask,
        p.sub.refDt,
        p.sub.orientHist,
        p.sub.segments,
        p.sub.kind
      );
    }
  }

  return Array.from(bestBySheet.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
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

    // Strict evidence gate: NEVER invent candidates when no lines or text were found
    if (
      mode !== 'text' &&
      telemetry.lines.length < 6 &&
      telemetry.keypoints.length < 6 &&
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
    } else if (mode === 'document' && telemetry.quad) {
      quadPx = [
        { x: telemetry.quad[0].x * frameW, y: telemetry.quad[0].y * frameH },
        { x: telemetry.quad[1].x * frameW, y: telemetry.quad[1].y * frameH },
        { x: telemetry.quad[2].x * frameW, y: telemetry.quad[2].y * frameH },
        { x: telemetry.quad[3].x * frameW, y: telemetry.quad[3].y * frameH },
      ];
    } else {
      quadPx = [
        { x: frameW * 0.01, y: frameH * 0.01 },
        { x: frameW * 0.99, y: frameH * 0.01 },
        { x: frameW * 0.99, y: frameH * 0.99 },
        { x: frameW * 0.01, y: frameH * 0.99 },
      ];
    }

    const sourceNorm = telemetry.normalizedGray ?? grayFrame;
    const rectified = warpGrayscaleRectified(
      sourceNorm,
      frameW,
      frameH,
      quadPx,
      VISION_RECT_W,
      VISION_RECT_H
    );

    const topCandidates = matchMultiStageRectified(rectified, catalog, ocrTokens, mode);
    const best = topCandidates[0];
    const second = topCandidates[1];

    const minThresh = mode === 'text' ? VISION_TEXT_ONLY_MIN : VISION_MIN_SCORE;
    const failedGeometricConsensus =
      mode !== 'text' &&
      best &&
      best.chamferScore !== undefined &&
      (best.chamferScore < 0.27 ||
        (best.inlierRatio ?? 0) < 0.18 ||
        (best.inliers ?? 0) < 6) &&
      best.matchedTokens.length < 2;

    if (!best || best.score < minThresh || failedGeometricConsensus) {
      this.reset();
      return {
        stage: 'insufficient',
        status: 'rejected',
        message: 'No encontré una coincidencia fiable en el catálogo.',
        rejectionReason: best
          ? `Consenso insuficiente (score=${best.score.toFixed(2)}, chamfer=${(best.chamferScore ?? 0).toFixed(2)}, inliers=${Math.round((best.inlierRatio ?? 0) * 100)}%)`
          : 'Sin candidatos compatibles',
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
    if (best.chamferScore !== undefined) {
      evidences.push(
        `Chamfer ${Math.round(best.chamferScore * 100)}% · ${best.inliers ?? 0} inliers RANSAC`
      );
    }
    if (best.matchedRegion && best.matchedRegion !== 'full') {
      evidences.push(`Subregión parcial (${best.matchedRegion.toUpperCase()})`);
    }
    if (best.matchedTokens.length > 0) {
      evidences.push(`Texto: ${best.matchedTokens.slice(0, 3).join(', ')}`);
    }
    if (best.rotationDeg) {
      evidences.push(`Orientación ${best.rotationDeg}°`);
    }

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
