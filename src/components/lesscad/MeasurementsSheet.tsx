import { AnimatePresence, motion } from 'motion/react';
import { Copy, Eye, EyeOff, Focus, Trash2, X } from 'lucide-react';
import {
  type AreaUnit,
  formatAreaInUnit,
  formatLength,
  type MeasurementRecord,
} from '../../lesscad/measurements';
import type { CadTheme } from '../../lesscad/types';

interface MeasurementsSheetProps {
  open: boolean;
  theme: CadTheme;
  measurements: MeasurementRecord[];
  areaUnit: AreaUnit;
  insunits: number;
  onChangeAreaUnit: (unit: AreaUnit) => void;
  onClose: () => void;
  onFocus: (m: MeasurementRecord) => void;
  onToggleVisibility: (id: string) => void;
  onCopy: (m: MeasurementRecord) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

const KIND_LABELS: Record<MeasurementRecord['kind'], string> = {
  distance: 'Distancia',
  area: 'Área y Perímetro',
  angle: 'Ángulo',
  radius: 'Radio / Diámetro',
  length: 'Longitud',
  coordinate: 'Coordenada',
};

export function MeasurementsSheet({
  open,
  theme,
  measurements,
  areaUnit,
  insunits,
  onChangeAreaUnit,
  onClose,
  onFocus,
  onToggleVisibility,
  onCopy,
  onDelete,
  onClearAll,
}: MeasurementsSheetProps) {
  const isDark = theme === 'dark';
  const surface = isDark
    ? 'bg-[#141820]/98 text-slate-100 border-white/10'
    : 'bg-[#FFFFFF]/98 text-[#0B0F19] border-slate-900/12';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const formatPrimary = (m: MeasurementRecord) => {
    if (m.kind === 'area') return formatAreaInUnit(m.primaryValue, insunits, areaUnit);
    if (m.kind === 'angle') return `${m.primaryValue.toFixed(2)}°`;
    if (m.kind === 'coordinate') return m.label;
    return formatLength(m.primaryValue, insunits);
  };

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
            aria-label="Historial de mediciones"
            initial={{ opacity: 0, transform: 'translate3d(0, 24px, 0)' }}
            animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)' }}
            exit={{ opacity: 0, transform: 'translate3d(0, 16px, 0)' }}
            transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[82dvh] w-full flex-col rounded-t-3xl border shadow-2xl sm:h-[calc(100dvh-2rem)] sm:max-h-none sm:w-[380px] sm:rounded-2xl ${surface}`}
          >
            <div className="flex items-center justify-between border-b border-current/10 px-4 py-3.5">
              <div>
                <h2 className="text-sm font-bold tracking-tight">Mediciones</h2>
                <p className={`font-mono-tabular text-[11px] ${muted}`}>
                  {measurements.length}{' '}
                  {measurements.length === 1 ? 'registro' : 'registros'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {measurements.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearAll}
                    className="tactile-btn min-h-[38px] rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/20"
                  >
                    Limpiar
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar historial de mediciones"
                  className="tactile-btn flex h-10 w-10 items-center justify-center rounded-xl hover:bg-current/5"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Area Unit Switcher */}
            <div className="flex items-center justify-between border-b border-current/10 px-4 py-2.5">
              <span className={`text-[11px] font-semibold ${muted}`}>
                Unidades de área
              </span>
              <div className="flex items-center gap-1 rounded-xl bg-current/6 p-0.5">
                {(
                  [
                    { id: 'mm2', label: 'mm²' },
                    { id: 'cm2', label: 'cm²' },
                    { id: 'm2', label: 'm²' },
                  ] as Array<{ id: AreaUnit; label: string }>
                ).map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => onChangeAreaUnit(u.id)}
                    className={`tactile-btn font-mono-tabular min-h-[32px] rounded-lg px-2.5 text-[11px] font-bold ${
                      areaUnit === u.id
                        ? 'bg-blue-600 text-white'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="cad-scroll flex-1 space-y-2 overflow-y-auto p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
              {measurements.length === 0 ? (
                <div className="py-12 text-center">
                  <p className={`text-xs font-medium ${muted}`}>
                    Aún no hay mediciones en este plano.
                  </p>
                  <p className={`mt-1 text-[11px] ${muted}`}>
                    Usa la herramienta Medir para calcular distancias, áreas, ángulos o radios.
                  </p>
                </div>
              ) : (
                measurements.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl border p-3 ${
                      isDark
                        ? 'border-white/10 bg-white/[0.03]'
                        : 'border-slate-900/10 bg-slate-50/75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className={`text-[10px] font-bold uppercase tracking-wider ${muted}`}>
                          {KIND_LABELS[m.kind]}
                        </span>
                        <p className="font-mono-tabular mt-0.5 text-sm font-bold">
                          {formatPrimary(m)}
                        </p>
                        {m.kind === 'area' && m.secondaryValue !== undefined && (
                          <p className={`font-mono-tabular text-[11px] ${muted}`}>
                            Perímetro: {formatLength(m.secondaryValue, insunits)}
                          </p>
                        )}
                        {m.kind === 'distance' &&
                          m.deltaX !== undefined &&
                          m.deltaY !== undefined && (
                            <p className={`font-mono-tabular text-[11px] ${muted}`}>
                              ΔX: {m.deltaX.toFixed(2)} · ΔY: {m.deltaY.toFixed(2)}
                            </p>
                          )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onFocus(m)}
                          title="Enfocar medición"
                          className="tactile-btn flex h-9 w-9 items-center justify-center rounded-lg border border-current/10 hover:bg-current/8"
                        >
                          <Focus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleVisibility(m.id)}
                          title={m.visible ? 'Ocultar' : 'Mostrar'}
                          className="tactile-btn flex h-9 w-9 items-center justify-center rounded-lg border border-current/10 hover:bg-current/8"
                        >
                          {m.visible ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5 opacity-50" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onCopy(m)}
                          title="Copiar resultado"
                          className="tactile-btn flex h-9 w-9 items-center justify-center rounded-lg border border-current/10 hover:bg-current/8"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(m.id)}
                          title="Eliminar medición"
                          className="tactile-btn flex h-9 w-9 items-center justify-center rounded-lg border border-current/10 text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
