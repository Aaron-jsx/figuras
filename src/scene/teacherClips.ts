import type { PlatonicSolidId } from '../geometry/platonicSolids';

export interface TeacherPoseKeyframe {
  u: number;
  azimuthRad: number;
  elevationRad: number;
  tiltEulerRad: [number, number, number];
}

export interface TeacherClipChoreography {
  solidId: PlatonicSolidId;
  videoSrc: string;
  posterSrc: string;
  clipStartSec: number;
  clipEndSec: number;
  /** Timeline weight inside unified 5-solid export (sums to 1.0) */
  timelineWeight: number;
  /** Default tilt [rx, ry, rz] (rad) */
  tiltEulerRad: [number, number, number];
  /** Legacy 3-key azimuth summary [start, mid, end] */
  azimuthRad: [number, number, number];
  /** Legacy 3-key elevation summary [start, mid, end] */
  elevationRad: [number, number, number];
  /** Calibrated multi-keyframe pose trajectory synced to the teacher's hands */
  poseKeyframes: TeacherPoseKeyframe[];
  /** Slight camera distance multiplier for framing parity */
  distanceScale: number;
}

const OCT_BASE_RZ = -Math.atan(Math.SQRT2);

export const TEACHER_CLIP_SPECS: Record<
  PlatonicSolidId,
  TeacherClipChoreography
> = {
  tetraedro: {
    solidId: 'tetraedro',
    videoSrc: '/assets/profe/tetraedro.mp4',
    posterSrc: '/assets/profe/tetraedro.jpg',
    clipStartSec: 0.15,
    clipEndSec: 4.55,
    timelineWeight: 0.09,
    tiltEulerRad: [0, 0, 0],
    azimuthRad: [-1.42, -1.56, -0.78],
    elevationRad: [0.1, 0.16, 0.2],
    poseKeyframes: [
      { u: 0.0, azimuthRad: -1.4, elevationRad: 0.08, tiltEulerRad: [0.04, 0, 0] },
      { u: 0.25, azimuthRad: -1.55, elevationRad: 0.14, tiltEulerRad: [0, 0, 0] },
      { u: 0.55, azimuthRad: -1.58, elevationRad: 0.16, tiltEulerRad: [-0.03, 0, 0] },
      { u: 0.72, azimuthRad: -1.35, elevationRad: 0.17, tiltEulerRad: [0.42, 0.08, -0.05] },
      { u: 0.86, azimuthRad: -1.05, elevationRad: 0.18, tiltEulerRad: [1.35, 0.14, -0.08] },
      { u: 1.0, azimuthRad: -0.78, elevationRad: 0.2, tiltEulerRad: [2.05, 0.18, -0.1] },
    ],
    distanceScale: 0.92,
  },
  cubo: {
    solidId: 'cubo',
    videoSrc: '/assets/profe/cubo.mp4',
    posterSrc: '/assets/profe/cubo.jpg',
    clipStartSec: 0.15,
    clipEndSec: 4.4,
    timelineWeight: 0.2,
    tiltEulerRad: [0, 0, 0],
    azimuthRad: [-0.14, 0.04, 0.08],
    elevationRad: [0.02, 0.04, 0.05],
    poseKeyframes: [
      { u: 0.0, azimuthRad: -0.16, elevationRad: 0.02, tiltEulerRad: [0, 0, 0.14] },
      { u: 0.2, azimuthRad: -0.04, elevationRad: 0.03, tiltEulerRad: [0, 0, 0.05] },
      { u: 0.5, azimuthRad: 0.04, elevationRad: 0.04, tiltEulerRad: [0, 0, 0.01] },
      { u: 0.8, azimuthRad: 0.06, elevationRad: 0.05, tiltEulerRad: [0, 0, 0.0] },
      { u: 1.0, azimuthRad: 0.08, elevationRad: 0.05, tiltEulerRad: [0, 0, -0.02] },
    ],
    distanceScale: 0.95,
  },
  octaedro: {
    solidId: 'octaedro',
    videoSrc: '/assets/profe/octaedro.mp4',
    posterSrc: '/assets/profe/octaedro.jpg',
    clipStartSec: 0.1,
    clipEndSec: 4.25,
    timelineWeight: 0.2,
    tiltEulerRad: [0, 0, OCT_BASE_RZ],
    azimuthRad: [0.32, 0.56, 0.42],
    elevationRad: [0.06, 0.08, 0.06],
    poseKeyframes: [
      { u: 0.0, azimuthRad: 0.32, elevationRad: 0.06, tiltEulerRad: [0.16, 0, OCT_BASE_RZ] },
      { u: 0.14, azimuthRad: 0.48, elevationRad: 0.07, tiltEulerRad: [-0.32, 0, OCT_BASE_RZ] },
      { u: 0.28, azimuthRad: 0.62, elevationRad: 0.08, tiltEulerRad: [0.36, 0, OCT_BASE_RZ] },
      { u: 0.45, azimuthRad: 0.58, elevationRad: 0.08, tiltEulerRad: [0.02, 0, OCT_BASE_RZ] },
      { u: 0.75, azimuthRad: 0.48, elevationRad: 0.07, tiltEulerRad: [0.0, 0, OCT_BASE_RZ] },
      { u: 1.0, azimuthRad: 0.42, elevationRad: 0.06, tiltEulerRad: [-0.02, 0, OCT_BASE_RZ] },
    ],
    distanceScale: 0.94,
  },
  dodecaedro: {
    solidId: 'dodecaedro',
    videoSrc: '/assets/profe/dodecaedro.mp4',
    posterSrc: '/assets/profe/dodecaedro.jpg',
    clipStartSec: 0.15,
    clipEndSec: 4.4,
    timelineWeight: 0.255,
    tiltEulerRad: [0.18, 0, -0.06],
    azimuthRad: [-0.22, 0.04, 0.26],
    elevationRad: [0.14, 0.18, 0.2],
    poseKeyframes: [
      { u: 0.0, azimuthRad: -0.22, elevationRad: 0.14, tiltEulerRad: [0.18, 0, -0.08] },
      { u: 0.4, azimuthRad: -0.04, elevationRad: 0.16, tiltEulerRad: [0.18, 0, -0.05] },
      { u: 0.75, azimuthRad: 0.14, elevationRad: 0.19, tiltEulerRad: [0.16, 0, -0.04] },
      { u: 1.0, azimuthRad: 0.26, elevationRad: 0.2, tiltEulerRad: [0.15, 0, -0.04] },
    ],
    distanceScale: 0.95,
  },
  icosaedro: {
    solidId: 'icosaedro',
    videoSrc: '/assets/profe/icosaedro.mp4',
    posterSrc: '/assets/profe/icosaedro.jpg',
    clipStartSec: 0.2,
    clipEndSec: 5.2,
    timelineWeight: 0.255,
    tiltEulerRad: [0, 0, 0],
    azimuthRad: [-0.18, 0.26, 0.78],
    elevationRad: [0.06, 0.08, 0.06],
    poseKeyframes: [
      { u: 0.0, azimuthRad: -0.18, elevationRad: 0.06, tiltEulerRad: [0, 0, 0.04] },
      { u: 0.35, azimuthRad: 0.08, elevationRad: 0.08, tiltEulerRad: [0, 0, 0.02] },
      { u: 0.7, azimuthRad: 0.44, elevationRad: 0.07, tiltEulerRad: [0, 0, 0.0] },
      { u: 1.0, azimuthRad: 0.78, elevationRad: 0.06, tiltEulerRad: [0, 0, -0.03] },
    ],
    distanceScale: 0.95,
  },
};

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function easeInOutSine(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
}

