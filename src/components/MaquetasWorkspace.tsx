import { useCallback, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  Gauge,
  Image as ImageIcon,
  Layers,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeMaquetaAnimationState,
  getMaquetaStepRange,
} from '../maquetas/cuboTensadoModel';
import {
  MAQUETA_ORDER,
  MAQUETA_REGISTRY,
  getMaquetaById,
} from '../maquetas/maquetaRegistry';
import type { MaquetaId, MaquetaLayerId } from '../maquetas/maquetaTypes';
import {
  type GraphicsQualityPreset,
  loadSavedGraphicsQuality,
  saveGraphicsQuality,
} from '../scene/graphicsProfile';
import { MaquetaReferencesSheet } from './MaquetaReferencesSheet';
import { MaquetaSettingsSheet } from './MaquetaSettingsSheet';
import { MaquetaSpecsSheet } from './MaquetaSpecsSheet';
import {
  MaquetaViewport,
  type MaquetaCameraPreset,
  type MaquetaSelectedComponent,
} from './MaquetaViewport';

const LAYER_LABELS: Array<{ id: MaquetaLayerId; label: string }> = [
  { id: 'structure', label: 'Cubo' },
  { id: 'anchors', label: 'Anclajes' },
  { id: 'threads', label: 'Hilos' },
  { id: 'oculus_core', label: 'Óculo' },
  { id: 'membranes', label: 'Membranas' },
];

const QUICK_SPEEDS = [0.5, 0.75, 1, 1.5] as const;

const SUBPHASE_STEPS = [
  { id: 'anchor', label: '1. Anclar' },
  { id: 'place', label: '2. Colocar' },
  { id: 'tension', label: '3. Tensar' },
  { id: 'fix', label: '4. Fijar' },
] as const;

