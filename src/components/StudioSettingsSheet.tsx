import { useEffect } from 'react';
import { motion } from 'motion/react';
import { RotateCcw, X } from 'lucide-react';
import type { PlatonicSolidSpec } from '../geometry/platonicSolids';

const STICK_LENGTH_OPTIONS = [9, 10, 12, 14, 15, 20] as const;
const SPEED_PRESETS = [0.5, 0.75, 1, 1.5] as const;

interface StudioSettingsSheetProps {
  open: boolean;
  solid: PlatonicSolidSpec;
  stickLengthCm: number;
  playbackSpeed: number;
  explodeFactor: number;
  guidedCamera: boolean;
  autoFadeOuter: boolean;
  xrayInterior: boolean;
  showFaceThreads: boolean;
  showDualFaces: boolean;
  showInfiniteDual: boolean;
  onChangeStickLength: (cm: number) => void;
  onChangeSpeed: (speed: number) => void;
  onChangeExplode: (val: number) => void;
  onToggleGuidedCamera: () => void;
  onToggleAutoFade: () => void;
  onToggleXray: () => void;
  onToggleFaceThreads: () => void;
  onToggleDualFaces: () => void;
  onToggleInfiniteDual: () => void;
  onResetSolid: () => void;
  onClose: () => void;
}

export function StudioSettingsSheet({
  open,
  solid,
  stickLengthCm,
  playbackSpeed,
  explodeFactor,
  guidedCamera,
  autoFadeOuter,
  xrayInterior,
  showFaceThreads,
  showDualFaces,
  showInfiniteDual,
  onChangeStickLength,
  onChangeSpeed,
  onChangeExplode,
  onToggleGuidedCamera,
  onToggleAutoFade,
  onToggleXray,
  onToggleFaceThreads,
  onToggleDualFaces,
  onToggleInfiniteDual,
  onResetSolid,
  onClose,
}: StudioSettingsSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center sm:items-end sm:justify-end sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Ajustes del taller 3D"
    >
      <div
        className="fixed inset-0 bg-slate-950/25"
        onClick={onClose}
        aria-hidden="true"
      />
      <motion.div
        initial={{ opacity: 0, transform: 'translateY(24px)' }}
        animate={{ opacity: 1, transform: 'translateY(0px)' }}
        exit={{ opacity: 0, transform: 'translateY(24px)' }}
        transition={{ type: 'spring', bounce: 0, duration: 0.28 }}
        className="studio-surface relative z-10 max-h-[82dvh] w-full overflow-y-auto rounded-t-3xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgba(15,23,42,0.16)] sm:w-[400px] sm:rounded-2xl sm:pb-4"
        style={{ overscrollBehavior: 'contain' }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 sm:hidden" />

        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#0B0F19]">
              Ajustes de construcción · {solid.name}
            </h2>
            <p className="text-xs text-slate-600">
              Personaliza escala, velocidad y visibilidad de capas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ajustes"
            className="tactile-btn tactile-hover flex h-10 w-10 items-center justify-center rounded-xl text-slate-600"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Continuous speed slider + presets */}
        <div className="mt-4 space-y-2 border-t border-slate-900/10 pt-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#0B0F19]">
              Velocidad de animación
            </span>
            <span className="font-mono-tabular font-semibold text-[#1E40AF]">
              {playbackSpeed.toFixed(2).replace(/\.00$/, '')}×
            </span>
          </div>
          <input
            type="range"
            aria-label="Velocidad de animación"
            min={0.4}
            max={2.0}
            step={0.05}
            value={playbackSpeed}
            onChange={(e) => onChangeSpeed(Number(e.target.value))}
            className="studio-range w-full"
          />
          <div className="grid grid-cols-4 gap-1.5">
            {SPEED_PRESETS.map((spd) => {
              const active = Math.abs(playbackSpeed - spd) < 0.03;
              return (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onChangeSpeed(spd)}
                  className={`tactile-btn min-h-[38px] rounded-xl border font-mono-tabular text-xs font-semibold ${
                    active
                      ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                      : 'border-slate-900/10 bg-white text-slate-700'
                  }`}
                >
                  {spd}×
                </button>
              );
            })}
          </div>
        </div>

        {/* Stick length in cm */}
        <div className="mt-4 space-y-2 border-t border-slate-900/10 pt-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#0B0F19]">
              Largo de cada palito
            </span>
            <span className="font-mono-tabular text-slate-600">
              {stickLengthCm} cm reales
            </span>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {STICK_LENGTH_OPTIONS.map((cm) => {
              const active = stickLengthCm === cm;
              return (
                <button
                  key={cm}
                  type="button"
                  onClick={() => onChangeStickLength(cm)}
                  className={`tactile-btn min-h-[40px] rounded-xl border font-mono-tabular text-xs font-semibold ${
                    active
                      ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                      : 'border-slate-900/10 bg-white text-slate-700'
                  }`}
                >
                  {cm}
                </button>
              );
            })}
          </div>
        </div>

        {/* Visual layer toggles */}
        <div className="mt-4 space-y-2 border-t border-slate-900/10 pt-3">
          <span className="block text-xs font-semibold text-[#0B0F19]">
            Capas y visibilidad interior
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  label: 'Cámara guiada',
                  active: guidedCamera,
                  onClick: onToggleGuidedCamera,
                },
                {
                  label: 'Atenuar hilos previos',
                  active: autoFadeOuter,
                  onClick: onToggleAutoFade,
                },
                {
                  label: 'Rayos X interior',
                  active: xrayInterior,
                  onClick: onToggleXray,
                },
                {
                  label: 'Hilos de caras',
                  active: showFaceThreads,
                  onClick: onToggleFaceThreads,
                },
                {
                  label: 'Caras del dual',
                  active: showDualFaces,
                  onClick: onToggleDualFaces,
                },
                ...(solid.hasInfiniteDual
                  ? [
                      {
                        label: '3er momento (∞)',
                        active: showInfiniteDual,
                        onClick: onToggleInfiniteDual,
                      },
                    ]
                  : []),
              ] as const
            ).map((item) => (
              <button
                key={item.label}
                type="button"
                aria-pressed={item.active}
                onClick={item.onClick}
                className={`tactile-btn min-h-[44px] rounded-xl border px-3 text-left text-xs font-semibold ${
                  item.active
                    ? 'border-[#1E40AF]/40 bg-[#1E40AF]/10 text-[#1E40AF]'
                    : 'border-slate-900/10 bg-white text-slate-600'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Radial explosion */}
        <div className="mt-4 space-y-2 border-t border-slate-900/10 pt-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#0B0F19]">
              Separar piezas (explosión)
            </span>
            <span className="font-mono-tabular text-slate-600">
              {Math.round(explodeFactor * 100)}%
            </span>
          </div>
          <input
            type="range"
            aria-label="Separación radial de piezas"
            min={0}
            max={100}
            value={Math.round(explodeFactor * 100)}
            onChange={(e) => onChangeExplode(Number(e.target.value) / 100)}
            className="studio-range w-full"
          />
        </div>

        <div className="mt-4 border-t border-slate-900/10 pt-3">
          <button
            type="button"
            onClick={() => {
              onResetSolid();
              onClose();
            }}
            className="tactile-btn inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-600/25 bg-red-50 px-4 text-xs font-semibold text-red-700"
          >
            <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
            Reiniciar construcción de {solid.name}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
