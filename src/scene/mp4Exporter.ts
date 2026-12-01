import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import * as THREE from 'three';
import {
  ActiveFocusInfo,
  PLATONIC_SOLIDS,
  PLATONIC_SOLID_ORDER,
  PlatonicSolidId,
  THREAD_TIER_LEGEND,
  ThreadSubPhase,
} from '../geometry/platonicSolids';
import {
  TEACHER_CLIP_SPECS,
  computeSynchronizedClipTime,
  getTeacherSyncedCameraPose,
} from './teacherClips';

export type ExportScope = 'current' | 'all_solids';
export type ExportPerspective =
  | 'montaje'
  | '3_4'
  | 'lateral'
  | 'superior'
  | 'orbita';
export type ExportQualityPreset = 'fhd30' | 'hd30_ig' | 'fhd60' | 'qhd1440';
export type ExportSpeedPreset = 'slow_fluid' | 'ultra_slow' | 'normal';
export type ExportMaxSizeMb = 8 | 15 | 25 | 50 | 0;

export interface ExportQualitySpec {
  id: ExportQualityPreset;
  label: string;
  badge: string;
  width: number;
  height: number;
  fps: number;
  singleDurationSec: number;
  montageDurationSec: number;
  allSolidsDurationSec: number;
  bitrate: number;
}

export interface ExportSpeedSpec {
  id: ExportSpeedPreset;
  label: string;
  badge: string;
  durationMultiplier: number;
}

export const CHAPTER_INTRO_SEC = 2.4;
export const TEACHER_COMPARE_SEC = 7.6;

export const EXPORT_QUALITY_PRESETS: Record<
  ExportQualityPreset,
  ExportQualitySpec
> = {
  fhd30: {
    id: 'fhd30',
    label: 'Full HD 1080p · 30 fps',
    badge: '1920 × 1080 · Edición didáctica completa',
    width: 1920,
    height: 1080,
    fps: 30,
    singleDurationSec: 74.0,
    montageDurationSec: 84.0,
    allSolidsDurationSec: 880.0,
    bitrate: 7_000_000,
  },
  hd30_ig: {
    id: 'hd30_ig',
    label: 'HD 720p · Instagram Chat',
    badge: '1280 × 720 · Ligero y nítido',
    width: 1280,
    height: 720,
    fps: 30,
    singleDurationSec: 74.0,
    montageDurationSec: 84.0,
    allSolidsDurationSec: 880.0,
    bitrate: 3_600_000,
  },
  fhd60: {
    id: 'fhd60',
    label: 'Full HD 1080p · 60 fps',
    badge: '1920 × 1080 · 60 fps ultra fluido',
    width: 1920,
    height: 1080,
    fps: 60,
    singleDurationSec: 74.0,
    montageDurationSec: 84.0,
    allSolidsDurationSec: 880.0,
    bitrate: 9_500_000,
  },
  qhd1440: {
    id: 'qhd1440',
    label: '2K QHD · 30 fps',
    badge: '2560 × 1440 · Máximo detalle',
    width: 2560,
    height: 1440,
    fps: 30,
    singleDurationSec: 74.0,
    montageDurationSec: 84.0,
    allSolidsDurationSec: 880.0,
    bitrate: 11_000_000,
  },
};

export const EXPORT_SPEED_PRESETS: Record<ExportSpeedPreset, ExportSpeedSpec> =
  {
    slow_fluid: {
      id: 'slow_fluid',
      label: 'Didáctico paso a paso (1.0×)',
      badge: '1 hilo a la vez + pausas entre pasos (~2.5 s/hilo)',
      durationMultiplier: 1.0,
    },
    ultra_slow: {
      id: 'ultra_slow',
      label: 'Ultra detallado (0.7×)',
      badge: 'Máxima calma en cada amarre y tensión (~3.6 s/hilo)',
      durationMultiplier: 1.45,
    },
    normal: {
      id: 'normal',
      label: 'Ágil continuo (1.2×)',
      badge: 'Mantiene todos los pasos y pausas a ritmo ligero',
      durationMultiplier: 0.85,
    },
  };

export interface VideoFrameOverlayInfo {
  title: string;
  greekSubtitle: string;
  specsLine: string;
  stepLabel: string;
  stepInstruction: string;
  stickProgressLabel: string;
  progressRatio: number;
  shotLabel?: string;
  activePathBadge?: string;
  activeSubPhase?: ThreadSubPhase;
  isStepPause?: boolean;
  isRestoringOpacity?: boolean;
}

export interface ChapterIntroInfo {
  chapterNumber: number;
  totalChapters: number;
  solidName: string;
  dualName: string;
  greekSubtitle: string;
  specsLine: string;
}

export interface ExportFrameDirective {
  solidId: PlatonicSolidId;
  assemblyProgress: number;
  cameraProgress: number;
  chapterDurationSec?: number;
  centerY: number;
  distance: number;
  activeFocus?: ActiveFocusInfo;
  isStepPause?: boolean;
  isRestoringOpacity?: boolean;
  applySolidTilt?: (tiltEulerRad: [number, number, number]) => void;
  overlay: VideoFrameOverlayInfo;
  chapterIntro?: ChapterIntroInfo;
  teacherVideo?: HTMLVideoElement | null;
  teacherImage?: HTMLImageElement | null;
  comparisonTitle?: string;
}

export interface ExportVideoOptions {
  scope?: ExportScope;
  solidId?: PlatonicSolidId;
  perspective: ExportPerspective;
  quality?: ExportQualityPreset;
  speed?: ExportSpeedPreset;
  threadCount?: number;
  maxSizeMb?: ExportMaxSizeMb;
  solidSlug?: string;
  onProgress?: (pct: number) => void;
}

export interface ExportVideoResult {
  blob: Blob;
  filename: string;
  format: 'mp4' | 'webm';
  sizeKb: number;
  width: number;
  height: number;
  fps: number;
}