export function MaquetasWorkspace() {
  const [activeId, setActiveId] = useState<MaquetaId>(MAQUETA_ORDER[0]);
  const [progress, setProgress] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [manualMode, setManualMode] = useState<boolean>(true);
  const [awaitingManualNext, setAwaitingManualNext] = useState<boolean>(false);
  const [completedStepNum, setCompletedStepNum] = useState<number | null>(null);
  const [speed, setSpeed] = useState<number>(1);
  const [explodeFactor, setExplodeFactor] = useState<number>(0);
  const [guidedCamera, setGuidedCamera] = useState<boolean>(true);
  const [autoFadeOuter, setAutoFadeOuter] = useState<boolean>(true);
  const [xrayOuter, setXrayOuter] = useState<boolean>(false);
  const [highlightEstimated, setHighlightEstimated] = useState<boolean>(false);
  const [qualityPreset, setQualityPreset] = useState<GraphicsQualityPreset>(() =>
    loadSavedGraphicsQuality(),
  );
  const [visibleLayers, setVisibleLayers] = useState<Record<MaquetaLayerId, boolean>>({
    structure: true,
    anchors: true,
    threads: true,
    oculus_core: true,
    membranes: true,
  });
  const [cameraPreset, setCameraPreset] = useState<MaquetaCameraPreset>('3_4');
  const [cameraPresetSeq, setCameraPresetSeq] = useState<number>(0);
  const [resetCameraSeq, setResetCameraSeq] = useState<number>(0);
  const [userMovedCamera, setUserMovedCamera] = useState<boolean>(false);
  const [fov, setFov] = useState<number>(36);
  const [hudCollapsed, setHudCollapsed] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [showRefs, setShowRefs] = useState<boolean>(false);
  const [showSpecs, setShowSpecs] = useState<boolean>(false);
  const [selectedPart, setSelectedPart] = useState<MaquetaSelectedComponent | null>(null);

  const spec = useMemo(() => getMaquetaById(activeId), [activeId]);
  const animState = useMemo(
    () => computeMaquetaAnimationState(spec, progress),
    [spec, progress],
  );
  const activeStep = spec.steps[animState.activeStepIndex] ?? spec.steps[0];
  const progressPct = Math.round(progress * 100);

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    if (progress >= 0.999) {
      setProgress(0);
    }
    setIsPlaying(true);
  }, [isPlaying, progress]);

  const handleManualStepComplete = useCallback(
    (stepIndex: number, endU: number) => {
      setIsPlaying(false);
      setProgress(endU);
      setAwaitingManualNext(true);
      setCompletedStepNum(stepIndex + 1);
    },
    [],
  );

  const handlePrevStep = () => {
    setIsPlaying(false);
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    const { startU } = getMaquetaStepRange(spec, activeStep.index);
    const targetIdx =
      progress - startU > 0.02
        ? activeStep.index
        : Math.max(0, activeStep.index - 1);
    setProgress(getMaquetaStepRange(spec, targetIdx).startU);
  };

  const handleNextStep = () => {
    setIsPlaying(false);
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    const nextIdx = Math.min(spec.steps.length - 1, activeStep.index + 1);
    setProgress(getMaquetaStepRange(spec, nextIdx).endU);
  };

  const handleJumpStep = (stepIndex: number) => {
    setIsPlaying(false);
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    setProgress(getMaquetaStepRange(spec, stepIndex).startU);
  };

  const handleRepeatStep = () => {
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    setProgress(getMaquetaStepRange(spec, activeStep.index).startU);
    setIsPlaying(true);
  };

  const handleResetMaqueta = () => {
    setIsPlaying(false);
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    setExplodeFactor(0);
    setProgress(0);
    setUserMovedCamera(false);
    setResetCameraSeq((n) => n + 1);
  };

  const handleSelectPreset = (preset: MaquetaCameraPreset) => {
    setCameraPreset(preset);
    setCameraPresetSeq((n) => n + 1);
    setUserMovedCamera(false);
  };

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#F1F4F8] text-[#0B0F19]"
      data-testid="maquetas-workspace"
      data-maqueta={activeId}
      data-playing={isPlaying ? 'true' : 'false'}
      data-manual={manualMode ? 'true' : 'false'}
    >
      {/* Full-bleed 3D Architectural Model Stage */}
      <main className="absolute inset-0 h-full w-full">
        <MaquetaViewport
          spec={spec}
          progress={progress}
          isPlaying={isPlaying}
          manualMode={manualMode}
          playbackSpeed={speed}
          explodeFactor={explodeFactor}
          visibleLayers={visibleLayers}
          xrayOuter={xrayOuter}
          autoFadeOuter={autoFadeOuter}
          guidedCamera={guidedCamera}
          highlightEstimated={highlightEstimated}
          qualityPreset={qualityPreset}
          cameraPreset={cameraPreset}
          cameraPresetSeq={cameraPresetSeq}
          resetCameraSeq={resetCameraSeq}
          fov={fov}
          onProgressTick={setProgress}
          onManualStepComplete={handleManualStepComplete}
          onPlaybackComplete={() => setIsPlaying(false)}
          onSelectComponent={setSelectedPart}
          onUserCameraControl={setUserMovedCamera}
        />
      </main>

      {/* Secondary Sub-Bar: Scalable Maqueta History Selector + Quick Reference/Specs */}
      <div className="pointer-events-none fixed inset-x-0 top-[calc(62px+env(safe-area-inset-top))] z-20 flex flex-nowrap items-center justify-between gap-1.5 px-3 sm:top-[72px] sm:gap-2 sm:px-5">
        <div className="studio-surface no-scrollbar pointer-events-auto flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-2xl p-1 shadow-[0_6px_22px_rgba(15,23,42,0.08)] sm:max-w-fit sm:flex-none">
          {MAQUETA_ORDER.map((id) => {
            const item = MAQUETA_REGISTRY[id];
            const active = id === activeId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveId(id);
                  setIsPlaying(false);
                  setAwaitingManualNext(false);
                  setCompletedStepNum(null);
                  setProgress(1);
                }}
                className={`tactile-btn inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold whitespace-nowrap sm:px-3 ${
                  active ? 'bg-[#0B0F19] text-white' : 'text-slate-700 tactile-hover'
                }`}
              >
                <span className="font-mono-tabular text-[10px] opacity-75">
                  {item.code}
                </span>
                <span className="max-w-[130px] truncate sm:max-w-none">{item.title}</span>
              </button>
            );
          })}
        </div>

        <div className="pointer-events-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => setShowRefs(true)}
            aria-label="Ver fotografías de referencia"
            className="studio-surface tactile-btn tactile-hover inline-flex min-h-[42px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold whitespace-nowrap text-[#0B0F19] shadow-sm sm:gap-1.5 sm:px-3"
          >
            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#1E40AF]" />
            <span className="hidden sm:inline">Referencias</span>
            <span className="sm:hidden">Refs</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSpecs(true)}
            aria-label="Ver materiales y procedimiento"
            className="studio-surface tactile-btn tactile-hover inline-flex min-h-[42px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold whitespace-nowrap text-[#0B0F19] shadow-sm sm:gap-1.5 sm:px-3"
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
            <span className="hidden sm:inline">Materiales y guía</span>
            <span className="sm:hidden">Guía</span>
          </button>
        </div>
      </div>

      {/* Left Step Guidance Card (Platonic-parity 4-stage sub-phase + manual pause prompt) */}
      <aside className="studio-hud pointer-events-none fixed top-[calc(114px+env(safe-area-inset-top))] left-3 z-10 w-[min(360px,calc(100vw-24px))] sm:top-[126px] sm:left-5">
        <div className="studio-surface pointer-events-auto rounded-2xl px-3.5 py-2.5 shadow-[0_8px_28px_rgba(15,23,42,0.08)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-mono-tabular shrink-0 rounded-lg bg-[#1E40AF]/10 px-2 py-0.5 text-[11px] font-semibold text-[#1E40AF]">
                Paso {activeStep.index + 1}/{spec.steps.length}
              </span>
              <span className="font-mono-tabular truncate text-[11px] font-medium text-slate-600">
                {animState.placedBeamCount}/{spec.beams.length} listones ·{' '}
                {animState.placedMembraneCount}/{spec.membranes.length} membranas
              </span>
            </div>
            <button
              type="button"
              onClick={() => setHudCollapsed((v) => !v)}
              aria-expanded={!hudCollapsed}
              aria-label={hudCollapsed ? 'Expandir guía' : 'Minimizar guía'}
              className="tactile-btn tactile-hover flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500"
            >
              {hudCollapsed ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </button>
          </div>

          {!hudCollapsed && (
            <div className="mt-1.5 space-y-1.5">
              <p className="text-sm font-bold leading-snug text-[#0B0F19]">
                {activeStep.title}
              </p>

              {animState.activeElement && (
                <div className="space-y-1">
                  <p className="font-mono-tabular truncate rounded-lg bg-slate-900/5 px-2.5 py-1 text-[11px] font-semibold text-[#0B0F19]">
                    {animState.activeElement.category}: {animState.activeElement.label}
                  </p>
                  <div className="grid grid-cols-4 gap-1 font-mono-tabular text-[10px]">
                    {SUBPHASE_STEPS.map((sub) => {
                      const active = animState.activeElement?.subPhase === sub.id;
                      return (
                        <span
                          key={sub.id}
                          className={`rounded-md px-1 py-0.5 text-center font-semibold ${
                            active
                              ? 'bg-[#1E40AF] text-white'
                              : 'bg-slate-900/5 text-slate-500'
                          }`}
                        >
                          {sub.label}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              <p className="studio-hud-secondary text-xs leading-relaxed text-slate-600">
                {activeStep.instruction}
              </p>

              {activeStep.estimatedPartsNote && (
                <p className="rounded-lg bg-[#0F766E]/10 px-2.5 py-1 text-[11px] font-medium text-[#0F766E]">
                  Reconstrucción interna: {activeStep.estimatedPartsNote}
                </p>
              )}

              {awaitingManualNext && completedStepNum !== null && (
                <motion.div
                  initial={{ opacity: 0, transform: 'translateY(4px)' }}
                  animate={{ opacity: 1, transform: 'translateY(0px)' }}
                  className="rounded-xl border border-[#0F766E]/25 bg-[#0F766E]/10 px-2.5 py-1.5 text-xs font-semibold text-[#0F766E]"
                >
                  {activeStep.index < spec.steps.length - 1
                    ? `Paso ${completedStepNum} listo. Fija la unión en físico y toca “Continuar”.`
                    : 'Maqueta completada. Rota y revisa la tensión global.'}
                </motion.div>
              )}
            </div>
          )}
        </div>

        {/* Selected Component Inspector Card */}
        {selectedPart && (
          <div className="studio-surface pointer-events-auto mt-2 rounded-2xl border border-[#1E40AF]/30 px-3.5 py-2.5 shadow-md">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono-tabular text-[10px] font-semibold uppercase text-[#1E40AF]">
                  {selectedPart.category} · Paso {selectedPart.stepIndex + 1}
                </p>
                <p className="text-xs font-bold text-[#0B0F19]">
                  {selectedPart.label}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  {selectedPart.material}
                </p>
                {selectedPart.estimated && (
                  <p className="mt-1 inline-block rounded-md bg-[#0F766E]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F766E]">
                    Parte interna/posterior estimada (ΣF = 0)
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedPart(null)}
                aria-label="Cerrar inspección de pieza"
                className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                ×
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Right Desktop Control Rail (Layers, X-Ray, Explosion, Camera Presets) */}
      <aside className="pointer-events-none fixed top-[126px] right-5 z-10 hidden w-60 flex-col gap-2 lg:flex">
        <div className="studio-surface pointer-events-auto rounded-2xl p-3 shadow-[0_8px_28px_rgba(15,23,42,0.08)]">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <Layers className="h-3.5 w-3.5 text-[#1E40AF]" />
            Capas y visibilidad
          </p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {LAYER_LABELS.map((item) => {
              const on = visibleLayers[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    setVisibleLayers((prev) => ({
                      ...prev,
                      [item.id]: !prev[item.id],
                    }))
                  }
                  aria-pressed={on}
                  className={`tactile-btn min-h-[34px] rounded-xl border px-2 text-xs font-semibold ${
                    on
                      ? 'border-[#1E40AF]/30 bg-[#1E40AF]/10 text-[#1E40AF]'
                      : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 space-y-1.5 border-t border-slate-200 pt-2.5">
            <button
              type="button"
              onClick={() => setXrayOuter((v) => !v)}
              aria-pressed={xrayOuter}
              className={`tactile-btn flex min-h-[36px] w-full items-center justify-between rounded-xl border px-2.5 text-xs font-semibold ${
                xrayOuter
                  ? 'border-[#0F766E] bg-[#0F766E] text-white'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5" />
                Rayos X interior
              </span>
              <span>{xrayOuter ? 'Activo' : 'Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => setHighlightEstimated((v) => !v)}
              aria-pressed={highlightEstimated}
              className={`tactile-btn flex min-h-[36px] w-full items-center justify-between rounded-xl border px-2.5 text-xs font-semibold ${
                highlightEstimated
                  ? 'border-[#0F766E] bg-[#0F766E]/15 text-[#0F766E]'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <span>Resaltar estimadas</span>
              <span>{highlightEstimated ? 'Sí' : 'No'}</span>
            </button>

            <div className="pt-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                <span>Despiece radial</span>
                <span className="font-mono-tabular">
                  {Math.round(explodeFactor * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Factor de despiece"
                min={0}
                max={100}
                value={Math.round(explodeFactor * 100)}
                onChange={(e) => setExplodeFactor(Number(e.target.value) / 100)}
                className="studio-range mt-1 block w-full"
              />
            </div>
          </div>

          <div className="mt-2.5 border-t border-slate-200 pt-2.5">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Camera className="h-3.5 w-3.5 text-[#1E40AF]" />
              Cámaras
            </p>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: '3_4', label: '3/4 Taller' },
                  { id: 'zenith', label: 'Cenital' },
                  { id: 'isometric', label: 'Isométrica' },
                  { id: 'interior', label: 'Interior' },
                ] as const
              ).map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => handleSelectPreset(cam.id)}
                  className={`tactile-btn min-h-[32px] rounded-lg border px-2 text-[11px] font-semibold ${
                    cameraPreset === cam.id
                      ? 'border-[#0B0F19] bg-[#0B0F19] text-white'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {cam.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* Bottom Thumb Playback Deck (Platonic-parity layout & controls) */}
      <footer className="studio-footer pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-2.5 pb-[max(10px,env(safe-area-inset-bottom))] sm:px-5 sm:pb-4">
        <div className="studio-surface studio-footer-panel pointer-events-auto w-full max-w-[680px] rounded-2xl px-3 py-2.5 shadow-[0_12px_36px_rgba(15,23,42,0.12)] sm:px-4 sm:py-3">
          <div className="flex items-center gap-2.5">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-1" role="group" aria-label="Pasos de maqueta">
                {spec.steps.map((st) => {
                  const range = getMaquetaStepRange(spec, st.index);
                  const active = activeStep.index === st.index;
                  const done = progress >= range.endU - 1e-4;
                  return (
                    <button
                      key={st.index}
                      type="button"
                      onClick={() => handleJumpStep(st.index)}
                      title={`Paso ${st.index + 1}: ${st.shortLabel}`}
                      aria-label={`Ir a paso ${st.index + 1}: ${st.shortLabel}`}
                      className={`tactile-btn h-2.5 flex-1 rounded-full transition-colors ${
                        active
                          ? 'bg-[#1E40AF]'
                          : done
                            ? 'bg-[#1E40AF]/45'
                            : 'bg-slate-900/12'
                      }`}
                    />
                  );
                })}
              </div>
              <input
                type="range"
                aria-label="Progreso de montaje de maqueta"
                min={0}
                max={100}
                value={progressPct}
                onChange={(e) => {
                  setIsPlaying(false);
                  setAwaitingManualNext(false);
                  setCompletedStepNum(null);
                  setProgress(Number(e.target.value) / 100);
                }}
                className="studio-range block w-full"
              />
            </div>
            <span className="font-mono-tabular w-11 text-right text-xs font-bold text-[#0B0F19]">
              {progressPct}%
            </span>
          </div>

          <div className="mt-2.5 flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handlePrevStep}
              aria-label="Paso anterior"
              className="tactile-btn tactile-hover flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-900/10 bg-white text-[#0B0F19]"
            >
              <SkipBack className="h-4 w-4" strokeWidth={2} />
            </button>

            <button
              type="button"
              onClick={handleRepeatStep}
              aria-label="Repetir paso actual"
              className="tactile-btn tactile-hover inline-flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-900/10 bg-white px-3 text-xs font-semibold text-[#0B0F19] whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" strokeWidth={1.85} />
              <span className="hidden sm:inline">Repetir</span>
            </button>

            <button
              type="button"
              onClick={handleTogglePlay}
              className={`tactile-btn inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white shadow-sm ${
                isPlaying
                  ? 'bg-amber-600'
                  : awaitingManualNext
                    ? 'bg-[#0F766E]'
                    : 'bg-[#1E40AF]'
              }`}
            >
              {isPlaying ? (
                <>
                  <Pause className="h-4 w-4" strokeWidth={2.25} />
                  Pausar
                </>
              ) : awaitingManualNext && progress < 0.999 ? (
                <>
                  <Play className="h-4 w-4" strokeWidth={2.25} />
                  Continuar
                </>
              ) : progress >= 0.999 ? (
                <>
                  <RotateCcw className="h-4 w-4" strokeWidth={2.25} />
                  Reiniciar montaje
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" strokeWidth={2.25} />
                  {progress > 0.01 ? 'Seguir' : 'Construir'}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleNextStep}
              aria-label="Paso siguiente"
              className="tactile-btn tactile-hover flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-900/10 bg-white text-[#0B0F19]"
            >
              <SkipForward className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-900/8 pt-2">
            <button
              type="button"
              onClick={() => {
                setAwaitingManualNext(false);
                setCompletedStepNum(null);
                setManualMode((v) => !v);
              }}
              aria-pressed={manualMode}
              className={`tactile-btn inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2 text-[11px] font-semibold whitespace-nowrap sm:min-h-[44px] sm:px-2.5 ${
                manualMode
                  ? 'border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]'
                  : 'border-slate-900/10 bg-white text-slate-600'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  manualMode ? 'bg-[#0F766E]' : 'bg-slate-400'
                }`}
              />
              {manualMode ? (
                <>
                  Manual<span className="hidden sm:inline"> · Pausa/paso</span>
                </>
              ) : (
                'Continuo'
              )}
            </button>

            <div className="flex items-center gap-1 sm:gap-1.5">
              <div className="flex items-center gap-0.5 rounded-xl border border-slate-900/10 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setFov((f) => Math.max(18, f - 6))}
                  aria-label="Acercar maqueta"
                  className="tactile-btn tactile-hover grid h-9 w-8 place-items-center rounded-lg text-slate-600 sm:h-10 sm:w-10"
                >
                  <ZoomIn className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                </button>
                <span className="font-mono-tabular w-8 text-center text-[11px] font-semibold sm:w-9">
                  {fov}°
                </span>
                <button
                  type="button"
                  onClick={() => setFov((f) => Math.min(72, f + 6))}
                  aria-label="Alejar maqueta"
                  className="tactile-btn tactile-hover grid h-9 w-8 place-items-center rounded-lg text-slate-600 sm:h-10 sm:w-10"
                >
                  <ZoomOut className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const next = QUICK_SPEEDS.find((s) => s > speed + 0.02) ?? QUICK_SPEEDS[0];
                  setSpeed(next);
                }}
                aria-label="Cambiar velocidad de animación"
                className="tactile-btn tactile-hover inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-900/10 bg-white px-2 font-mono-tabular text-[11px] font-semibold whitespace-nowrap text-[#0B0F19] sm:min-h-[44px] sm:px-2.5"
              >
                <Gauge className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                {speed.toFixed(2).replace(/\.00$/, '')}×
              </button>

              <button
                type="button"
                onClick={() => {
                  setFov(36);
                  setGuidedCamera(true);
                  setResetCameraSeq((n) => n + 1);
                  setUserMovedCamera(false);
                }}
                aria-label="Restablecer vista de maqueta"
                className={`tactile-btn inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-xl border px-2 text-[11px] font-semibold whitespace-nowrap sm:min-h-[44px] sm:min-w-[44px] sm:px-2.5 ${
                  userMovedCamera
                    ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF]'
                    : 'border-slate-900/10 bg-white text-slate-700 tactile-hover'
                }`}
              >
                <Crosshair className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Vista</span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Más ajustes de maqueta"
                className="tactile-btn tactile-hover inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-xl border border-slate-900/10 bg-white px-2 text-[11px] font-semibold text-[#0B0F19] whitespace-nowrap sm:min-h-[44px] sm:min-w-[44px] sm:px-2.5"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Ajustes</span>
              </button>
            </div>
          </div>
        </div>
      </footer>

      <AnimatePresence>
        {settingsOpen && (
          <MaquetaSettingsSheet
            open={settingsOpen}
            spec={spec}
            playbackSpeed={speed}
            explodeFactor={explodeFactor}
            guidedCamera={guidedCamera}
            autoFadeOuter={autoFadeOuter}
            xrayOuter={xrayOuter}
            highlightEstimated={highlightEstimated}
            qualityPreset={qualityPreset}
            onChangeSpeed={setSpeed}
            onChangeExplode={setExplodeFactor}
            onToggleGuidedCamera={() => setGuidedCamera((v) => !v)}
            onToggleAutoFade={() => setAutoFadeOuter((v) => !v)}
            onToggleXray={() => setXrayOuter((v) => !v)}
            onToggleHighlightEstimated={() => setHighlightEstimated((v) => !v)}
            onChangeQualityPreset={(preset) => {
              setQualityPreset(preset);
              saveGraphicsQuality(preset);
            }}
            onResetMaqueta={handleResetMaqueta}
            onClose={() => setSettingsOpen(false)}
          />
        )}
        {showRefs && (
          <MaquetaReferencesSheet
            spec={spec}
            onSelectCamera={handleSelectPreset}
            onClose={() => setShowRefs(false)}
          />
        )}
        {showSpecs && (
          <MaquetaSpecsSheet
            spec={spec}
            activeStepIndex={activeStep.index}
            onJumpToStep={handleJumpStep}
            onClose={() => setShowSpecs(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
