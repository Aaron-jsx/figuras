import { useEffect, useRef } from 'react';
import {
  PLATONIC_SOLIDS,
  PlatonicSolidId,
  computeSolidAnimationState,
} from '../geometry/platonicSolids';
import { Vec3 } from '../geometry/tetraMath';
import { findCrossedStepEnd } from '../state/tutorialStorage';
import type { SolidCameraPreset } from './SolidWorkshopViewport';

export interface PlatonicCanvas2DFallbackProps {
  solidId: PlatonicSolidId;
  stickLengthCm: number;
  progress: number;
  isPlaying: boolean;
  manualMode?: boolean;
  playbackSpeed: number;
  explodeFactor: number;
  showFaceThreads: boolean;
  showDualFaces: boolean;
  showInfiniteDual: boolean;
  showGhost: boolean;
  cameraPreset: SolidCameraPreset;
  cameraPresetSeq: number;
  resetCameraSeq?: number;
  fov?: number;
  onProgressTick: (nextProgress: number) => void;
  onManualStepComplete?: (stepIndex: number, endProgress: number) => void;
  onUserCameraControl?: (isManual: boolean) => void;
}

interface ProjectedPt {
  x: number;
  y: number;
  z: number;
}

interface Segment3D {
  from: ProjectedPt;
  to: ProjectedPt;
  color: string;
  width: number;
  alpha: number;
  zAvg: number;
}

function hexToCss(hex: number, fallback: string): string {
  if (typeof hex !== 'number' || Number.isNaN(hex)) return fallback;
  return '#' + hex.toString(16).padStart(6, '0');
}

function getPresetAngles(preset: SolidCameraPreset): { yaw: number; pitch: number } {
  if (preset === 'superior') return { yaw: 0.15, pitch: 1.38 };
  if (preset === 'lateral') return { yaw: 1.52, pitch: 0.14 };
  return { yaw: 0.65, pitch: 0.38 };
}

