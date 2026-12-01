import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronUp,
  Columns2,
  Crosshair,
  Gauge,
  Maximize2,
  Minimize2,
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
  DEFAULT_CAMERA_FOV,
  MAX_CAMERA_FOV,
  MIN_CAMERA_FOV,
  SolidWorkshopViewport,
} from './components/SolidWorkshopViewport';
import { StudioSettingsSheet } from './components/StudioSettingsSheet';
import { TeacherCompareSheet } from './components/TeacherCompareSheet';
import {
  PLATONIC_SOLIDS,
  PLATONIC_SOLID_ORDER,
  PlatonicSolidId,
  computeSolidAnimationState,
  getActiveAssemblyCaption,
  getStepEndProgress,
} from './geometry/platonicSolids';
import {
  PersistedWorkshopState,
  getStepProgressRange,
  loadWorkshopState,
  saveWorkshopState,
} from './state/tutorialStorage';

const QUICK_SPEEDS = [0.5, 0.75, 1, 1.5] as const;

export default function App() {
  const initialSaved = useMemo(() => loadWorkshopState(), []);

  const [workshop, setWorkshop] = useState<PersistedWorkshopState>(initialSaved);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [awaitingManualNext, setAwaitingManualNext] = useState<boolean>(false);
  const [completedStepNum, setCompletedStepNum] = useState<number | null>(null);
  const [explodeFactor, setExplodeFactor] = useState<number>(0);
  const [resetCameraSeq, setResetCameraSeq] = useState<number>(0);
  const [userMovedCamera, setUserMovedCamera] = useState<boolean>(false);
  const [showTeacherCompare, setShowTeacherCompare] = useState<boolean>(false);
  // Sync is opt-in: the 3D keeps playing while the teacher clip is on screen.
  const [teacherSyncActive, setTeacherSyncActive] = useState<boolean>(false);
  const [teacherSyncProgress, setTeacherSyncProgress] = useState<number | null>(
    null,
  );
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [hudCollapsed, setHudCollapsed] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [zenFullscreen, setZenFullscreen] = useState<boolean>(false);
  // Zoom = vertical field of view. Widening it moves the camera away without
  // touching the assembly animation (which runs on its own timeline).
  const [cameraFov, setCameraFov] = useState<number>(DEFAULT_CAMERA_FOV);

  const solidId = workshop.activeSolidId;
  const solid = PLATONIC_SOLIDS[solidId];
  const solidProgress = workshop.solids[solidId].progress;
  const stickLengthCm = workshop.solids[solidId].stickLengthCm;

  // Persist workshop state cleanly with short debounce during continuous playback
  const saveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveWorkshopState(workshop);
    }, 180);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [workshop]);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) setZenFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const animState = useMemo(
    () =>
      computeSolidAnimationState(
        solid,
        stickLengthCm,
        solidProgress,
        explodeFactor,
      ),
    [solid, stickLengthCm, solidProgress, explodeFactor],
  );

  const activeStep =
    solid.steps[animState.activeStepIndex] ?? solid.steps[0];
  const liveCaption = useMemo(
    () => getActiveAssemblyCaption(solid, stickLengthCm, animState),
    [solid, stickLengthCm, animState],
  );

  // The teacher's reference appears on its own the moment a solid is finished.
  const autoCompareRef = useRef<string | null>(null);
  useEffect(() => {
    if (solidProgress < 0.999) {
      autoCompareRef.current = null;
      return;
    }
    if (autoCompareRef.current === solidId) return;
    autoCompareRef.current = solidId;
    setShowTeacherCompare(true);
  }, [solidId, solidProgress]);

  const updateActiveSolidProgress = useCallback(
    (nextProgress: number) => {
      const clamped = Math.max(0, Math.min(1, nextProgress));
      setWorkshop((prev) => ({
        ...prev,
        solids: {
          ...prev.solids,
          [prev.activeSolidId]: {
            ...prev.solids[prev.activeSolidId],
            progress: clamped,
          },
        },
      }));
    },
    [],
  );

  const handleSelectSolid = (nextId: PlatonicSolidId) => {
    setIsPlaying(false);
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    setExplodeFactor(0);
    setUserMovedCamera(false);
    setWorkshop((prev) => ({
      ...prev,
      activeSolidId: nextId,
    }));
    setResetCameraSeq((n) => n + 1);
  };

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    if (solidProgress >= 0.999) {
      updateActiveSolidProgress(0);
    }
    setIsPlaying(true);
  }, [isPlaying, solidProgress, updateActiveSolidProgress]);

  const handleRepeatStep = () => {
    const { startU } = getStepProgressRange(solid, activeStep.index);
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    updateActiveSolidProgress(startU);
    setIsPlaying(true);
  };

  const handlePrevStep = () => {
    setIsPlaying(false);
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    const { startU } = getStepProgressRange(solid, activeStep.index);
    // If already mid-step, jump to current step start; if near start, go to previous step start
    const targetIdx =
      solidProgress - startU > 0.015
        ? activeStep.index
        : Math.max(0, activeStep.index - 1);
    const targetRange = getStepProgressRange(solid, targetIdx);
    updateActiveSolidProgress(targetRange.startU);
  };

  const handleNextStep = () => {
    setIsPlaying(false);
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    const nextIdx = Math.min(solid.steps.length - 1, activeStep.index + 1);
    updateActiveSolidProgress(getStepEndProgress(solid, nextIdx));
  };

  const handleJumpToStep = (stepIndex: number) => {
    setIsPlaying(false);
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    const { startU } = getStepProgressRange(solid, stepIndex);
    updateActiveSolidProgress(startU);
  };

  const handleResetSolid = () => {
    setIsPlaying(false);
    setAwaitingManualNext(false);
    setCompletedStepNum(null);
    setExplodeFactor(0);
    updateActiveSolidProgress(0);
    setResetCameraSeq((n) => n + 1);
  };

  const handleManualStepComplete = useCallback(
    (stepIndex: number, endProgress: number) => {
      setIsPlaying(false);
      updateActiveSolidProgress(endProgress);
      setAwaitingManualNext(true);
      setCompletedStepNum(stepIndex + 1);
    },
    [updateActiveSolidProgress],
  );

  const handleResetCamera = () => {
    setUserMovedCamera(false);
    setCameraFov(DEFAULT_CAMERA_FOV);
    setWorkshop((prev) => ({ ...prev, guidedCamera: true }));
    setResetCameraSeq((n) => n + 1);
  };

  const handleZoomIn = useCallback(() => {
    setCameraFov((fov) => Math.max(MIN_CAMERA_FOV, Math.round(fov - 6)));
  }, []);

  const handleZoomOut = useCallback(() => {
    setCameraFov((fov) => Math.min(MAX_CAMERA_FOV, Math.round(fov + 6)));
  }, []);

  const handleToggleTeacherSync = () => {
    setTeacherSyncActive((prev) => {
      const next = !prev;
      // Leaving the synced pose restores the workshop framing.
      if (!next) setResetCameraSeq((n) => n + 1);
      return next;
    });
  };

  const handleCycleQuickSpeed = () => {
    const cur = workshop.playbackSpeed;
    const next =
      QUICK_SPEEDS.find((s) => s > cur + 0.02) ?? QUICK_SPEEDS[0];
    setWorkshop((prev) => ({ ...prev, playbackSpeed: next }));
  };

  const handleToggleFullscreen = async () => {
    const active = isFullscreen || zenFullscreen;
    if (active) {
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore exit errors
        }
      }
      setZenFullscreen(false);
      return;
    }

    setZenFullscreen(true);
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // iOS Safari falls back cleanly to Zen Fullscreen chrome collapse
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.code === 'Space' && !settingsOpen) {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, settingsOpen]);

  const progressPct = Math.round(solidProgress * 100);
  const inFullscreenMode = isFullscreen || zenFullscreen;

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="relative h-[100dvh] w-full overflow-hidden bg-[#F1F4F8] text-[#0B0F19]"
        data-solid={solidId}
        data-playing={isPlaying ? 'true' : 'false'}
        data-manual={workshop.manualMode ? 'true' : 'false'}
      >
        {/* Full-bleed 3D Interactive Canvas Stage */}
        <main className="absolute inset-0 h-full w-full">
          <SolidWorkshopViewport
            solidId={solidId}
            stickLengthCm={stickLengthCm}
            progress={solidProgress}
            isPlaying={isPlaying && teacherSyncProgress === null}
            manualMode={workshop.manualMode}
            playbackSpeed={workshop.playbackSpeed}
            explodeFactor={explodeFactor}
            showFaces={false}
            showFaceThreads={workshop.showFaceThreads}
            showDualFaces={workshop.showDualFaces}
            showInfiniteDual={workshop.showInfiniteDual}
            xrayInterior={workshop.xrayInterior}
            autoFadeOuter={workshop.autoFadeOuter}
            guidedCamera={workshop.guidedCamera}
            teacherSyncProgress={teacherSyncProgress}
            showGhost={true}
            cameraPreset="3_4"
            cameraPresetSeq={0}
            resetCameraSeq={resetCameraSeq}
            fov={cameraFov}
            onProgressTick={updateActiveSolidProgress}
            onManualStepComplete={handleManualStepComplete}
            onUserCameraControl={setUserMovedCamera}
          />
        </main>

        {/* Top Bar: 5-Solid Selector + Teacher Compare + Fullscreen */}
        {!inFullscreenMode ? (
          <header className="studio-header pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-2 px-3 pt-[max(8px,env(safe-area-inset-top))] sm:px-5 sm:pt-3">
            <nav
              aria-label="Seleccionar sólido platónico"
              className="studio-surface no-scrollbar pointer-events-auto flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-2xl p-1 shadow-[0_6px_24px_rgba(15,23,42,0.08)] sm:max-w-fit"
              style={{ touchAction: 'pan-x', scrollSnapType: 'x proximity' }}
            >
              {PLATONIC_SOLID_ORDER.map((id) => {
                const item = PLATONIC_SOLIDS[id];
                const active = solidId === id;
                const savedPct = Math.round(workshop.solids[id].progress * 100);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelectSolid(id)}
                    style={{ scrollSnapAlign: 'start' }}
                    className={`tactile-btn relative flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap sm:px-3.5 sm:text-sm ${
                      active
                        ? 'bg-[#0B0F19] text-white shadow-sm'
                        : 'text-slate-700 tactile-hover'
                    }`}
                  >
                    <span>{item.name}</span>
                    {savedPct > 0 && (
                      <span
                        className={`font-mono-tabular text-[10px] font-semibold ${
                          active ? 'text-sky-300' : 'text-[#1E40AF]'
                        }`}
                      >
                        {savedPct}%
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowTeacherCompare((v) => !v)}
                aria-pressed={showTeacherCompare}
                aria-label="Comparar con video del profesor"
                className={`studio-surface tactile-btn inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl px-3 text-xs font-semibold whitespace-nowrap shadow-[0_6px_24px_rgba(15,23,42,0.08)] ${
                  showTeacherCompare
                    ? 'border-[#047857] bg-[#047857] text-white'
                    : 'text-[#0B0F19] tactile-hover'
                }`}
              >
                <Columns2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span className="hidden sm:inline">Profe</span>
              </button>

              <button
                type="button"
                onClick={handleToggleFullscreen}
                aria-label="Pantalla completa"
                className="studio-surface tactile-btn tactile-hover flex h-11 w-11 items-center justify-center rounded-2xl text-[#0B0F19] shadow-[0_6px_24px_rgba(15,23,42,0.08)]"
              >
                <Maximize2 className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
          </header>
        ) : (
          <div className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between px-3 pt-[max(10px,env(safe-area-inset-top))]">
            <span className="studio-surface pointer-events-auto rounded-full px-3 py-1.5 text-xs font-bold text-[#0B0F19] shadow-sm">
              {solid.name} · {progressPct}%
            </span>
            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="studio-surface tactile-btn pointer-events-auto inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-[#0B0F19] shadow-md"
            >
              <Minimize2 className="h-4 w-4" strokeWidth={1.75} />
              Salir
            </button>
          </div>
        )}

        {/* Teacher Video Comparison Overlay (Top-right on desktop, compact top card on mobile) */}
        <div className="studio-teacher-wrap pointer-events-none fixed top-[calc(62px+env(safe-area-inset-top))] right-3 z-30 flex justify-end sm:top-[72px] sm:right-5">
          <AnimatePresence>
            {showTeacherCompare && (
              <TeacherCompareSheet
                solid={solid}
                syncActive={teacherSyncActive}
                onToggleSync={handleToggleTeacherSync}
                onSyncProgressChange={setTeacherSyncProgress}
                onClose={() => setShowTeacherCompare(false)}
              />
            )}
          </AnimatePresence>
        </div>

        {/* Live Step & Thread Guidance Strip (Left/Top, unobtrusive & collapsible) */}
        {!inFullscreenMode && (
          <aside
            className={`studio-hud pointer-events-none fixed top-[calc(62px+env(safe-area-inset-top))] left-3 z-10 w-[min(340px,calc(100vw-24px))] sm:top-[72px] sm:left-5 lg:w-[min(390px,calc(100vw-24px))] ${
              showTeacherCompare ? 'hidden md:block' : ''
            }`}
          >
            <div className="studio-surface pointer-events-auto rounded-2xl px-3.5 py-2.5 shadow-[0_8px_28px_rgba(15,23,42,0.08)]">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-2">
                  <span className="font-mono-tabular shrink-0 rounded-lg bg-[#1E40AF]/10 px-2 py-0.5 text-[11px] font-semibold text-[#1E40AF]">
                    {liveCaption.stepLabel}
                  </span>
                  <span className="font-mono-tabular truncate text-[11px] font-medium text-slate-600">
                    {liveCaption.countLabel}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setHudCollapsed((v) => !v)}
                  aria-expanded={!hudCollapsed}
                  aria-label={
                    hudCollapsed
                      ? 'Mostrar detalles del paso'
                      : 'Minimizar tarjeta de paso'
                  }
                  className="tactile-btn tactile-hover flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500"
                >
                  {hudCollapsed ? (
                    <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <ChevronUp className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </button>
              </div>

              {!hudCollapsed && (
                <div className="mt-1.5 space-y-1.5">
                  <p className="text-sm font-bold leading-snug text-[#0B0F19]">
                    {liveCaption.stepTitle}
                  </p>

                  {animState.activeThreadPath && (
                    <div className="space-y-1">
                      <p className="font-mono-tabular rounded-lg bg-slate-900/5 px-2.5 py-1 text-[11px] font-semibold text-[#0B0F19]">
                        {animState.activeThreadPath.passThroughLabel
                          ? `Sale: ${animState.activeThreadPath.fromLabel} → Pasa: ${animState.activeThreadPath.passThroughLabel} → Fin: ${animState.activeThreadPath.toLabel}`
                          : `Sale: ${animState.activeThreadPath.fromLabel} → Fin: ${animState.activeThreadPath.toLabel}`}{' '}
                        · {animState.activeThreadPath.lengthCm} cm
                      </p>
                      <div className="grid grid-cols-4 gap-1 font-mono-tabular text-[10px]">
                        {(
                          [
                            { id: 'origin', label: '1. Inicio' },
                            { id: 'introduce', label: '2. Pasa' },
                            { id: 'tie', label: '3. Amarra' },
                            { id: 'pause', label: '4. Pausa' },
                          ] as const
                        ).map((sub) => {
                          const active =
                            animState.activeThreadPath?.subPhase === sub.id;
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
                    {liveCaption.stepInstruction}
                  </p>

                  {awaitingManualNext && completedStepNum !== null && (
                    <motion.div
                      initial={{ opacity: 0, transform: 'translateY(4px)' }}
                      animate={{ opacity: 1, transform: 'translateY(0px)' }}
                      className="rounded-xl border border-[#0F766E]/25 bg-[#0F766E]/10 px-2.5 py-1.5 text-xs font-semibold text-[#0F766E]"
                    >
                      {activeStep.index < solid.steps.length - 1
                        ? `Paso ${completedStepNum} listo. Amarra en físico y toca “Continuar”.`
                        : 'Construcción completa. Rota la figura para revisarla.'}
                    </motion.div>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Bottom Thumb-Zone Control Deck (Portrait + Landscape Friendly) */}
        <footer className="studio-footer pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-2.5 pb-[max(10px,env(safe-area-inset-bottom))] sm:px-5 sm:pb-4">
          <div className="studio-surface studio-footer-panel pointer-events-auto w-full max-w-[680px] rounded-2xl px-3 py-2.5 shadow-[0_12px_36px_rgba(15,23,42,0.12)] sm:px-4 sm:py-3">
            {/* Step-segmented progress track + interactive scrubber */}
            <div className="flex items-center gap-2.5">
              <div className="min-w-0 flex-1 space-y-1.5">
                <div
                  className="flex items-center gap-1"
                  role="group"
                  aria-label="Saltar a paso"
                >
                  {solid.steps.map((step) => {
                    const active = activeStep.index === step.index;
                    const range = getStepProgressRange(solid, step.index);
                    const done = solidProgress >= range.endU - 1e-4;
                    return (
                      <button
                        key={step.index}
                        type="button"
                        onClick={() => handleJumpToStep(step.index)}
                        title={`Paso ${step.index + 1}: ${step.shortLabel}`}
                        aria-label={`Ir al paso ${step.index + 1}: ${step.shortLabel}`}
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
                  id="assembly-progress-range"
                  aria-label="Progreso de construcción"
                  type="range"
                  min={0}
                  max={100}
                  value={progressPct}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setAwaitingManualNext(false);
                    setCompletedStepNum(null);
                    updateActiveSolidProgress(Number(e.target.value) / 100);
                  }}
                  className="studio-range block w-full"
                />
              </div>

              <span className="font-mono-tabular w-11 text-right text-xs font-bold text-[#0B0F19]">
                {progressPct}%
              </span>
            </div>

            {/* Primary Thumb Transport Row (≥ 46px tap targets for one-handed use) */}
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
                <span className="hidden xs:inline sm:inline">Repetir</span>
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                className={`tactile-btn inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white whitespace-nowrap shadow-sm ${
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
                ) : awaitingManualNext && solidProgress < 0.999 ? (
                  <>
                    <Play className="h-4 w-4" strokeWidth={2.25} />
                    Continuar
                  </>
                ) : solidProgress >= 0.999 ? (
                  <>
                    <RotateCcw className="h-4 w-4" strokeWidth={2.25} />
                    Reiniciar
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" strokeWidth={2.25} />
                    {solidProgress > 0.01 ? 'Seguir' : 'Construir'}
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

            {/* Secondary Quick Row: Manual Mode · Speed · Reset View · Settings */}
            {!inFullscreenMode && (
              <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-slate-900/8 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setAwaitingManualNext(false);
                    setCompletedStepNum(null);
                    setWorkshop((prev) => ({
                      ...prev,
                      manualMode: !prev.manualMode,
                    }));
                  }}
                  aria-pressed={workshop.manualMode}
                  className={`tactile-btn inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold whitespace-nowrap ${
                    workshop.manualMode
                      ? 'border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]'
                      : 'border-slate-900/10 bg-white text-slate-600'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      workshop.manualMode ? 'bg-[#0F766E]' : 'bg-slate-400'
                    }`}
                  />
                  {workshop.manualMode ? 'Manual · Pausa/paso' : 'Continuo'}
                </button>

                <div className="flex items-center gap-1.5">
                  <div className="flex items-center gap-0.5 rounded-xl border border-slate-900/10 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={handleZoomIn}
                      aria-label="Acercar la vista"
                      className="tactile-btn tactile-hover grid h-10 w-10 place-items-center rounded-lg text-slate-600"
                    >
                      <ZoomIn className="h-4 w-4" strokeWidth={1.85} />
                    </button>
                    <span className="font-mono-tabular w-9 text-center text-[11px] font-semibold text-[#0B0F19]">
                      {cameraFov}°
                    </span>
                    <button
                      type="button"
                      onClick={handleZoomOut}
                      aria-label="Alejar la vista"
                      className="tactile-btn tactile-hover grid h-10 w-10 place-items-center rounded-lg text-slate-600"
                    >
                      <ZoomOut className="h-4 w-4" strokeWidth={1.85} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleCycleQuickSpeed}
                    aria-label="Cambiar velocidad de reproducción"
                    className="tactile-btn tactile-hover inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-900/10 bg-white px-2.5 font-mono-tabular text-[11px] font-semibold text-[#0B0F19] whitespace-nowrap"
                  >
                    <Gauge className="h-3.5 w-3.5 text-slate-500" strokeWidth={1.75} />
                    {workshop.playbackSpeed.toFixed(2).replace(/\.00$/, '')}×
                  </button>

                  <button
                    type="button"
                    onClick={handleResetCamera}
                    aria-label="Restablecer perspectiva original"
                    className={`tactile-btn inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold whitespace-nowrap ${
                      userMovedCamera
                        ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF]'
                        : 'border-slate-900/10 bg-white text-slate-700 tactile-hover'
                    }`}
                  >
                    <Crosshair className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span className="hidden sm:inline">Vista</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    aria-label="Más ajustes"
                    className="tactile-btn tactile-hover inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-slate-900/10 bg-white px-2.5 text-[11px] font-semibold text-[#0B0F19] whitespace-nowrap"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span className="hidden sm:inline">Ajustes</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </footer>

        <AnimatePresence>
          {settingsOpen && (
            <StudioSettingsSheet
              open={settingsOpen}
              solid={solid}
              stickLengthCm={stickLengthCm}
              playbackSpeed={workshop.playbackSpeed}
              explodeFactor={explodeFactor}
              guidedCamera={workshop.guidedCamera}
              autoFadeOuter={workshop.autoFadeOuter}
              xrayInterior={workshop.xrayInterior}
              showFaceThreads={workshop.showFaceThreads}
              showDualFaces={workshop.showDualFaces}
              showInfiniteDual={workshop.showInfiniteDual}
              onChangeStickLength={(cm) =>
                setWorkshop((prev) => ({
                  ...prev,
                  solids: {
                    ...prev.solids,
                    [prev.activeSolidId]: {
                      ...prev.solids[prev.activeSolidId],
                      stickLengthCm: cm,
                    },
                  },
                }))
              }
              onChangeSpeed={(speed) =>
                setWorkshop((prev) => ({ ...prev, playbackSpeed: speed }))
              }
              onChangeExplode={setExplodeFactor}
              onToggleGuidedCamera={() =>
                setWorkshop((prev) => ({
                  ...prev,
                  guidedCamera: !prev.guidedCamera,
                }))
              }
              onToggleAutoFade={() =>
                setWorkshop((prev) => ({
                  ...prev,
                  autoFadeOuter: !prev.autoFadeOuter,
                }))
              }
              onToggleXray={() =>
                setWorkshop((prev) => ({
                  ...prev,
                  xrayInterior: !prev.xrayInterior,
                }))
              }
              onToggleFaceThreads={() =>
                setWorkshop((prev) => ({
                  ...prev,
                  showFaceThreads: !prev.showFaceThreads,
                }))
              }
              onToggleDualFaces={() => {
                setWorkshop((prev) => ({
                  ...prev,
                  showDualFaces: !prev.showDualFaces,
                }));
              }}
              onToggleInfiniteDual={() =>
                setWorkshop((prev) => ({
                  ...prev,
                  showInfiniteDual: !prev.showInfiniteDual,
                }))
              }
              onResetSolid={handleResetSolid}
              onClose={() => setSettingsOpen(false)}
            />
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
