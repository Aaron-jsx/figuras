import { Camera, Info, X } from 'lucide-react';
import type { ArchitecturalMaquetaSpec } from '../maquetas/maquetaTypes';
import type { MaquetaCameraPreset } from './MaquetaViewport';

interface MaquetaReferencesSheetProps {
  spec: ArchitecturalMaquetaSpec;
  onSelectCamera: (preset: MaquetaCameraPreset) => void;
  onClose: () => void;
}

export function MaquetaReferencesSheet({
  spec,
  onSelectCamera,
  onClose,
}: MaquetaReferencesSheetProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Fotografías de referencia y partes estimadas"
    >
      <div className="max-h-[90dvh] w-full max-w-4xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-4 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <p className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-[#1E40AF]">
              {spec.code} · Archivo de referencias
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-[#0B0F19]">
              {spec.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar referencias"
            className="tactile-btn tactile-hover flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {spec.referencePhotos.map((photo) => (
            <article
              key={photo.id}
              className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                <img
                  src={photo.src}
                  alt={photo.title}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                <div>
                  <h3 className="text-sm font-bold text-[#0B0F19]">
                    {photo.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {photo.caption}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectCamera(photo.cameraPreset);
                    onClose();
                  }}
                  className="tactile-btn inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#1E40AF] px-3 text-xs font-semibold text-white"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Alinear cámara 3D a esta vista
                </button>
              </div>
            </article>
          ))}
        </div>

        <div className="mt-4 rounded-2xl border border-[#0F766E]/25 bg-[#0F766E]/8 p-3.5">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
            <div className="space-y-1 text-xs leading-relaxed text-slate-700">
              <p className="font-bold text-[#0F766E]">
                Transparencia de reconstrucción (partes ocultas estimadas)
              </p>
              <p>{spec.oculusCore.estimatedNote}</p>
              <p>
                Las caras lateral izquierda, posterior e inferior mantienen simetría geométrica de 4 puntas por cuadrante y equilibrio tensional (ΣF = 0), identificables en el visor activando <strong>Resaltar estimadas</strong> o haciendo clic sobre cualquier pieza.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