export function PlatonicCanvas2DFallback({
  solidId,
  stickLengthCm,
  progress,
  isPlaying,
  manualMode = false,
  playbackSpeed,
  explodeFactor,
  showFaceThreads,
  showDualFaces,
  showInfiniteDual,
  showGhost,
  cameraPreset,
  cameraPresetSeq,
  resetCameraSeq = 0,
  fov = 36,
  onProgressTick,
  onManualStepComplete,
  onUserCameraControl,
}: PlatonicCanvas2DFallbackProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const orbitRef = useRef<{ yaw: number; pitch: number; zoom: number }>({
    ...getPresetAngles(cameraPreset),
    zoom: 1,
  });
  const dragRef = useRef<{
    active: boolean;
    sx: number;
    sy: number;
    yaw: number;
    pitch: number;
  }>({ active: false, sx: 0, sy: 0, yaw: 0, pitch: 0 });
  const progressRef = useRef(progress);
  progressRef.current = progress;

  const propsRef = useRef({
    solidId,
    stickLengthCm,
    progress,
    isPlaying,
    manualMode,
    playbackSpeed,
    explodeFactor,
    showFaceThreads,
    showDualFaces,
    showInfiniteDual,
    showGhost,
    fov,
    onProgressTick,
    onManualStepComplete,
    onUserCameraControl,
  });
  propsRef.current = {
    solidId,
    stickLengthCm,
    progress,
    isPlaying,
    manualMode,
    playbackSpeed,
    explodeFactor,
    showFaceThreads,
    showDualFaces,
    showInfiniteDual,
    showGhost,
    fov,
    onProgressTick,
    onManualStepComplete,
    onUserCameraControl,
  };

  useEffect(() => {
    const angles = getPresetAngles(cameraPreset);
    orbitRef.current.yaw = angles.yaw;
    orbitRef.current.pitch = angles.pitch;
  }, [cameraPreset, cameraPresetSeq]);

  useEffect(() => {
    if (resetCameraSeq > 0) {
      const angles = getPresetAngles(cameraPreset);
      orbitRef.current = { ...angles, zoom: 1 };
    }
  }, [resetCameraSeq, cameraPreset]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      const p = propsRef.current;
      const solid = PLATONIC_SOLIDS[p.solidId];

      if (p.isPlaying) {
        const nextP = Math.min(1, progressRef.current + dt * 0.055 * p.playbackSpeed);
        if (p.manualMode) {
          const crossed = findCrossedStepEnd(solid, progressRef.current, nextP);
          if (crossed) {
            progressRef.current = crossed.endU;
            p.onProgressTick(crossed.endU);
            p.onManualStepComplete?.(crossed.stepIndex, crossed.endU);
          } else {
            progressRef.current = nextP;
            p.onProgressTick(nextP);
          }
        } else {
          progressRef.current = nextP;
          p.onProgressTick(nextP);
        }
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#F1F4F8';
      ctx.fillRect(0, 0, w, h);

      const anim = computeSolidAnimationState(
        solid,
        progressRef.current,
        p.stickLengthCm,
        p.explodeFactor,
      );

      let cy = 0;
      for (const v of solid.unitVertices) cy += v[1] * p.stickLengthCm;
      cy /= Math.max(1, solid.unitVertices.length);

      const { yaw, pitch, zoom } = orbitRef.current;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const fovScale = 36 / Math.max(18, Math.min(76, p.fov));
      const baseScale =
        (Math.min(w, h) * 0.42 * zoom * fovScale) /
        Math.max(8, p.stickLengthCm * 1.45);
      const camDist = p.stickLengthCm * 4.5;

      const project = (pt: Vec3): ProjectedPt => {
        const px = pt[0];
        const py = pt[1] - cy;
        const pz = pt[2];

        const rx = px * cosY - pz * sinY;
        const rz0 = px * sinY + pz * cosY;
        const ry = py * cosP - rz0 * sinP;
        const rz = py * sinP + rz0 * cosP;

        const persp = camDist / Math.max(1, camDist - rz);
        return {
          x: w * 0.5 + rx * baseScale * persp,
          y: h * 0.5 - ry * baseScale * persp,
          z: rz,
        };
      };

      // Subtle reference floor ring
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      const ringSteps = 32;
      const ringR = p.stickLengthCm * 0.9;
      for (let i = 0; i <= ringSteps; i++) {
        const a = (i / ringSteps) * Math.PI * 2;
        const rp = project([Math.cos(a) * ringR, 0, Math.sin(a) * ringR]);
        if (i === 0) ctx.moveTo(rp.x, rp.y);
        else ctx.lineTo(rp.x, rp.y);
      }
      ctx.stroke();

      const segments: Segment3D[] = [];
      const pushSeg = (
        from: Vec3,
        to: Vec3,
        color: string,
        width: number,
        alpha: number,
      ) => {
        if (alpha <= 0.01) return;
        const p1 = project(from);
        const p2 = project(to);
        segments.push({
          from: p1,
          to: p2,
          color,
          width: width * dpr,
          alpha,
          zAvg: (p1.z + p2.z) * 0.5,
        });
      };

      // Ghost wireframe
      if (p.showGhost) {
        for (const edge of solid.edges) {
          const va = solid.unitVertices[edge.from];
          const vb = solid.unitVertices[edge.to];
          pushSeg(
            [
              va[0] * p.stickLengthCm,
              va[1] * p.stickLengthCm,
              va[2] * p.stickLengthCm,
            ],
            [
              vb[0] * p.stickLengthCm,
              vb[1] * p.stickLengthCm,
              vb[2] * p.stickLengthCm,
            ],
            '#94A3B8',
            1.1,
            0.28,
          );
        }
      }

      const outerAlpha = Math.max(0.18, anim.outerFade.outerStickOpacity ?? 1);

      // Sticks
      for (const s of anim.sticks) {
        if (s.progress <= 0.01) continue;
        const curTo: Vec3 = [
          s.from[0] + (s.to[0] - s.from[0]) * s.progress,
          s.from[1] + (s.to[1] - s.from[1]) * s.progress,
          s.from[2] + (s.to[2] - s.from[2]) * s.progress,
        ];
        pushSeg(
          s.from,
          curTo,
          s.isActive ? '#0F172A' : '#B48454',
          s.isActive ? 4.4 : 3.2,
          s.isActive ? 1 : outerAlpha,
        );
      }

      // Face chords
      const faceColor = hexToCss(solid.threadPalette.faceRestHex, '#0EA5E9');
      if (p.showFaceThreads) {
        for (const t of anim.faceThreads) {
          if (t.progress <= 0.01) continue;
          const curTo: Vec3 = [
            t.from[0] + (t.to[0] - t.from[0]) * t.progress,
            t.from[1] + (t.to[1] - t.from[1]) * t.progress,
            t.from[2] + (t.to[2] - t.from[2]) * t.progress,
          ];
          pushSeg(
            t.from,
            curTo,
            faceColor,
            t.isActive ? 2.4 : 1.5,
            t.isActive ? 1 : 0.78,
          );
        }
      }

      // Dual threads
      const dualColor = hexToCss(solid.threadPalette.dualRestHex, '#EF4444');
      for (const t of anim.dualThreads) {
        if (t.progress <= 0.01) continue;
        const curTo: Vec3 = [
          t.from[0] + (t.to[0] - t.from[0]) * t.progress,
          t.from[1] + (t.to[1] - t.from[1]) * t.progress,
          t.from[2] + (t.to[2] - t.from[2]) * t.progress,
        ];
        pushSeg(t.from, curTo, dualColor, t.isActive ? 3 : 2.1, 0.95);
      }

      // Dual face threads
      const dualFaceColor = hexToCss(solid.threadPalette.dualFaceRestHex, '#F59E0B');
      if (p.showDualFaces) {
        for (const t of anim.dualFaceThreads) {
          if (t.progress <= 0.01) continue;
          const curTo: Vec3 = [
            t.from[0] + (t.to[0] - t.from[0]) * t.progress,
            t.from[1] + (t.to[1] - t.from[1]) * t.progress,
            t.from[2] + (t.to[2] - t.from[2]) * t.progress,
          ];
          pushSeg(t.from, curTo, dualFaceColor, t.isActive ? 2.2 : 1.4, 0.85);
        }
      }

      // 3rd moment infinite dual
      const infColor = hexToCss(solid.threadPalette.infiniteRestHex, '#10B981');
      if (p.showInfiniteDual) {
        for (const t of anim.infiniteThreads) {
          if (t.progress <= 0.01) continue;
          const curTo: Vec3 = [
            t.from[0] + (t.to[0] - t.from[0]) * t.progress,
            t.from[1] + (t.to[1] - t.from[1]) * t.progress,
            t.from[2] + (t.to[2] - t.from[2]) * t.progress,
          ];
          pushSeg(t.from, curTo, infColor, t.isActive ? 2.6 : 1.8, 0.95);
        }
      }

      // Painter's algorithm back-to-front
      segments.sort((a, b) => a.zAvg - b.zAvg);
      ctx.lineCap = 'round';
      for (const seg of segments) {
        ctx.globalAlpha = seg.alpha;
        ctx.strokeStyle = seg.color;
        ctx.lineWidth = seg.width;
        ctx.beginPath();
        ctx.moveTo(seg.from.x, seg.from.y);
        ctx.lineTo(seg.to.x, seg.to.y);
        ctx.stroke();
      }

      // Active joints
      ctx.globalAlpha = outerAlpha;
      ctx.fillStyle = '#1E293B';
      for (const j of anim.joints) {
        if (j.scale <= 0.05) continue;
        const jp = project(j.position);
        ctx.beginPath();
        ctx.arc(jp.x, jp.y, 3.2 * j.scale * dpr, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-testid="workshop-canvas"
      className="h-full w-full block touch-none cursor-grab active:cursor-grabbing"
      onPointerDown={(e) => {
        dragRef.current = {
          active: true,
          sx: e.clientX,
          sy: e.clientY,
          yaw: orbitRef.current.yaw,
          pitch: orbitRef.current.pitch,
        };
        (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
        onUserCameraControl?.(true);
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.sx;
        const dy = e.clientY - dragRef.current.sy;
        orbitRef.current.yaw = dragRef.current.yaw + dx * 0.008;
        orbitRef.current.pitch = Math.max(
          -1.45,
          Math.min(1.45, dragRef.current.pitch + dy * 0.008),
        );
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerCancel={() => {
        dragRef.current.active = false;
      }}
      onWheel={(e) => {
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        orbitRef.current.zoom = Math.max(
          0.35,
          Math.min(3.5, orbitRef.current.zoom * factor),
        );
        onUserCameraControl?.(true);
      }}
    />
  );
}
