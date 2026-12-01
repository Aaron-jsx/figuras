import { useEffect } from 'react';
import { motion } from 'motion/react';
import { RotateCcw, X } from 'lucide-react';
import type { ArchitecturalMaquetaSpec } from '../maquetas/maquetaTypes';
import type { GraphicsQualityPreset } from '../scene/graphicsProfile';

const SPEED_PRESETS = [0.5, 0.75, 1, 1.5] as const;

const QUALITY_OPTIONS: Array<{ id: GraphicsQualityPreset; label: string }> = [
  { id: 'auto', label: 'Auto GPU' },
  { id: 'high', label: 'Alta' },
  { id: 'balanced', label: 'Media' },
  { id: 'performance', label: 'Fluida' },
];

export interface MaquetaSettingsSheetProps {
  open: boolean;
  spec: ArchitecturalMaquetaSpec;
  playbackSpeed: number;
  explodeFactor: number;
  guidedCamera: boolean;
  autoFadeOuter: boolean;
  xrayOuter: boolean;
  highlightEstimated: boolean;
  qualityPreset: GraphicsQualityPreset;
  onChangeSpeed: (speed: number) => void;
  onChangeExplode: (val: number) => void;
  onToggleGuidedCamera: () => void;
  onToggleAutoFade: () => void;
  onToggleXray: () => void;
  onToggleHighlightEstimated: () => void;
  onChangeQualityPreset: (preset: GraphicsQualityPreset) => void;
  onResetMaqueta: () => void;
  onClose: () => void;
}

export function MaquetaSettingsSheet({
  open,
  spec,
  playbackSpeed,
  explodeFactor,
  guidedCamera,
  autoFadeOuter,
  xrayOuter,
  highlightEstimated,
  qualityPreset,
  onChangeSpeed,
  onChangeExplode,
  onToggleGuidedCamera,
  onToggleAutoFade,
  onToggleXray,
  onToggleHighlightEstimated,
  onChangeQualityPreset,
  onResetMaqueta,
  onClose,
}: MaquetaSettingsSheetProps) {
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
      aria-label={`Ajustes de ${spec.title}`}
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
        className="studio-surface relative z-10 max-h-[84dvh] w-full overflow-y-auto rounded-t-3xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgba(15,23,42,0.16)] sm:w-[400px] sm:rounded-2xl sm:pb-4"
        style={{ overscrollBehavior: 'contain' }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 sm:hidden" />

        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#0B0F19]">
              Ajustes de maqueta · {spec.code}
            </h2>
            <p className="text-xs text-slate-600">
              Velocidad, guía de cámara, rayos X y rendimiento GPU.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ajustes de maqueta"
            className="tactile-btn tactile-hover flex h-10 w-10 items-center justify-center rounded-xl text-slate-600"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Playback speed */}
        <div className="mt-4 space-y-2 border-t border-slate-900/10 pt-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#0B0F19]">
              Velocidad de montaje
            </span>
            <span className="font-mono-tabular font-semibold text-[#1E40AF]">
              {playbackSpeed.toFixed(2).replace(/\.00$/, '')}×
            </span>
          </div>
          <input
            type="range"
            aria-label="Velocidad de montaje de maqueta"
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

        {/* Visual toggles */}
        <div className="mt-4 space-y-2 border-t border-slate-900/10 pt-3">
          <span className="block text-xs font-semibold text-[#0B0F19]">
            Guía visual e interior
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
                  label: 'Atenuar exterior',
                  active: autoFadeOuter,
                  onClick: onToggleAutoFade,
                },
                {
                  label: 'Rayos X interior',
                  active: xrayOuter,
                  onClick: onToggleXray,
                },
                {
                  label: 'Partes estimadas',
                  active: highlightEstimated,
                  onClick: onToggleHighlightEstimated,
                },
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

        {/* Graphics quality preset */}
        <div className="mt-4 space-y-2 border-t border-slate-900/10 pt-3">
          <span className="block text-xs font-semibold text-[#0B0F19]">
            Perfil de renderizado 3D
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {QUALITY_OPTIONS.map((q) => {
              const active = qualityPreset === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onChangeQualityPreset(q.id)}
                  className={`tactile-btn min-h-[40px] rounded-xl border px-1.5 text-[11px] font-semibold ${
                    active
                      ? 'border-[#0B0F19] bg-[#0B0F19] text-white'
                      : 'border-slate-900/10 bg-white text-slate-700'
                  }`}
                >
                  {q.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Radial explosion */}
        <div className="mt-4 space-y-2 border-t border-slate-900/10 pt-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#0B0F19]">
              Despiece radial
            </span>
            <span className="font-mono-tabular text-slate-600">
              {Math.round(explodeFactor * 100)}%
            </span>
          </div>
          <input
            type="range"
            aria-label="Factor de despiece radial"
            min={0}
            max={100}
            value={Math.round(explodeFactor * 100)}
            onChange={(e) => onChangeExplode(Number(e.target.value) / 100)}
            className="studio-range mt-1 block w-full"
          />
        </div>

        <div className="mt-4 border-t border-slate-900/10 pt-3">
          <button
            type="button"
            onClick={() => {
              onResetMaqueta();
              onClose();
            }}
            className="tactile-btn inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-600/25 bg-red-50 px-4 text-xs font-semibold text-red-700"
          >
            <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
            Reiniciar construcción
          </button>
        </div>
      </motion.div>
    </div>
  );
}
