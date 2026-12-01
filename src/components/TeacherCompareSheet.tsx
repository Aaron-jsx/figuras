import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Link2, Pause, Play, RotateCcw, Unlink, X } from 'lucide-react';
import type { PlatonicSolidSpec } from '../geometry/platonicSolids';
import { TEACHER_CLIP_SPECS } from '../scene/teacherClips';

interface TeacherCompareSheetProps {
  solid: PlatonicSolidSpec;
  syncActive: boolean;
  onToggleSync: () => void;
  onSyncProgressChange: (progress: number | null) => void;
  onClose: () => void;
}

/**
 * Side-by-side reference against the teacher's own physical model.
 * It opens automatically as soon as a solid is finished and stays fully
 * usable while the 3D scene keeps running.
 */
export function TeacherCompareSheet({
  solid,
  syncActive,
  onToggleSync,
  onSyncProgressChange,
  onClose,
}: TeacherCompareSheetProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoPlaying, setVideoPlaying] = useState(true);
  const [clipU, setClipU] = useState(0);
  const spec = TEACHER_CLIP_SPECS[solid.id];

  const clipWindow = useCallback(() => {
    const vid = videoRef.current;
    const dur =
      vid && Number.isFinite(vid.duration) && vid.duration > 0.2
        ? Math.min(spec.clipEndSec, vid.duration - 0.04)
        : spec.clipEndSec;
    const start = Math.min(spec.clipStartSec, Math.max(0, dur - 0.2));
    return { start, end: dur };
  }, [spec.clipEndSec, spec.clipStartSec]);

  useEffect(() => {
    setVideoPlaying(true);
    setClipU(0);
  }, [solid.id]);

  useEffect(() => {
    if (!syncActive) {
      onSyncProgressChange(null);
      return;
    }
    let rafId = 0;
    const tick = () => {
      const vid = videoRef.current;
      if (vid && vid.readyState >= 1) {
        const { start, end: dur } = clipWindow();
        if (vid.currentTime < start || vid.currentTime > dur) {
          vid.currentTime = start;
        }
        const u = Math.max(
          0,
          Math.min(1, (vid.currentTime - start) / Math.max(0.1, dur - start)),
        );
        setClipU(u);
        onSyncProgressChange(u);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      onSyncProgressChange(null);
    };
  }, [solid.id, syncActive, clipWindow, onSyncProgressChange]);

  const togglePlayback = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play();
      setVideoPlaying(true);
    } else {
      vid.pause();
      setVideoPlaying(false);
    }
  };

  const seekTo = (u: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    const { start, end } = clipWindow();
    vid.currentTime = start + (end - start) * Math.max(0, Math.min(1, u));
    setClipU(u);
  };

  const restartClip = () => {
    seekTo(0);
    const vid = videoRef.current;
    if (vid) {
      void vid.play();
      setVideoPlaying(true);
    }
  };

  return (
    <motion.aside
      initial={{ opacity: 0, transform: 'translateY(-10px) scale(0.97)' }}
      animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
      exit={{ opacity: 0, transform: 'translateY(-8px) scale(0.97)' }}
      transition={{ type: 'spring', bounce: 0, duration: 0.28 }}
      aria-label={`Comparativa con el profesor: ${solid.name}`}
      className="studio-surface pointer-events-auto z-30 flex w-[min(360px,calc(100vw-20px))] flex-col gap-2.5 rounded-3xl p-3 shadow-[0_18px_48px_rgba(15,23,42,0.18)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl bg-[#047857]/12 text-[#047857]"
          >
            <Play className="h-4 w-4" strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-bold tracking-[0.12em] text-[#047857] uppercase">
              Video del profesor
            </p>
            <p className="truncate text-sm font-bold text-[#0B0F19]">
              {solid.hasInfiniteDual
                ? `${solid.name} → ${solid.dualName} → ∞`
                : `${solid.name} → ${solid.dualName}`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar comparativa con el profesor"
          className="tactile-btn tactile-hover grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-slate-500"
        >
          <X className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-slate-900/10 bg-slate-950 shadow-inner">
        <video
          ref={videoRef}
          key={solid.id}
          src={spec.videoSrc}
          poster={spec.posterSrc}
          autoPlay
          loop
          muted
          playsInline
          className="aspect-video w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/75 to-transparent" />
        <button
          type="button"
          onClick={togglePlayback}
          aria-label={
            videoPlaying ? 'Pausar video del profesor' : 'Reproducir video del profesor'
          }
          className={`tactile-btn absolute inset-0 m-auto grid h-14 w-14 place-items-center rounded-full text-white shadow-lg backdrop-blur-md transition-opacity ${
            videoPlaying
              ? 'pointer-events-none opacity-0'
              : 'pointer-events-auto bg-slate-950/60 opacity-100'
          }`}
        >
          {videoPlaying ? (
            <Pause className="h-5 w-5" strokeWidth={2.2} />
          ) : (
            <Play className="ml-0.5 h-5 w-5" strokeWidth={2.2} />
          )}
        </button>
        <button
          type="button"
          onClick={restartClip}
          aria-label="Repetir el clip desde el inicio"
          className="tactile-btn absolute right-2 bottom-2 grid h-9 w-9 place-items-center rounded-full bg-slate-950/70 text-white backdrop-blur-sm"
        >
          <RotateCcw className="h-4 w-4" strokeWidth={2} />
        </button>
        <span className="absolute bottom-2 left-3 font-mono-tabular text-[10px] font-semibold text-white/85">
          {Math.round(clipU * 100)}%
        </span>
      </div>

      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(clipU * 100)}
        onChange={(e) => seekTo(Number(e.target.value) / 100)}
        aria-label="Posición del clip del profesor"
        className="studio-range block w-full"
      />

      <button
        type="button"
        onClick={onToggleSync}
        aria-pressed={syncActive}
        className={`tactile-btn inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border px-3 text-xs font-bold whitespace-nowrap ${
          syncActive
            ? 'border-[#047857] bg-[#047857]/12 text-[#047857]'
            : 'border-slate-900/10 bg-white text-slate-700'
        }`}
      >
        {syncActive ? (
          <>
            <Link2 className="h-4 w-4" strokeWidth={1.9} />
            Sincronizado con el 3D
          </>
        ) : (
          <>
            <Unlink className="h-4 w-4" strokeWidth={1.9} />
            Sincronizar rotación
          </>
        )}
      </button>
    </motion.aside>
  );
}
