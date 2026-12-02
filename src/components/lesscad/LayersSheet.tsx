import { AnimatePresence, motion } from 'motion/react';
import { Eye, EyeOff, Lock, Unlock, X } from 'lucide-react';
import type { CadLayerSnapshot, CadTheme } from '../../lesscad/types';

interface LayersSheetProps {
  open: boolean;
  theme: CadTheme;
  layers: CadLayerSnapshot[];
  onClose: () => void;
  onToggleVisibility: (layerName: string, nextOn: boolean) => void;
  onToggleLock: (layerName: string, nextLocked: boolean) => void;
  onShowAll: () => void;
}

export function LayersSheet({
  open,
  theme,
  layers,
  onClose,
  onToggleVisibility,
  onToggleLock,
  onShowAll,
}: LayersSheetProps) {
  const isDark = theme === 'dark';
  const surface = isDark
    ? 'bg-[#141820]/98 text-slate-100 border-white/10'
    : 'bg-[#FFFFFF]/98 text-[#0B0F19] border-slate-900/12';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const visibleCount = layers.filter((l) => l.isOn).length;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 sm:items-center sm:justify-end sm:p-4"
          onClick={onClose}
        >
          <motion.aside
            role="dialog"
            aria-label="Control de capas CAD"
            initial={{ opacity: 0, transform: 'translate3d(0, 24px, 0)' }}
            animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)' }}
            exit={{ opacity: 0, transform: 'translate3d(0, 16px, 0)' }}
            transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[82dvh] w-full flex-col rounded-t-3xl border shadow-2xl sm:h-[calc(100dvh-2rem)] sm:max-h-none sm:w-[360px] sm:rounded-2xl ${surface}`}
          >
        <div className="flex items-center justify-between border-b border-current/10 px-4 py-3.5">
          <div>
            <h2 className="text-sm font-bold tracking-tight">Capas del plano</h2>
            <p className={`font-mono-tabular text-[11px] ${muted}`}>
              {visibleCount} de {layers.length} visibles
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onShowAll}
              className="tactile-btn min-h-[38px] rounded-xl border border-current/12 px-2.5 text-[11px] font-semibold hover:bg-current/5"
            >
              Mostrar todas
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar control de capas"
              className="tactile-btn flex h-10 w-10 items-center justify-center rounded-xl hover:bg-current/5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="cad-scroll flex-1 space-y-1.5 overflow-y-auto p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {layers.map((layer) => (
            <div
              key={layer.name}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                isDark
                  ? 'border-white/8 bg-white/[0.03]'
                  : 'border-slate-900/8 bg-slate-50/70'
              }`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                  style={{ backgroundColor: layer.colorCss }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold">{layer.name}</p>
                  {layer.isCurrent && (
                    <span className={`font-mono-tabular text-[10px] ${muted}`}>
                      Capa activa
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onToggleVisibility(layer.name, !layer.isOn)}
                  aria-label={
                    layer.isOn ? `Ocultar capa ${layer.name}` : `Mostrar capa ${layer.name}`
                  }
                  className={`tactile-btn flex h-10 w-10 items-center justify-center rounded-lg border ${
                    layer.isOn
                      ? 'border-current/12 hover:bg-current/8'
                      : 'border-amber-500/40 bg-amber-500/15 text-amber-600'
                  }`}
                >
                  {layer.isOn ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleLock(layer.name, !layer.isLocked)}
                  aria-label={
                    layer.isLocked
                      ? `Desbloquear capa ${layer.name}`
                      : `Bloquear capa ${layer.name}`
                  }
                  className={`tactile-btn flex h-10 w-10 items-center justify-center rounded-lg border ${
                    layer.isLocked
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-500'
                      : 'border-current/12 hover:bg-current/8'
                  }`}
                >
                  {layer.isLocked ? (
                    <Lock className="h-4 w-4" />
                  ) : (
                    <Unlock className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
