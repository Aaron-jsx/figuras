import { Layers, Package, X } from 'lucide-react';
import type { ArchitecturalMaquetaSpec } from '../maquetas/maquetaTypes';

interface MaquetaSpecsSheetProps {
  spec: ArchitecturalMaquetaSpec;
  activeStepIndex: number;
  onJumpToStep: (idx: number) => void;
  onClose: () => void;
}

export function MaquetaSpecsSheet({
  spec,
  activeStepIndex,
  onJumpToStep,
  onClose,
}: MaquetaSpecsSheetProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Materiales y procedimiento de construcción"
    >
      <div className="max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-4 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <p className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-[#1E40AF]">
              {spec.code} · {spec.dimensionsCm.width} × {spec.dimensionsCm.depth} × {spec.dimensionsCm.height} cm
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-[#0B0F19]">
              Materiales y procedimiento de montaje
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ficha técnica"
            className="tactile-btn tactile-hover flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-600">
          <strong className="text-[#0B0F19]">Sistema estructural:</strong>{' '}
          {spec.structuralSystem}
        </p>

        {/* Materials */}
        <section className="mt-4">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
            <Package className="h-3.5 w-3.5 text-[#1E40AF]" />
            Lista de materiales necesarios
          </h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {spec.materials.map((mat) => (
              <div
                key={mat.name}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-bold text-[#0B0F19]">{mat.name}</p>
                  <span className="font-mono-tabular shrink-0 text-[11px] font-semibold text-[#1E40AF]">
                    {mat.quantity}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600">{mat.spec}</p>
                <p className="mt-1 text-[11px] font-medium text-slate-500">
                  Función: {mat.role}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Step-by-step */}
        <section className="mt-5">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
            <Layers className="h-3.5 w-3.5 text-[#0F766E]" />
            Secuencia real de construcción ({spec.steps.length} fases)
          </h3>
          <div className="mt-2 space-y-2">
            {spec.steps.map((step) => {
              const active = step.index === activeStepIndex;
              return (
                <button
                  key={step.index}
                  type="button"
                  onClick={() => {
                    onJumpToStep(step.index);
                    onClose();
                  }}
                  className={`tactile-btn block w-full rounded-xl border p-3 text-left transition-colors ${
                    active
                      ? 'border-[#1E40AF] bg-[#1E40AF]/6'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0B0F19]">
                      Fase {step.index + 1} · {step.title}
                    </span>
                    <span className="font-mono-tabular rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      Ir a fase
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {step.instruction}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-slate-500">
                    Comportamiento físico: {step.structuralNote}
                  </p>
                  {step.estimatedPartsNote && (
                    <p className="mt-1 text-[11px] font-semibold text-[#0F766E]">
                      Estimado: {step.estimatedPartsNote}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