function samplePoseKeyframes(
  frames: TeacherPoseKeyframe[],
  u: number,
): TeacherPoseKeyframe {
  const clamped = clamp01(u);
  if (frames.length === 0) {
    return {
      u: clamped,
      azimuthRad: 0,
      elevationRad: 0.15,
      tiltEulerRad: [0, 0, 0],
    };
  }
  if (clamped <= frames[0].u) return frames[0];
  if (clamped >= frames[frames.length - 1].u) return frames[frames.length - 1];

  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (clamped >= a.u && clamped <= b.u) {
      const span = Math.max(1e-5, b.u - a.u);
      const t = easeInOutSine((clamped - a.u) / span);
      return {
        u: clamped,
        azimuthRad: a.azimuthRad + (b.azimuthRad - a.azimuthRad) * t,
        elevationRad: a.elevationRad + (b.elevationRad - a.elevationRad) * t,
        tiltEulerRad: [
          a.tiltEulerRad[0] + (b.tiltEulerRad[0] - a.tiltEulerRad[0]) * t,
          a.tiltEulerRad[1] + (b.tiltEulerRad[1] - a.tiltEulerRad[1]) * t,
          a.tiltEulerRad[2] + (b.tiltEulerRad[2] - a.tiltEulerRad[2]) * t,
        ],
      };
    }
  }
  return frames[frames.length - 1];
}

/**
 * Computes the exact timestamp inside the teacher's reference clip for
 * normalized comparison progress `compareU` in [0..1].
 */
export function computeSynchronizedClipTime(
  solidId: PlatonicSolidId,
  compareU: number,
  videoDurationSec?: number,
): number {
  const spec = TEACHER_CLIP_SPECS[solidId];
  const u = clamp01(compareU);
  const maxAllowed =
    videoDurationSec && Number.isFinite(videoDurationSec) && videoDurationSec > 0.2
      ? Math.min(spec.clipEndSec, videoDurationSec - 0.04)
      : spec.clipEndSec;
  const start = Math.min(spec.clipStartSec, Math.max(0, maxAllowed - 0.2));
  return start + (maxAllowed - start) * u;
}

/**
 * Computes a 3D camera position, target, and solid tilt Euler rotation whose
 * movement, orientation, and rotation stay in lockstep with the teacher's clip.
 */
export function getTeacherSyncedCameraPose(
  solidId: PlatonicSolidId,
  compareU: number,
  centerY: number,
  distance: number,
): {
  position: [number, number, number];
  target: [number, number, number];
  tiltEulerRad: [number, number, number];
} {
  const spec = TEACHER_CLIP_SPECS[solidId];
  const pose = samplePoseKeyframes(spec.poseKeyframes, compareU);
  const r = distance * spec.distanceScale;
  const horiz = r * Math.cos(pose.elevationRad);
  return {
    position: [
      Math.sin(pose.azimuthRad) * horiz,
      centerY + r * Math.sin(pose.elevationRad),
      Math.cos(pose.azimuthRad) * horiz,
    ],
    target: [0, centerY, 0],
    tiltEulerRad: pose.tiltEulerRad,
  };
}
