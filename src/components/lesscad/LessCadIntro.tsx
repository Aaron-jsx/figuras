import { useEffect, useRef, useState } from 'react';
import type { CadTheme } from '../../lesscad/types';

interface LessCadIntroProps {
  theme: CadTheme;
  progressPct: number;
  stageLabel: string;
  isReady: boolean;
  onFinish: () => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function isLowPowerDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const cores = navigator.hardwareConcurrency ?? 8;
  return cores <= 4;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
}

function easeInOutQuart(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
}

/**
 * Clean architectural descriptive-geometry intro.
 * Draws Ground Line (LT), dihedral projections, projection rays, and isometric
 * construction synchronized with real DWG/WASM loading progress.
 */
export function LessCadIntro({
  theme,
  progressPct,
  stageLabel,
  isReady,
  onFinish,
}: LessCadIntroProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRef = useRef(progressPct);
  const readyRef = useRef(isReady);
  const [exiting, setExiting] = useState(false);
  const [wordmarkVisible, setWordmarkVisible] = useState(false);
  const reducedMotion = prefersReducedMotion();

  progressRef.current = progressPct;
  readyRef.current = isReady;

  const isDark = theme === 'dark';

  useEffect(() => {
    if (reducedMotion) {
      setWordmarkVisible(true);
      if (isReady) {
        const timer = setTimeout(() => {
          setExiting(true);
          setTimeout(onFinish, 220);
        }, 250);
        return () => clearTimeout(timer);
      }
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const lowPower = isLowPowerDevice();
    let rafId = 0;
    const startTime = performance.now();
    let visualProgress = 0;
    let finishedTriggered = false;
    const minChoreoMs = 950;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, lowPower ? 1.5 : 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const drawPartialLine = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      t: number
    ) => {
      if (t <= 0) return;
      const clamped = Math.min(1, t);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 + (x2 - x1) * clamped, y1 + (y2 - y1) * clamped);
      ctx.stroke();
    };

    const renderFrame = (now: number) => {
      const elapsed = now - startTime;
      const targetNorm = Math.max(progressRef.current / 100, Math.min(0.88, elapsed / 1400));
      const finalTarget = readyRef.current ? 1 : targetNorm;
      visualProgress += (finalTarget - visualProgress) * 0.12;
      if (readyRef.current && elapsed >= minChoreoMs && visualProgress > 0.96) {
        visualProgress = 1;
      }

      const w = window.innerWidth;
      const h = window.innerHeight;
      const cx = w / 2;
      const cy = h / 2 - (w < 640 ? 28 : 22);
      const scale = Math.min(w, h) * (w < 640 ? 0.24 : 0.21);

      // Background vellum / drafting slate
      ctx.fillStyle = isDark ? '#0B0E14' : '#F8F7F3';
      ctx.fillRect(0, 0, w, h);

      const inkPrimary = isDark ? '#F1F5F9' : '#0F172A';
      const inkMuted = isDark ? 'rgba(148,163,184,0.20)' : 'rgba(15,23,42,0.12)';
      const inkRay = isDark ? 'rgba(96,165,250,0.45)' : 'rgba(30,64,175,0.34)';
      const accentCobalt = isDark ? '#60A5FA' : '#1E40AF';
      const accentTeal = '#0D9488';

      // Subtle architectural drafting grid
      if (!lowPower) {
        const gridStep = w < 640 ? 32 : 40;
        const gridAlpha = easeOutCubic(visualProgress * 2.5) * (isDark ? 0.05 : 0.045);
        ctx.strokeStyle = isDark
          ? `rgba(226,232,240,${gridAlpha})`
          : `rgba(15,23,42,${gridAlpha})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let gx = cx % gridStep; gx < w; gx += gridStep) {
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, h);
        }
        for (let gy = cy % gridStep; gy < h; gy += gridStep) {
          ctx.moveTo(0, gy);
          ctx.lineTo(w, gy);
        }
        ctx.stroke();
      }

      // Corner drafting registration marks
      const pad = w < 640 ? 18 : 32;
      const mark = 12;
      ctx.strokeStyle = inkMuted;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = easeOutCubic(visualProgress * 3);
      ctx.beginPath();
      ctx.moveTo(pad, pad + mark); ctx.lineTo(pad, pad); ctx.lineTo(pad + mark, pad);
      ctx.moveTo(w - pad - mark, pad); ctx.lineTo(w - pad, pad); ctx.lineTo(w - pad, pad + mark);
      ctx.moveTo(pad, h - pad - mark); ctx.lineTo(pad, h - pad); ctx.lineTo(pad + mark, h - pad);
      ctx.moveTo(w - pad - mark, h - pad); ctx.lineTo(w - pad, h - pad); ctx.lineTo(w - pad, h - pad - mark);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Ground Line (LT) & Dihedral Axis
      const p1 = easeOutCubic(visualProgress / 0.32);
      const ltWidth = Math.min(w * 0.72, scale * 3.4);
      const ltY = cy + scale * 0.62;
      ctx.strokeStyle = inkMuted;
      ctx.lineWidth = 1.25;
      drawPartialLine(cx - ltWidth / 2, ltY, cx + ltWidth / 2, ltY, p1);
      drawPartialLine(cx, cy - scale * 1.15, cx, cy + scale * 1.05, p1);

      if (p1 > 0.7) {
        const tickT = (p1 - 0.7) / 0.3;
        ctx.strokeStyle = accentCobalt;
        ctx.lineWidth = 2;
        drawPartialLine(cx - ltWidth / 2, ltY + 5, cx - ltWidth / 2 + 18 * tickT, ltY + 5, 1);
        drawPartialLine(cx + ltWidth / 2 - 18 * tickT, ltY + 5, cx + ltWidth / 2, ltY + 5, 1);
      }

      // Isometric Hexagon & Projection Rays
      const p2 = easeInOutQuart((visualProgress - 0.18) / 0.52);
      const r = scale * 0.68;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 6; i++) {
        const angle = (-90 + i * 60) * (Math.PI / 180);
        pts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
      }

      if (p2 > 0) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = inkRay;
        ctx.lineWidth = 1;
        for (const [px, py] of [pts[1], pts[3], pts[5]]) {
          drawPartialLine(px, py, px, ltY, p2);
        }
        ctx.restore();

        if (p2 > 0.75) {
          ctx.fillStyle = accentTeal;
          for (const [px] of [pts[1], pts[3], pts[5]]) {
            ctx.beginPath();
            ctx.arc(px, ltY, 2.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      const pHex = easeInOutQuart((visualProgress - 0.25) / 0.45);
      if (pHex > 0) {
        ctx.strokeStyle = inkPrimary;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const totalSegs = 6;
        const segProgress = pHex * totalSegs;
        for (let i = 0; i < totalSegs; i++) {
          const t = Math.min(1, Math.max(0, segProgress - i));
          if (t > 0) {
            const [x1, y1] = pts[i];
            const [x2, y2] = pts[(i + 1) % 6];
            drawPartialLine(x1, y1, x2, y2, t);
          }
        }
      }

      const pTriad = easeOutCubic((visualProgress - 0.48) / 0.35);
      if (pTriad > 0) {
        ctx.strokeStyle = accentCobalt;
        ctx.lineWidth = 1.9;
        drawPartialLine(cx, cy, pts[0][0], pts[0][1], pTriad);
        drawPartialLine(cx, cy, pts[2][0], pts[2][1], pTriad);
        drawPartialLine(cx, cy, pts[4][0], pts[4][1], pTriad);

        ctx.fillStyle = accentTeal;
        ctx.beginPath();
        ctx.arc(cx, cy, 3.2 * pTriad, 0, Math.PI * 2);
        ctx.fill();
      }

      if (visualProgress > 0.52) {
        setWordmarkVisible(true);
      }

      if (readyRef.current && visualProgress >= 0.995 && elapsed >= minChoreoMs && !finishedTriggered) {
        finishedTriggered = true;
        setExiting(true);
        setTimeout(onFinish, 400);
        return;
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [isDark, onFinish, reducedMotion]);

  const handleSkip = () => {
    if (!isReady) return;
    setExiting(true);
    setTimeout(onFinish, 200);
  };

  return (
    <div
      role="status"
      aria-label="Iniciando LessCAD"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-end pb-[max(42px,env(safe-area-inset-bottom))] transition-all duration-400 ease-out ${
        exiting ? 'pointer-events-none scale-[1.03] opacity-0' : 'scale-100 opacity-100'
      } ${isDark ? 'bg-[#0B0E14] text-slate-100' : 'bg-[#F8F7F3] text-[#0F172A]'}`}
    >
      {!reducedMotion && (
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        />
      )}

      {/* Refined Architectural Wordmark */}
      <div
        className={`relative z-10 flex flex-col items-center px-6 text-center transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          wordmarkVisible ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
        }`}
      >
        <div className="flex items-center gap-3">
          <span
            className={`h-px w-6 transition-all duration-700 sm:w-10 ${
              wordmarkVisible ? 'scale-x-100 opacity-60' : 'scale-x-0 opacity-0'
            } ${isDark ? 'bg-blue-400' : 'bg-blue-700'}`}
            aria-hidden="true"
          />
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
            <span>Less</span>
            <span className={isDark ? 'text-blue-400' : 'text-blue-700'}>CAD</span>
          </h1>
          <span
            className={`h-px w-6 transition-all duration-700 sm:w-10 ${
              wordmarkVisible ? 'scale-x-100 opacity-60' : 'scale-x-0 opacity-0'
            } ${isDark ? 'bg-blue-400' : 'bg-blue-700'}`}
            aria-hidden="true"
          />
        </div>

        <p
          className={`mt-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] uppercase ${
            isDark ? 'text-slate-400' : 'text-slate-600'
          }`}
        >
          OPERATIVIDAD DE LA DESCRIPTIVA
        </p>

        <div className="mt-4 flex items-center gap-3">
          <div className="h-[2px] w-40 overflow-hidden rounded-full bg-current/12 sm:w-48">
            <div
              className="h-full rounded-full bg-blue-600 transition-all duration-200"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </div>
          <span className="font-mono-tabular text-[11px] font-semibold opacity-70">
            {progressPct}%
          </span>
        </div>

        <p className="mt-1.5 text-[11px] opacity-60">{stageLabel}</p>

        {isReady && (
          <button
            type="button"
            onClick={handleSkip}
            className="mt-3 rounded-lg px-3 py-1 text-[11px] font-semibold opacity-65 transition-opacity hover:opacity-100"
          >
            Entrar al plano
          </button>
        )}
      </div>
    </div>
  );
}
