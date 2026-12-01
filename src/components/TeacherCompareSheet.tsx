import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Pause, Play, Unlink, Link2, X } from 'lucide-react';
import type { PlatonicSolidSpec } from '../geometry/platonicSolids';
import { TEACHER_CLIP_SPECS } from '../scene/teacherClips';

interface TeacherCompareSheetProps {
  solid: PlatonicSolidSpec;
  syncActive: boolean;
  onToggleSync: () => void;
  onSyncProgressChange: (progress: number | null) => void;
  onClose: () => void;
}

export function TeacherCompareSheet({
  solid,
  syncActive,
  onToggleSync,
  onSyncProgressChange,
  onClose,
}: TeacherCompareSheetProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoPlaying, setVideoPlaying] = useState(true);
  const spec = TEACHER_CLIP_SPECS[solid.id];

  useEffect(() => {
    setVideoPlaying(true);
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
        const dur =
          Number.isFinite(vid.duration) && vid.duration > 0.2
            ? Math.min(spec.clipEndSec, vid.duration - 0.04)
            : spec.clipEndSec;
        const start = Math.min(spec.clipStartSec, Math.max(0, dur - 0.2));
        if (vid.currentTime < start || vid.currentTime > dur) {
          vid.currentTime = start;
        }
        const u = Math.max(
          0,
          Math.min(1, (vid.currentTime - start) / Math.max(0.1, dur - start)),
        );
        onSyncProgressChange(u);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      onSyncProgressChange(null);
    };
  }, [solid.id, syncActive, spec.clipEndSec, spec.clipStartSec, onSyncProgressChange]);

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

  return (
    <motion.aside
      initial={{ opacity: 0, transform: 'translateY(-10px) scale(0.97)' }}
      animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
      exit={{ opacity: 0, transform: 'translateY(-8px) scale(0.97)' }}
      transition={{ type: 'spring', bounce: 0, duration: 0.28 }}
      aria-label={`Comparativa con el profesor: ${solid.name}`}
      className="studio-surface pointer-events-auto z-30 flex w-[min(340px,calc(100vw-24px))] lg:w-[min(360px,calc(100vw-24px))] flex-col rounded-2xl p-3 shadow-[0_12px_36px_rgba(15,23,42,0.14)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-wide text-[#047857]">
            Referencia física del profesor
          </p>
          <p className="truncate text-sm font-bold text-[#0B0F19]">
            {solid.hasInfiniteDual
              ? `${solid.name} → ${solid.dualName} → ∞`
              : `${solid.name} → ${solid.dualName}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar comparativa con el profesor"
          className="tactile-btn tactile-hover flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      <div className="relative mt-2 overflow-hidden rounded-xl border border-slate-900/10 bg-slate-900">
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
        <button
          type="button"
          onClick={togglePlayback}
          aria-label={videoPlaying ? 'Pausar video del profesor' : 'Reproducir video del profesor'}
          className="tactile-btn absolute right-2 bottom-2 flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/75 text-white backdrop-blur-sm"
        >
          {videoPlaying ? (
            <Pause className="h-4 w-4" strokeWidth={2} />
          ) : (
            <Play className="h-4 w-4 translate-x-0.5" strokeWidth={2} />
          )}
        </button>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleSync}
          aria-pressed={syncActive}
          className={`tactile-btn inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold whitespace-nowrap ${
            syncActive
              ? 'border-[#047857] bg-[#047857]/10 text-[#047857]'
              : 'border-slate-900/10 bg-white text-slate-700'
          }`}
        >
          {syncActive ? (
            <>
              <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              Sincronizado con 3D
            </>
          ) : (
            <>
              <Unlink className="h-3.5 w-3.5" strokeWidth={1.75} />
              Sincronizar rotación
            </>
          )}
        </button>
      </div>
    </motion.aside>
  );
}
