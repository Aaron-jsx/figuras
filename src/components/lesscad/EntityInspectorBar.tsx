import { Copy, X } from 'lucide-react';
import { type AreaUnit, formatAreaInUnit, formatLength } from '../../lesscad/measurements';
import type { InspectedEntityInfo } from '../../lesscad/spatialCad';
import type { CadTheme } from '../../lesscad/types';

interface EntityInspectorBarProps {
  theme: CadTheme;
  entities: InspectedEntityInfo[];
  insunits: number;
  areaUnit: AreaUnit;
  onClear: () => void;
  onCopySummary: (text: string) => void;
}

export function EntityInspectorBar({
  theme,
  entities,
  insunits,
  areaUnit,
  onClear,
  onCopySummary,
}: EntityInspectorBarProps) {
  if (entities.length === 0) return null;

  const isDark = theme === 'dark';
  const surface = isDark
    ? 'bg-[#141820]/95 text-slate-100 border-white/12'
    : 'bg-white/95 text-[#0B0F19] border-slate-900/12';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const primary = entities[entities.length - 1];
  const totalLength = entities.reduce((sum, e) => sum + (e.length ?? 0), 0);

  const summaryText =
    entities.length === 1
      ? `${primary.type} | Capa: ${primary.layer}${
          primary.length ? ` | Longitud: ${formatLength(primary.length, insunits)}` : ''
        }${primary.radius ? ` | R: ${formatLength(primary.radius, insunits)}` : ''}${
          primary.area ? ` | Área: ${formatAreaInUnit(primary.area, insunits, areaUnit)}` : ''
        }`
      : `${entities.length} entidades seleccionadas | Longitud acumulada: ${formatLength(
          totalLength,
          insunits
        )}`;

  return (
    <div
      className={`fixed bottom-[calc(env(safe-area-inset-bottom)+74px)] left-1/2 z-30 w-[min(92vw,420px)] -translate-x-1/2 rounded-2xl border p-3 shadow-2xl backdrop-blur-md ${surface}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-blue-600/12 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-blue-600">
              {entities.length === 1 ? primary.type : `${entities.length} seleccionadas`}
            </span>
            <span className={`truncate text-[11px] font-semibold ${muted}`}>
              Capa: {primary.layer}
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono-tabular text-[11px]">
            {entities.length === 1 ? (
              <>
                {primary.length !== undefined && (
                  <span>L: {formatLength(primary.length, insunits)}</span>
                )}
                {primary.radius !== undefined && (
                  <span>R: {formatLength(primary.radius, insunits)}</span>
                )}
                {primary.diameter !== undefined && (
                  <span>Ø: {formatLength(primary.diameter, insunits)}</span>
                )}
                {primary.area !== undefined && (
                  <span>A: {formatAreaInUnit(primary.area, insunits, areaUnit)}</span>
                )}
                {primary.angleDeg !== undefined && (
                  <span>∠: {primary.angleDeg.toFixed(1)}°</span>
                )}
                {primary.textContent && (
                  <span className="truncate font-sans font-medium">
                    «{primary.textContent}»
                  </span>
                )}
              </>
            ) : (
              <span>Longitud total: {formatLength(totalLength, insunits)}</span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onCopySummary(summaryText)}
            title="Copiar propiedades"
            className="tactile-btn flex h-9 w-9 items-center justify-center rounded-lg border border-current/12 hover:bg-current/8"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClear}
            aria-label="Cerrar inspector"
            className="tactile-btn flex h-9 w-9 items-center justify-center rounded-lg hover:bg-current/8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
