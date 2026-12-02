import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Activity, Check, Copy, Cpu, X } from 'lucide-react';
import type { RenderProfileId } from '../../lesscad/adaptiveGraphics';
import { lessCadEngine } from '../../lesscad/engine';
import type { CadTheme } from '../../lesscad/types';

interface DiagnosticsModalProps {
  open: boolean;
  theme: CadTheme;
  onClose: () => void;
  onProfileChanged: (profile: RenderProfileId) => void;
}

const PROFILE_OPTIONS: Array<{
  id: RenderProfileId;
  label: string;
  desc: string;
}> = [
  { id: 'auto', label: 'Automático', desc: 'Detecta la GPU del dispositivo' },
  { id: 'advanced', label: 'Avanzado', desc: 'WebGL completo (PC)' },
  { id: 'optimized', label: 'Optimizado', desc: 'WebGL ligero para móviles' },
  { id: 'compatibility', label: 'Compatibilidad', desc: 'Canvas 2D (cero fallos en Samsung/Mali)' },
];

export function DiagnosticsModal({
  open,
  theme,
  onClose,
  onProfileChanged,
}: DiagnosticsModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const diag = lessCadEngine.getDiagnostics();
  const isDark = theme === 'dark';
  const surface = isDark
    ? 'bg-[#141820] text-slate-100 border-white/12'
    : 'bg-white text-[#0B0F19] border-slate-900/12';
  const subBg = isDark ? 'bg-white/[0.04] border-white/10' : 'bg-slate-50 border-slate-900/10';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const reportText = [
    '=== INFORME TÉCNICO LESSCAD ===',
    `Fecha: ${new Date().toISOString()}`,
    `Navegador: ${diag.device.userAgent}`,
    `Plataforma: ${diag.device.platform} | Android=${diag.device.isAndroid} | Samsung=${diag.device.isSamsungDeviceOrBrowser} | iOS=${diag.device.isIOS}`,
    `Viewport: ${diag.device.viewportWidth}x${diag.device.viewportHeight} | DPR=${diag.device.devicePixelRatio}`,
    `CPU Cores: ${diag.device.hardwareConcurrency} | RAM aprox: ${diag.device.deviceMemoryGb ?? 'N/D'} GB`,
    `WebGL: ${diag.device.webglVersion}`,
    `GPU Vendor: ${diag.device.gpuVendor}`,
    `GPU Renderer: ${diag.device.gpuRenderer}`,
    `Límites WebGL: MAX_TEXTURE_SIZE=${diag.device.maxTextureSize ?? 'N/D'} | MAX_VERTEX_ATTRIBS=${diag.device.maxVertexAttribs ?? 'N/D'}`,
    `Perfil recomendado: ${diag.device.recommendedProfile} | Preferido: ${diag.preferredProfile} | Activo: ${diag.runtime.activeProfile}`,
    `Motor renderizado: ${diag.runtime.activeEngine}`,
    `Canvas px: ${diag.runtime.canvasWidth}x${diag.runtime.canvasHeight}`,
    `Entidades procesadas: ${diag.runtime.entitiesProcessed} | Renderizadas último frame: ${diag.runtime.entitiesRenderedLastFrame}`,
    `Carga: ${diag.runtime.loadTimeMs} ms | Caché=${diag.runtime.fromCache} | Estado=${diag.runtime.resourceStatus}`,
    `Pérdidas de contexto WebGL: ${diag.runtime.contextLossCount}`,
    `Errores (${diag.runtime.jsErrors.length}):`,
    ...(diag.runtime.jsErrors.length > 0 ? diag.runtime.jsErrors : ['  (ninguno)']),
  ].join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4"
        onClick={onClose}
      >
        <motion.div
          role="dialog"
          aria-label="Diagnóstico técnico y perfil gráfico"
          initial={{ opacity: 0, transform: 'translate3d(0, 20px, 0)' }}
          animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)' }}
          exit={{ opacity: 0, transform: 'translate3d(0, 16px, 0)' }}
          transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
          onClick={(e) => e.stopPropagation()}
          className={`flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:max-w-lg sm:rounded-2xl ${surface}`}
        >
          <div className="flex items-center justify-between border-b border-current/10 px-4 py-3.5">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-600" />
              <div>
                <h2 className="text-sm font-bold">Diagnóstico y Rendimiento</h2>
                <p className={`font-mono-tabular text-[11px] ${muted}`}>
                  Motor: {diag.runtime.activeEngine.toUpperCase()} · Perfil: {diag.runtime.activeProfile}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar diagnóstico"
              className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-current/8"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="cad-scroll flex-1 space-y-4 overflow-y-auto p-4 text-xs">
            {/* Render Profile Selector */}
            <div>
              <p className={`mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase ${muted}`}>
                <Cpu className="h-3.5 w-3.5" />
                <span>Perfil gráfico</span>
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {PROFILE_OPTIONS.map((opt) => {
                  const active = diag.preferredProfile === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        lessCadEngine.setRenderProfile(opt.id);
                        onProfileChanged(opt.id);
                      }}
                      className={`tactile-btn rounded-xl border p-2.5 text-left ${
                        active
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : `${subBg} hover:bg-current/5`
                      }`}
                    >
                      <span className="block font-bold">{opt.label}</span>
                      <span
                        className={`mt-0.5 block text-[10px] ${
                          active ? 'text-blue-100' : muted
                        }`}
                      >
                        {opt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Technical Report */}
            <div>
              <p className={`mb-1.5 text-[11px] font-bold uppercase ${muted}`}>
                Informe técnico para soporte remoto
              </p>
              <pre
                className={`cad-scroll max-h-56 overflow-auto rounded-xl border p-3 font-mono-tabular text-[10.5px] leading-relaxed whitespace-pre-wrap ${subBg}`}
              >
                {reportText}
              </pre>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-current/10 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="tactile-btn min-h-[42px] rounded-xl border border-current/15 px-4 text-xs font-semibold"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="tactile-btn inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              <span>{copied ? 'Informe copiado' : 'Copiar informe'}</span>
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