export interface CameraPoseResult {
  position: [number, number, number];
  target: [number, number, number];
  shotIndex?: number;
  shotLabel?: string;
}

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function easeInOutCubic(t: number): number {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

function easeInOutSine(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
}

function lerp3(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  const u = clamp01(t);
  return [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u,
  ];
}

export function getSolidChapterDurationSec(
  solidId: PlatonicSolidId,
  speed: ExportSpeedPreset = 'slow_fluid',
  includeComparison = true,
): number {
  const solid = PLATONIC_SOLIDS[solidId];
  const assemblySec =
    solid.timeline.totalSec * EXPORT_SPEED_PRESETS[speed].durationMultiplier;
  return Number(
    (
      CHAPTER_INTRO_SEC +
      assemblySec +
      (includeComparison ? TEACHER_COMPARE_SEC : 0)
    ).toFixed(1),
  );
}

/**
 * Computes normalized solid assembly progress [0..1] from local chapter progress [0..1].
 * Reserves CHAPTER_INTRO_SEC at start for the slate and TEACHER_COMPARE_SEC at end
 * for the synchronized teacher video comparison, while giving 100% of the middle
 * window to unhurried step-by-step assembly + pauses + full-opacity restoration.
 */
export function computeAssemblyTimelineProgress(
  progress: number,
  speed: ExportSpeedPreset = 'slow_fluid',
  chapterDurationSec?: number,
  includeComparison = true,
): number {
  const u = clamp01(progress);
  if (chapterDurationSec && chapterDurationSec > CHAPTER_INTRO_SEC + (includeComparison ? TEACHER_COMPARE_SEC : 0) + 1) {
    const startAt = CHAPTER_INTRO_SEC / chapterDurationSec;
    const finishAt =
      (chapterDurationSec - (includeComparison ? TEACHER_COMPARE_SEC : 0)) /
      chapterDurationSec;
    return clamp01((u - startAt) / Math.max(1e-4, finishAt - startAt));
  }
  const startAt = 0.028;
  const finishAt = speed === 'normal' ? 0.89 : 0.9;
  return clamp01((u - startAt) / (finishAt - startAt));
}

export function computeChapterSlateOpacity(
  localProgress01: number,
  chapterDurationSec?: number,
): number {
  const u = clamp01(localProgress01);
  if (chapterDurationSec && chapterDurationSec > 8) {
    const tSec = u * chapterDurationSec;
    const holdEnd = CHAPTER_INTRO_SEC * 0.8; // 1.92 s crisp full hold
    const fadeEnd = CHAPTER_INTRO_SEC * 0.96; // 2.30 s crisp 0.38 s exit before sticks begin
    if (tSec <= holdEnd) return 1;
    if (tSec >= fadeEnd) return 0;
    return 1 - easeInOutCubic((tSec - holdEnd) / (fadeEnd - holdEnd));
  }
  if (u <= 0.022) return 1;
  if (u >= 0.032) return 0;
  return 1 - easeInOutCubic((u - 0.022) / 0.01);
}

export function computeComparisonBlend(
  localProgress01: number,
  chapterDurationSec?: number,
): number {
  const u = clamp01(localProgress01);
  if (chapterDurationSec && chapterDurationSec > TEACHER_COMPARE_SEC + 4) {
    const remSec = (1 - u) * chapterDurationSec;
    const enterStart = TEACHER_COMPARE_SEC;
    if (remSec >= enterStart) return 0;
    const elapsed = enterStart - remSec;
    if (elapsed >= 0.35) return 1;
    return easeInOutCubic(elapsed / 0.35);
  }
  if (u <= 0.905) return 0;
  if (u >= 0.912) return 1;
  return easeInOutCubic((u - 0.905) / 0.007);
}

export function computeComparisonClipProgress(
  localProgress01: number,
  chapterDurationSec?: number,
): number {
  const u = clamp01(localProgress01);
  if (chapterDurationSec && chapterDurationSec > TEACHER_COMPARE_SEC + 4) {
    const startU = (chapterDurationSec - TEACHER_COMPARE_SEC) / chapterDurationSec;
    if (u <= startU) return 0;
    return clamp01((u - startU) / Math.max(1e-4, 1 - startU));
  }
  if (u <= 0.905) return 0;
  if (u >= 1) return 1;
  return clamp01((u - 0.905) / 0.095);
}

export function computeMultiSolidSegment(
  clipProgress01: number,
  solidCount = 5,
): { solidIndex: number; segmentProgress: number } {
  const count = Math.max(1, solidCount);
  const u = clamp01(clipProgress01);
  if (u >= 1) {
    return { solidIndex: count - 1, segmentProgress: 1 };
  }
  const scaled = u * count;
  const solidIndex = Math.min(count - 1, Math.floor(scaled));
  const segmentProgress = scaled - solidIndex;
  return { solidIndex, segmentProgress };
}

export function computeWeightedMultiSolidSegment(
  clipProgress01: number,
  weights: number[],
): { solidIndex: number; segmentProgress: number } {
  const safe = weights.length > 0 ? weights : [1];
  const total = safe.reduce((acc, w) => acc + Math.max(0.01, w), 0);
  const u = clamp01(clipProgress01);
  if (u >= 1) {
    return { solidIndex: safe.length - 1, segmentProgress: 1 };
  }

  let acc = 0;
  for (let i = 0; i < safe.length; i++) {
    const span = Math.max(0.01, safe[i]) / total;
    const end = acc + span;
    if (u < end || i === safe.length - 1) {
      return {
        solidIndex: i,
        segmentProgress: clamp01((u - acc) / span),
      };
    }
    acc = end;
  }
  return { solidIndex: safe.length - 1, segmentProgress: 1 };
}

/**
 * Computes an intentional tutorial camera pose that zooms in on active knots/ties,
 * frames full thread paths from face-on/3-4 perspective, and pulls back cleanly
 * during inter-step pauses and opacity restoration.
 */
export function computeGuidedTutorialCameraPose(params: {
  centerY: number;
  distance: number;
  progress: number;
  activeFocus?: ActiveFocusInfo;
  isStepPause?: boolean;
  isRestoringOpacity?: boolean;
}): CameraPoseResult {
  const {
    centerY,
    distance,
    progress,
    activeFocus,
    isStepPause,
    isRestoringOpacity,
  } = params;
  const defaultTarget: [number, number, number] = [0, centerY, 0];
  const heroPos: [number, number, number] = [
    distance * 0.64,
    centerY + distance * 0.36,
    distance * 0.78,
  ];

  if (isRestoringOpacity || progress >= 0.94) {
    return {
      position: heroPos,
      target: defaultTarget,
      shotIndex: 5,
      shotLabel: 'Plano 5/5 · Opacidad restaurada · Figura completa',
    };
  }

  if (isStepPause || !activeFocus) {
    const angle = Math.PI * 0.22 + progress * Math.PI * 0.35;
    const r = distance * 0.94;
    return {
      position: [
        Math.sin(angle) * r,
        centerY + distance * 0.32,
        Math.cos(angle) * r,
      ],
      target: defaultTarget,
      shotIndex: 4,
      shotLabel: 'Pausa · Observa el paso terminado',
    };
  }

  // Build a clear camera vantage facing the active element's outward normal
  // plus a 3/4 lateral & upward bias so 3D depth is always legible.
  const n = activeFocus.outwardNormal;
  const sideBiasX = n[2] * 0.34;
  const sideBiasZ = -n[0] * 0.34;
  let vx = n[0] + sideBiasX + 0.16;
  let vy = Math.max(0.24, n[1] * 0.55 + 0.34);
  let vz = n[2] + sideBiasZ + 0.22;
  const vLen = Math.hypot(vx, vy, vz) || 1;
  vx /= vLen;
  vy /= vLen;
  vz /= vLen;

  const isOuter = activeFocus.phase === 'outer';
  const isDeep =
    activeFocus.phase === 'dual_threads' ||
    activeFocus.phase === 'dual_face_threads' ||
    activeFocus.phase === 'infinite_dual';

  let zoomScale = 0.88;
  let targetBlend = 0.28;
  let shotIndex = 1;
  let shotLabel = 'Plano 1/5 · Armazón exterior con palitos';

  if (isOuter) {
    zoomScale = activeFocus.isMacroTieOff ? 0.78 : 0.92;
    targetBlend = activeFocus.isMacroTieOff ? 0.32 : 0.18;
    shotIndex = 1;
    shotLabel = 'Plano 1/5 · Armazón exterior con palitos';
  } else if (activeFocus.phase === 'face_threads') {
    if (activeFocus.subPhase === 'origin' || activeFocus.subPhase === 'tie') {
      zoomScale = 0.64;
      targetBlend = 0.55;
    } else if (activeFocus.subPhase === 'introduce') {
      zoomScale = 0.74;
      targetBlend = 0.38;
    } else {
      zoomScale = 0.82;
      targetBlend = 0.24;
    }
    shotIndex = 2;
    shotLabel = 'Plano 2/5 · Acercamiento a cara (inicio → centro → amarre)';
  } else if (isDeep) {
    if (activeFocus.subPhase === 'origin' || activeFocus.subPhase === 'tie') {
      zoomScale =
        activeFocus.phase === 'infinite_dual' ? 0.48 : 0.56;
      targetBlend = 0.62;
    } else if (activeFocus.subPhase === 'introduce') {
      zoomScale =
        activeFocus.phase === 'infinite_dual' ? 0.56 : 0.64;
      targetBlend = 0.42;
    } else {
      zoomScale = 0.72;
      targetBlend = 0.26;
    }
    shotIndex = activeFocus.phase === 'dual_threads' ? 3 : 4;
    shotLabel =
      activeFocus.phase === 'dual_threads'
        ? 'Plano 3/5 · Interior Dual 1 (exterior atenuado)'
        : 'Plano 4/5 · Acercamiento al núcleo (3er momento)';
  }

  const target = lerp3(defaultTarget, activeFocus.point, targetBlend);
  const r = distance * zoomScale;
  const camY = Math.max(centerY * 0.28 + 2.5, target[1] + vy * r);
  return {
    position: [target[0] + vx * r, camY, target[2] + vz * r],
    target,
    shotIndex,
    shotLabel,
  };
}

export function getPerspectiveCameraPose(
  perspective: ExportPerspective,
  progress = 0,
  centerY = 8.0,
  distance = 42,
): CameraPoseResult {
  const u = clamp01(progress);
  const target: [number, number, number] = [0, centerY, 0];

  switch (perspective) {
    case 'montaje': {
      if (u < 0.22) {
        const t = easeInOutCubic(u / 0.22);
        return {
          position: lerp3(
            [distance * 0.74, centerY + distance * 0.54, distance * 0.74],
            [distance * 0.56, centerY + distance * 0.32, distance * 0.72],
            t,
          ),
          target: [0, centerY * 0.78, 0],
          shotIndex: 1,
          shotLabel: 'Plano 1/5 · Armazón exterior con palitos',
        };
      }
      if (u < 0.46) {
        const t = easeInOutCubic((u - 0.22) / 0.24);
        return {
          position: lerp3(
            [distance * 0.56, centerY + distance * 0.32, distance * 0.72],
            [-distance * 0.36, centerY + distance * 0.24, distance * 0.62],
            t,
          ),
          target,
          shotIndex: 2,
          shotLabel: 'Plano 2/5 · Red en caras (inicio → centroide → fin)',
        };
      }
      if (u < 0.66) {
        const t = easeInOutSine((u - 0.46) / 0.2);
        const ang = -Math.PI * 0.17 + t * Math.PI * 0.46;
        const r = distance * 0.62;
        return {
          position: [
            Math.sin(ang) * r,
            centerY + distance * (0.24 + Math.sin(t * Math.PI) * 0.14),
            Math.cos(ang) * r,
          ],
          target,
          shotIndex: 3,
          shotLabel: 'Plano 3/5 · Tejido interior Dual 1 (exterior atenuado)',
        };
      }
      if (u < 0.77) {
        const t = easeInOutSine((u - 0.66) / 0.11);
        const ang = Math.PI * 0.29 + t * Math.PI * 0.38;
        const r = distance * 0.54;
        return {
          position: [
            Math.sin(ang) * r,
            centerY + distance * 0.28,
            Math.cos(ang) * r,
          ],
          target,
          shotIndex: 4,
          shotLabel: 'Plano 4/5 · Acercamiento 3er momento (∞)',
        };
      }
      const t = easeInOutCubic((u - 0.77) / 0.23);
      const angStart = Math.PI * 0.67;
      const rStart = distance * 0.54;
      return {
        position: lerp3(
          [
            Math.sin(angStart) * rStart,
            centerY + distance * 0.28,
            Math.cos(angStart) * rStart,
          ],
          [distance * 0.34, centerY + distance * 0.22, distance * 0.88],
          t,
        ),
        target,
        shotIndex: 5,
        shotLabel: 'Plano 5/5 · Opacidad restaurada · Resultado final',
      };
    }
    case 'lateral': {
      const drift = (easeInOutSine(u) - 0.5) * distance * 0.28;
      return {
        position: [drift, centerY + distance * 0.08, distance * 1.05],
        target,
      };
    }
    case 'superior': {
      const rot = easeInOutSine(u) * (Math.PI / 4);
      const r = distance * 0.14;
      return {
        position: [Math.sin(rot) * r, centerY + distance * 1.05, Math.cos(rot) * r],
        target,
      };
    }
    case 'orbita': {
      const eased = easeInOutSine(u);
      const angle = Math.PI * 0.25 + eased * Math.PI * 2;
      const r = distance * 0.94;
      return {
        position: [
          Math.sin(angle) * r,
          centerY + distance * 0.34 + Math.sin(eased * Math.PI * 2) * 3,
          Math.cos(angle) * r,
        ],
        target,
      };
    }
    case '3_4':
    default: {
      const eased = easeInOutSine(u);
      return {
        position: lerp3(
          [distance * 0.72, centerY + distance * 0.42, distance * 0.76],
          [distance * 0.56, centerY + distance * 0.36, distance * 0.82],
          eased,
        ),
        target,
      };
    }
  }
}

export function getClipDurationSec(
  perspective: ExportPerspective,
  _quality: ExportQualityPreset,
  speed: ExportSpeedPreset = 'slow_fluid',
  scope: ExportScope = 'current',
  threadCount = 18,
  solidId?: PlatonicSolidId,
): number {
  if (scope === 'all_solids') {
    const total = PLATONIC_SOLID_ORDER.reduce(
      (sum, id) => sum + getSolidChapterDurationSec(id, speed, true),
      0,
    );
    return Number(total.toFixed(1));
  }
  if (solidId) {
    return getSolidChapterDurationSec(solidId, speed);
  }
  const baseAssembly = 24.0 + Math.round(threadCount * 2.1);
  const extra = perspective === 'montaje' ? 4.0 : 0;
  return Number(
    (
      CHAPTER_INTRO_SEC +
      (baseAssembly + extra) * EXPORT_SPEED_PRESETS[speed].durationMultiplier +
      TEACHER_COMPARE_SEC
    ).toFixed(1),
  );
}

export function getExportRenderSpec(
  quality: ExportQualityPreset,
  _scope: ExportScope,
): { width: number; height: number; fps: number } {
  const spec = EXPORT_QUALITY_PRESETS[quality];
  return { width: spec.width, height: spec.height, fps: spec.fps };
}

/**
 * Computes H.264/WebM encoding bitrate (bps) capped strictly below `maxSizeMb`
 * (or returns `presetBitrate` uncapped when `maxSizeMb === 0`).
 */
export function computeCappedBitrate(
  presetBitrate: number,
  durationSec: number,
  maxSizeMb: ExportMaxSizeMb = 25,
  minBitrateBps = 420_000,
  safetyFactor = 0.86,
): number {
  if (maxSizeMb <= 0) {
    return presetBitrate;
  }
  const maxBytes = maxSizeMb * 1024 * 1024;
  // Reserve headroom for MP4 moov/mdat atoms and IDR keyframe spikes. Real
  // encoders overshoot the target on busy frames, so the all-solids export uses
  // a tighter factor to actually stay below the Instagram limit.
  const targetBits = maxBytes * 8 * safetyFactor;
  const capBps = Math.floor(targetBits / Math.max(1, durationSec));
  return Math.max(minBitrateBps, Math.min(presetBitrate, capBps));
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export function drawChapterIntroCard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alpha: number,
  info: ChapterIntroInfo,
) {
  if (alpha <= 0.01) return;
  const s = height / 1080;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#EAE8E0';
  ctx.fillRect(0, 0, width, height);

  const cardW = Math.min(width - 120 * s, Math.round(1180 * s));
  const cardH = Math.round(360 * s);
  const cardX = Math.round((width - cardW) * 0.5);
  const cardY = Math.round((height - cardH) * 0.5);

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20 * s);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.strokeStyle = '#E4E4E7';
  ctx.stroke();

  drawRoundedRect(ctx, cardX + 36 * s, cardY + 44 * s, 8 * s, cardH - 88 * s, 4 * s);
  ctx.fillStyle = '#991B1B';
  ctx.fill();

  const tx = cardX + 74 * s;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#991B1B';
  ctx.font = `700 ${Math.round(22 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.fillText(
    `FIGURA ${String(info.chapterNumber).padStart(2, '0')} DE ${String(info.totalChapters).padStart(2, '0')} · TUTORIAL PASO A PASO`,
    tx,
    cardY + 50 * s,
  );

  ctx.fillStyle = '#18181B';
  ctx.font = `700 ${Math.round(62 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(`${info.solidName} → ${info.dualName}`, tx, cardY + 98 * s);

  ctx.fillStyle = '#52525B';
  ctx.font = `500 ${Math.round(26 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(info.greekSubtitle, tx, cardY + 188 * s);

  ctx.fillStyle = '#3F3F46';
  ctx.font = `500 ${Math.round(22 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.fillText(info.specsLine, tx, cardY + 258 * s);

  ctx.restore();
}

const SUBPHASE_PILLS: Array<{ id: ThreadSubPhase; label: string }> = [
  { id: 'origin', label: '1. Inicio' },
  { id: 'introduce', label: '2. Recorrido' },
  { id: 'tie', label: '3. Amarre y tensión' },
  { id: 'pause', label: '4. Pausa' },
];

export function drawVideoOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  overlay: VideoFrameOverlayInfo,
) {
  const s = height / 1080;
  const pad = Math.round(44 * s);

  ctx.save();
  ctx.textBaseline = 'top';

  const subtitleText = overlay.greekSubtitle.toUpperCase();
  const subtitleFont = `600 ${Math.round(18 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const specsFont = `500 ${Math.round(20 * s)}px "IBM Plex Mono", ui-monospace, monospace`;

  let tagW = 0;
  if (overlay.shotLabel) {
    ctx.font = `600 ${Math.round(18 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    tagW = ctx.measureText(overlay.shotLabel).width + 36 * s;
  }

  const maxCardW = width - pad * 2 - (tagW > 0 ? tagW + 24 * s : 0);
  const maxInnerTextW = Math.max(420 * s, maxCardW - 72 * s);

  let titleFontSize = Math.round(42 * s);
  ctx.font = `700 ${titleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
  let titleWidth = ctx.measureText(overlay.title).width;
  while (titleWidth > maxInnerTextW && titleFontSize > Math.round(26 * s)) {
    titleFontSize -= Math.max(1, Math.round(2 * s));
    ctx.font = `700 ${titleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    titleWidth = ctx.measureText(overlay.title).width;
  }
  const titleFont = `700 ${titleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

  ctx.font = subtitleFont;
  const subWidth = ctx.measureText(subtitleText).width;
  ctx.font = specsFont;
  const specsWidth = ctx.measureText(overlay.specsLine).width;

  // Colour legend for the four thread tiers (interior tiers are strongly
  // saturated, exterior is deliberately quiet) so the finished video is
  // reproducible without guessing which thread belongs to which moment.
  const legendFont = `500 ${Math.round(14 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const legendDot = 9 * s;
  const legendGap = 16 * s;
  const legendEntries = THREAD_TIER_LEGEND.filter(
    (tier) =>
      tier.id === 'exterior' ||
      tier.id === 'dual' ||
      overlay.title.includes('∞'),
  ).map((tier) => {
    ctx.font = legendFont;
    const label = `${tier.shortLabel} · ${tier.hint}`;
    return {
      hex: `#${tier.hex.toString(16).padStart(6, '0')}`,
      label,
      width: ctx.measureText(label).width + legendDot + 6 * s,
    };
  });
  const legendWidth =
    legendEntries.reduce((sum, e) => sum + e.width, 0) +
    legendGap * Math.max(0, legendEntries.length - 1);

  const neededW =
    Math.max(titleWidth, subWidth, specsWidth, legendWidth) + 74 * s;
  const topCardW = Math.min(
    maxCardW,
    Math.max(Math.round(720 * s), Math.ceil(neededW)),
  );
  const topCardH = Math.round(172 * s);

  // Top-left Title & Geometry Card
  drawRoundedRect(ctx, pad, pad, topCardW, topCardH, 14 * s);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.93)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.strokeStyle = 'rgba(228, 228, 231, 0.95)';
  ctx.stroke();

  drawRoundedRect(
    ctx,
    pad + 18 * s,
    pad + 22 * s,
    6 * s,
    topCardH - 44 * s,
    3 * s,
  );
  ctx.fillStyle = '#991B1B';
  ctx.fill();

  const textX = pad + 40 * s;
  ctx.fillStyle = '#71717A';
  ctx.font = subtitleFont;
  ctx.fillText(subtitleText, textX, pad + 20 * s);

  ctx.fillStyle = '#18181B';
  ctx.font = titleFont;
  ctx.fillText(overlay.title, textX, pad + 48 * s);

  ctx.fillStyle = '#3F3F46';
  ctx.font = specsFont;
  ctx.fillText(overlay.specsLine, textX, pad + 110 * s);

  if (legendEntries.length > 0) {
    ctx.font = legendFont;
    let lx = textX;
    const ly = pad + 142 * s;
    for (const entry of legendEntries) {
      ctx.beginPath();
      ctx.arc(lx + legendDot * 0.5, ly + 7 * s, legendDot * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = entry.hex;
      ctx.fill();
      ctx.fillStyle = '#52525B';
      ctx.fillText(entry.label, lx + legendDot + 6 * s, ly);
      lx += entry.width + legendGap;
    }
  }

  // Top-Right Shot / Phase Tag
  if (overlay.shotLabel) {
    ctx.font = `600 ${Math.round(18 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const tagH = 44 * s;
    const tagX = width - pad - tagW;
    drawRoundedRect(ctx, tagX, pad, tagW, tagH, 10 * s);
    ctx.fillStyle = overlay.isStepPause
      ? 'rgba(180, 83, 9, 0.92)'
      : 'rgba(24, 24, 27, 0.88)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(overlay.shotLabel, tagX + 18 * s, pad + 12 * s);
  }

  // Sub-phase 4-pill strip right under Shot Tag when placing a thread
  if (overlay.activeSubPhase) {
    ctx.font = `600 ${Math.round(14 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
    const pillGap = 8 * s;
    const pillWidths = SUBPHASE_PILLS.map(
      (p) => ctx.measureText(p.label).width + 20 * s,
    );
    const totalPillsW =
      pillWidths.reduce((a, b) => a + b, 0) +
      pillGap * (SUBPHASE_PILLS.length - 1);
    let px = width - pad - totalPillsW;
    const py = pad + 56 * s;
    const ph = 30 * s;
    SUBPHASE_PILLS.forEach((pill, i) => {
      const pw = pillWidths[i];
      const active = pill.id === overlay.activeSubPhase;
      drawRoundedRect(ctx, px, py, pw, ph, 7 * s);
      ctx.fillStyle = active ? '#991B1B' : 'rgba(255, 255, 255, 0.9)';
      ctx.fill();
      if (!active) {
        ctx.lineWidth = Math.max(1, s);
        ctx.strokeStyle = '#D4D4D8';
        ctx.stroke();
      }
      ctx.fillStyle = active ? '#FFFFFF' : '#52525B';
      ctx.fillText(pill.label, px + 10 * s, py + 7 * s);
      px += pw + pillGap;
    });
  }

  // Bottom Step Instruction, Active Thread Trajectory & Stick Counter Bar
  const hasPathBadge = Boolean(overlay.activePathBadge);
  const botW = width - pad * 2;
  const botH = Math.round((hasPathBadge ? 168 : 142) * s);
  const botY = height - pad - botH;
  drawRoundedRect(ctx, pad, botY, botW, botH, 14 * s);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.strokeStyle = 'rgba(228, 228, 231, 0.95)';
  ctx.stroke();

  ctx.fillStyle = overlay.isStepPause ? '#B45309' : '#991B1B';
  ctx.font = `700 ${Math.round(23 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(overlay.stepLabel, pad + 26 * s, botY + 18 * s);

  ctx.font = `600 ${Math.round(23 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
  const countW = ctx.measureText(overlay.stickProgressLabel).width;
  ctx.fillStyle = '#18181B';
  ctx.fillText(
    overlay.stickProgressLabel,
    pad + botW - 26 * s - countW,
    botY + 18 * s,
  );

  let instructionTop = botY + 54 * s;
  if (overlay.activePathBadge) {
    ctx.font = `600 ${Math.round(18 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
    const badgeW = Math.min(
      botW - 52 * s,
      ctx.measureText(overlay.activePathBadge).width + 26 * s,
    );
    drawRoundedRect(ctx, pad + 26 * s, botY + 52 * s, badgeW, 30 * s, 6 * s);
    ctx.fillStyle = '#FEF2F2';
    ctx.fill();
    ctx.fillStyle = '#991B1B';
    ctx.fillText(overlay.activePathBadge, pad + 39 * s, botY + 57 * s);
    instructionTop = botY + 90 * s;
  }

  ctx.fillStyle = '#3F3F46';
  ctx.font = `400 ${Math.round(19 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const lines = wrapTextLines(
    ctx,
    overlay.stepInstruction,
    botW - 56 * s,
    hasPathBadge ? 1 : 2,
  );
  lines.forEach((line, idx) => {
    ctx.fillText(line, pad + 26 * s, instructionTop + idx * 25 * s);
  });

  const barX = pad + 26 * s;
  const barY = botY + botH - 18 * s;
  const barW = botW - 52 * s;
  const barH = 6 * s;
  drawRoundedRect(ctx, barX, barY, barW, barH, 3 * s);
  ctx.fillStyle = '#E4E4E7';
  ctx.fill();

  const fillW = Math.max(0, Math.min(barW, barW * overlay.progressRatio));
  if (fillW > 1) {
    drawRoundedRect(ctx, barX, barY, fillW, barH, 3 * s);
    ctx.fillStyle = '#991B1B';
    ctx.fill();
  }

  ctx.restore();
}

export function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  srcW: number,
  srcH: number,
  dstX: number,
  dstY: number,
  dstW: number,
  dstH: number,
  verticalBias = 0.5,
) {
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return;
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;
  let cropW = srcW;
  let cropH = srcH;
  let cropX = 0;
  let cropY = 0;

  if (srcRatio > dstRatio) {
    cropW = srcH * dstRatio;
    cropX = (srcW - cropW) * 0.5;
  } else {
    cropH = srcW / dstRatio;
    cropY = (srcH - cropH) * verticalBias;
  }

  ctx.drawImage(img, cropX, cropY, cropW, cropH, dstX, dstY, dstW, dstH);
}

export function drawComparisonDiptych(
  ctx: CanvasRenderingContext2D,
  sceneCanvas: HTMLCanvasElement,
  width: number,
  height: number,
  blend: number,
  teacherVideo?: HTMLVideoElement | null,
  teacherImage?: HTMLImageElement | null,
  comparisonTitle?: string,
) {
  if (blend <= 0.01) return;
  const s = height / 1080;
  const pad = Math.round(44 * s);
  const gap = Math.round(28 * s);
  const cardY = Math.round(224 * s);
  const cardH = Math.round(624 * s);
  const cardW = Math.floor((width - pad * 2 - gap) / 2);
  const headerH = Math.round(52 * s);
  const radius = Math.round(14 * s);

  ctx.save();
  ctx.globalAlpha = blend;

  ctx.fillStyle = '#EAE8E0';
  ctx.fillRect(0, 0, width, height);

  const drawPanel = (
    x: number,
    badgeColor: string,
    title: string,
    subBadge: string,
    drawContent: (ix: number, iy: number, iw: number, ih: number) => void,
  ) => {
    drawRoundedRect(ctx, x, cardY, cardW, cardH, radius);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = Math.max(1, 2 * s);
    ctx.strokeStyle = 'rgba(212, 212, 216, 0.95)';
    ctx.stroke();

    ctx.fillStyle = badgeColor;
    ctx.beginPath();
    ctx.arc(x + 24 * s, cardY + headerH * 0.5, 6 * s, 0, Math.PI * 2);
    ctx.fill();

    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#18181B';
    ctx.font = `700 ${Math.round(20 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(title, x + 42 * s, cardY + headerH * 0.5);

    ctx.font = `600 ${Math.round(16 * s)}px "IBM Plex Mono", ui-monospace, monospace`;
    const subW = ctx.measureText(subBadge).width;
    ctx.fillStyle = '#52525B';
    ctx.fillText(subBadge, x + cardW - 22 * s - subW, cardY + headerH * 0.5);

    const innerPad = Math.round(12 * s);
    const ix = x + innerPad;
    const iy = cardY + headerH;
    const iw = cardW - innerPad * 2;
    const ih = cardH - headerH - innerPad;

    ctx.save();
    drawRoundedRect(ctx, ix, iy, iw, ih, 10 * s);
    ctx.clip();
    drawContent(ix, iy, iw, ih);
    ctx.restore();
  };

  drawPanel(
    pad,
    '#991B1B',
    'RECONSTRUCCIÓN 3D (100%)',
    comparisonTitle ? `${comparisonTitle} · Sincronizado` : 'Modelo 3D',
    (ix, iy, iw, ih) => {
      drawImageCover(
        ctx,
        sceneCanvas,
        sceneCanvas.width,
        sceneCanvas.height,
        ix,
        iy,
        iw,
        ih,
        0.46,
      );
    },
  );

  const hasLiveVideo =
    teacherVideo &&
    teacherVideo.readyState >= 2 &&
    teacherVideo.videoWidth > 0 &&
    teacherVideo.videoHeight > 0;

  drawPanel(
    pad + cardW + gap,
    '#047857',
    'VIDEO DEL PROFESOR (ORIGINAL)',
    hasLiveVideo ? 'Movimiento sincronizado' : 'Referencia física',
    (ix, iy, iw, ih) => {
      if (hasLiveVideo && teacherVideo) {
        drawImageCover(
          ctx,
          teacherVideo,
          teacherVideo.videoWidth,
          teacherVideo.videoHeight,
          ix,
          iy,
          iw,
          ih,
          0.48,
        );
      } else if (
        teacherImage &&
        teacherImage.complete &&
        teacherImage.naturalWidth > 0
      ) {
        drawImageCover(
          ctx,
          teacherImage,
          teacherImage.naturalWidth,
          teacherImage.naturalHeight,
          ix,
          iy,
          iw,
          ih,
          0.48,
        );
      } else {
        ctx.fillStyle = '#F4F3EF';
        ctx.fillRect(ix, iy, iw, ih);
        ctx.fillStyle = '#52525B';
        ctx.textBaseline = 'middle';
        ctx.font = `500 ${Math.round(20 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillText('Referencia física del tutorial', ix + 24 * s, iy + ih * 0.5);
      }
    },
  );

  ctx.restore();
}

async function seekVideoToTime(
  video: HTMLVideoElement,
  targetTimeSec: number,
): Promise<void> {
  const duration = Number.isFinite(video.duration) ? video.duration : 4.5;
  const clamped = Math.max(0, Math.min(Math.max(0, duration - 0.04), targetTimeSec));
  if (Math.abs(video.currentTime - clamped) < 0.008 && video.readyState >= 2) {
    return;
  }
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const timer = window.setTimeout(finish, 320);
    video.addEventListener(
      'seeked',
      () => {
        window.clearTimeout(timer);
        finish();
      },
      { once: true },
    );
    try {
      video.currentTime = clamped;
    } catch {
      window.clearTimeout(timer);
      finish();
    }
  });
}

export function buildH264CodecConfigs(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
): VideoEncoderConfig[] {
  const isAbove1080p = width > 1920 || height > 1080;
  const codecs = isAbove1080p
    ? ['avc1.640033', 'avc1.640032', 'avc1.4d0032', 'avc1.64002a']
    : ['avc1.64002a', 'avc1.640028', 'avc1.4d002a', 'avc1.42002a'];

  const configs: VideoEncoderConfig[] = [];
  for (const codec of codecs) {
    configs.push({
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
      bitrateMode: 'variable',
      latencyMode: 'quality',
    });
  }
  for (const codec of codecs) {
    configs.push({
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
      bitrateMode: 'variable',
    });
  }
  for (const codec of codecs) {
    configs.push({ codec, width, height, bitrate, framerate: fps });
  }
  return configs;
}

export async function exportSceneVideo(params: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  prepareFrame: (clipProgress01: number) => ExportFrameDirective;
  restoreAfterExport: () => void;
  options: ExportVideoOptions;
}): Promise<ExportVideoResult> {
  const {
    renderer,
    scene,
    camera,
    prepareFrame,
    restoreAfterExport,
    options,
  } = params;
  const scope = options.scope ?? 'current';
  const quality = options.quality ?? 'fhd30';
  const speed = options.speed ?? 'slow_fluid';
  const threadCount = options.threadCount ?? 18;
  const maxSizeMb = options.maxSizeMb ?? 0;
  const spec = EXPORT_QUALITY_PRESETS[quality];
  const renderSpec = getExportRenderSpec(quality, scope);
  const width = renderSpec.width;
  const height = renderSpec.height;
  const fps = renderSpec.fps;
  const durationSec = getClipDurationSec(
    options.perspective,
    quality,
    speed,
    scope,
    threadCount,
    options.solidId,
  );
  const bitrate = computeCappedBitrate(
    spec.bitrate,
    durationSec,
    maxSizeMb,
    650_000,
    0.86,
  );
  const totalFrames = Math.max(30, Math.round(fps * durationSec));
  const keyFrameEvery = Math.max(30, Math.round(fps * 2.5));
  const slug = options.solidSlug ?? 'solido-platonico';

  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = width;
  compositeCanvas.height = height;
  const ctx = compositeCanvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo de composición 2D.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);
  const prevPixelRatio = renderer.getPixelRatio();
  const prevAspect = camera.aspect;
  const prevPos = camera.position.clone();
  const prevQuat = camera.quaternion.clone();

  // Temporal smoothing state so guided camera glides cinematically across frames
  let smoothedPos: [number, number, number] | null = null;
  let smoothedTarget: [number, number, number] | null = null;
  let lastSolidId: PlatonicSolidId | null = null;
  const dt = 1 / fps;
  const smoothAlpha = 1 - Math.exp(-3.4 * dt);

  const renderCompositeFrame = async (clipProgress: number) => {
    const directive = prepareFrame(clipProgress);
    if (directive.solidId !== lastSolidId) {
      lastSolidId = directive.solidId;
      smoothedPos = null;
      smoothedTarget = null;
    }

    const basePose =
      options.perspective === 'montaje'
        ? computeGuidedTutorialCameraPose({
            centerY: directive.centerY,
            distance: directive.distance,
            progress: directive.assemblyProgress,
            activeFocus: directive.activeFocus,
            isStepPause: directive.isStepPause,
            isRestoringOpacity: directive.isRestoringOpacity,
          })
        : getPerspectiveCameraPose(
            options.perspective,
            directive.cameraProgress,
            directive.centerY,
            directive.distance,
          );

    if (!smoothedPos || !smoothedTarget) {
      smoothedPos = [...basePose.position];
      smoothedTarget = [...basePose.target];
    } else {
      smoothedPos = lerp3(smoothedPos, basePose.position, smoothAlpha);
      smoothedTarget = lerp3(smoothedTarget, basePose.target, smoothAlpha);
    }

    const compareBlend = computeComparisonBlend(
      directive.cameraProgress,
      directive.chapterDurationSec,
    );
    const compareU = computeComparisonClipProgress(
      directive.cameraProgress,
      directive.chapterDurationSec,
    );

    let finalPos = smoothedPos;
    let finalTarget = smoothedTarget;
    let solidTilt: [number, number, number] = [0, 0, 0];

    if (compareBlend > 0.005) {
      const syncedPose = getTeacherSyncedCameraPose(
        directive.solidId,
        compareU,
        directive.centerY,
        directive.distance,
      );
      finalPos = lerp3(smoothedPos, syncedPose.position, compareBlend);
      finalTarget = lerp3(smoothedTarget, syncedPose.target, compareBlend);
      solidTilt = lerp3([0, 0, 0], syncedPose.tiltEulerRad, compareBlend);

      if (directive.teacherVideo && directive.teacherVideo.readyState >= 1) {
        const targetVideoTime = computeSynchronizedClipTime(
          directive.solidId,
          compareU,
          directive.teacherVideo.duration,
        );
        await seekVideoToTime(directive.teacherVideo, targetVideoTime);
      }
    }

    directive.applySolidTilt?.(solidTilt);

    camera.position.set(...finalPos);
    camera.lookAt(...finalTarget);
    camera.updateMatrixWorld();

    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, 0, 0, width, height);

    if (compareBlend > 0.01) {
      drawComparisonDiptych(
        ctx,
        renderer.domElement,
        width,
        height,
        compareBlend,
        directive.teacherVideo,
        directive.teacherImage,
        directive.comparisonTitle,
      );
    }

    const baseShot = directive.overlay.shotLabel ?? basePose.shotLabel;
    const shotLabel =
      compareBlend > 0.35
        ? directive.comparisonTitle
          ? `Comparativa sincronizada · ${directive.comparisonTitle}`
          : 'Comparativa sincronizada · Tu 3D vs. Profe'
        : baseShot;

    const slateAlpha = directive.chapterIntro
      ? computeChapterSlateOpacity(
          directive.cameraProgress,
          directive.chapterDurationSec,
        )
      : 0;

    if (slateAlpha < 0.99) {
      drawVideoOverlay(ctx, width, height, {
        ...directive.overlay,
        shotLabel,
      });
    }

    if (directive.chapterIntro && slateAlpha > 0.01) {
      drawChapterIntroCard(
        ctx,
        width,
        height,
        slateAlpha,
        directive.chapterIntro,
      );
    }
  };

  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    const canUseWebCodecs =
      typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

    if (canUseWebCodecs) {
      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: { codec: 'avc', width, height },
        fastStart: 'in-memory',
      });

      let encodeError: Error | null = null;
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (err) => {
          encodeError = err instanceof Error ? err : new Error(String(err));
        },
      });

      const codecConfigs = buildH264CodecConfigs(width, height, fps, bitrate);
      let chosenConfig: VideoEncoderConfig | null = null;
      for (const cfg of codecConfigs) {
        try {
          const support = await VideoEncoder.isConfigSupported(cfg);
          if (support.supported) {
            chosenConfig = cfg;
            break;
          }
        } catch {
          // Try next H.264 profile
        }
      }

      if (chosenConfig) {
        encoder.configure(chosenConfig);

        for (let i = 0; i < totalFrames; i++) {
          if (encodeError) throw encodeError;
          const clipProgress = i / Math.max(1, totalFrames - 1);
          await renderCompositeFrame(clipProgress);

          const frame = new VideoFrame(compositeCanvas, {
            timestamp: Math.round((i * 1_000_000) / fps),
            duration: Math.round(1_000_000 / fps),
          });
          encoder.encode(frame, { keyFrame: i % keyFrameEvery === 0 });
          frame.close();

          options.onProgress?.(Math.round(((i + 1) / totalFrames) * 95));
          while (encoder.encodeQueueSize > 3) {
            await new Promise((r) => setTimeout(r, 12));
          }
          if (i % 4 === 0) {
            await new Promise((r) => setTimeout(r, 0));
          }
        }

        await encoder.flush();
        encoder.close();
        if (encodeError) throw encodeError;
        muxer.finalize();

        const blob = new Blob([target.buffer], { type: 'video/mp4' });
        options.onProgress?.(100);
        return {
          blob,
          filename: `${slug}-tutorial-${height}p-${fps}fps.mp4`,
          format: 'mp4',
          sizeKb: Math.max(1, Math.round(blob.size / 1024)),
          width,
          height,
          fps,
        };
      }
    }

    const stream = compositeCanvas.captureStream(fps);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: bitrate,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const donePromise = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });

    recorder.start();
    const frameIntervalMs = 1000 / fps;
    for (let i = 0; i < totalFrames; i++) {
      const clipProgress = i / Math.max(1, totalFrames - 1);
      await renderCompositeFrame(clipProgress);
      options.onProgress?.(Math.round(((i + 1) / totalFrames) * 95));
      await new Promise((r) => setTimeout(r, frameIntervalMs));
    }
    recorder.stop();
    const blob = await donePromise;
    options.onProgress?.(100);
    return {
      blob,
      filename: `${slug}-tutorial-${height}p-${fps}fps.webm`,
      format: 'webm',
      sizeKb: Math.max(1, Math.round(blob.size / 1024)),
      width,
      height,
      fps,
    };
  } finally {
    renderer.setPixelRatio(prevPixelRatio);
    if (prevSize.x >= 2 && prevSize.y >= 2) {
      renderer.setSize(prevSize.x, prevSize.y, false);
    }
    camera.aspect = prevAspect;
    camera.position.copy(prevPos);
    camera.quaternion.copy(prevQuat);
    camera.updateProjectionMatrix();
    restoreAfterExport();
  }
}
