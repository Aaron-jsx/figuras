import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Contrast,
  Crop,
  Crosshair,
  EyeOff,
  FlipHorizontal2,
  Grid2x2,
  HelpCircle,
  Layers,
  Lock,
  Maximize2,
  RotateCcw,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  type CalcoCategory,
  type CalcoSceneData,
  type CalcoStagePreset,
  type CalcoTileRegion,
  computeCalcoTiles,
  computePixelsPerDrawingUnit,
  isCalibrationStale,
  loadCalibration,
  saveCalibration,
  type ScreenCalibration,
} from '../../lesscad/calcoModel';
import {
  type CalcoCameraState,
  CalcoLightTableRenderer,
  type CalcoPerfMetrics,
} from '../../lesscad/calcoRenderer';
import { getUnitMeta } from '../../lesscad/measurements';
import type { ExerciseSheet, WorldBox2D } from '../../lesscad/types';
import { CalcoExerciseDrawer } from './CalcoExerciseDrawer';
import { CalcoTour, isCalcoTourDone } from './CalcoTour';

interface CalcoModeWorkspaceProps {
  scene: CalcoSceneData;
  exercises: ExerciseSheet[];
  onSelectExerciseInCalco: (ex: ExerciseSheet) => void;
  onExit: () => void;
}

const SCALE_PRESETS = [1, 2, 5, 10, 20, 25, 50, 100];

const PAPER_PRESETS: Array<{ id: string; label: string; widthCm: number; heightCm: number }> = [
  { id: 'none', label: 'Sin papel', widthCm: 0, heightCm: 0 },
  { id: 'a4-h', label: 'A4 Horiz.', widthCm: 29.7, heightCm: 21.0 },
  { id: 'a4-v', label: 'A4 Vert.', widthCm: 21.0, heightCm: 29.7 },
  { id: 'carta-h', label: 'Carta H.', widthCm: 27.94, heightCm: 21.59 },
  { id: 'a3-h', label: 'A3 Horiz.', widthCm: 42.0, heightCm: 29.7 },
];

interface SavedExerciseCalcoState {
  centerX: number;
  centerY: number;
  pxPerUnit: number;
  rotationDeg: number;
  flipX: boolean;
  principalWidthPx: number;
  auxiliarWidthPx: number;
  distinguishAux: boolean;
  contrastPct: number;
  invertColors: boolean;
  hideFrame: boolean;
  activeScaleDenom: number | null;
}

const EXERCISE_STATE_PREFIX = 'lesscad:calco-ex:v2:';

function loadSavedExerciseState(id: string): SavedExerciseCalcoState | null {
  try {
    const raw = localStorage.getItem(`${EXERCISE_STATE_PREFIX}${id}`);
    if (!raw) return null;
    return JSON.parse(raw) as SavedExerciseCalcoState;
  } catch {
    return null;
  }
}

function saveExerciseState(id: string, state: SavedExerciseCalcoState): void {
  try {
    localStorage.setItem(`${EXERCISE_STATE_PREFIX}${id}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota
  }
}

export function CalcoModeWorkspace({
  scene,
  exercises,
  onSelectExerciseInCalco,
  onExit,
}: CalcoModeWorkspaceProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<CalcoLightTableRenderer | null>(null);

  // Visual tracing settings
  const [principalWidthPx, setPrincipalWidthPx] = useState(1.6);
  const [auxiliarWidthPx, setAuxiliarWidthPx] = useState(0.95);
  const [distinguishAux, setDistinguishAux] = useState(true);
  const [contrastPct, setContrastPct] = useState(100);
  const [invertColors, setInvertColors] = useState(false);
  const [flipX, setFlipX] = useState(false);
  const [hideFrame, setHideFrame] = useState(false);
  const [autoRotateFit, setAutoRotateFit] = useState(false);

  // Camera readout synced on discrete actions / end of gesture (never 60fps React re-renders)
  const [camReadout, setCamReadout] = useState<CalcoCameraState>({
    centerX: 0,
    centerY: 0,
    pxPerUnit: 1,
    rotationDeg: 0,
    flipX: false,
  });
  const [activeScaleDenom, setActiveScaleDenom] = useState<number | null>(null);
  const [customScale, setCustomScale] = useState('15');
  const [customAngleInput, setCustomAngleInput] = useState('0');
  const [nudgeStepMm, setNudgeStepMm] = useState<1 | 5>(1);

  // Physical screen calibration
  const [calibration, setCalibration] = useState<ScreenCalibration | null>(() =>
    loadCalibration()
  );
  const [tempPxPerCm, setTempPxPerCm] = useState<number>(
    () => loadCalibration()?.pxPerCm ?? 38
  );
  const calibrationStale = isCalibrationStale(calibration);

  // Precision overlays
  const [showGuides, setShowGuides] = useState(false);
  const [paperPresetId, setPaperPresetId] = useState('none');

  // Staged tracing categories + individual DWG layers
  const [visibleCats, setVisibleCats] = useState<Record<CalcoCategory, boolean>>({
    principal: true,
    auxiliar: true,
    visibilidad: true,
    cotas: true,
    textos: true,
    marco: true,
  });
  const [hiddenLayers, setHiddenLayers] = useState<Set<string>>(() => new Set());
  const [stagePreset, setStagePreset] = useState<CalcoStagePreset>('all');

  // Tile splitting for oversized drawings
  const [tilesEnabled, setTilesEnabled] = useState(false);
  const [activeTileIdx, setActiveTileIdx] = useState(0);

  // Region box selection
  const [regionSelectMode, setRegionSelectMode] = useState(false);
  const regionDragRef = useRef<{ active: boolean; x1: number; y1: number }>({
    active: false,
    x1: 0,
    y1: 0,
  });

  // Panels & UI visibility / Locking
  const [activePanel, setActivePanel] = useState<
    null | 'style' | 'scale' | 'precision' | 'stages' | 'tiles'
  >(null);
  const [exercisesDrawerOpen, setExercisesDrawerOpen] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [controlsHidden, setControlsHidden] = useState(false);
  const [unlockHold, setUnlockHold] = useState<{
    active: boolean;
    x: number;
    y: number;
    pct: number;
  }>({ active: false, x: 0, y: 0, pct: 0 });
  const [tourOpen, setTourOpen] = useState(() => !isCalcoTourDone());
  const [perfMetrics, setPerfMetrics] = useState<CalcoPerfMetrics | null>(null);

  const inactivityTimerRef = useRef<number | null>(null);
  const pointerStateRef = useRef<{
    pointers: Map<number, { x: number; y: number }>;
    lastX: number;
    lastY: number;
    pinchDist: number | null;
  }>({ pointers: new Map(), lastX: 0, lastY: 0, pinchDist: null });

  const effectivePxPerCm = calibration?.pxPerCm ?? tempPxPerCm;
  const activePaper = useMemo(() => {
    const p = PAPER_PRESETS.find((x) => x.id === paperPresetId);
    return p && p.widthCm > 0 ? { widthCm: p.widthCm, heightCm: p.heightCm } : null;
  }, [paperPresetId]);

  // Initialize imperative Light Table Renderer once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new CalcoLightTableRenderer(canvas, (cam) => {
      setCamReadout(cam);
      setCustomAngleInput(String(Math.round(cam.rotationDeg * 10) / 10));
    });
    rendererRef.current = renderer;

    const onResize = () => renderer.scheduleRender();
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      renderer.destroy();
      rendererRef.current = null;
    };
  }, []);

  // Load scene into renderer & restore saved per-exercise state if available
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setScene(scene);

    const saved = loadSavedExerciseState(scene.id);
    if (saved) {
      setPrincipalWidthPx(saved.principalWidthPx);
      setAuxiliarWidthPx(saved.auxiliarWidthPx);
      setDistinguishAux(saved.distinguishAux);
      setContrastPct(saved.contrastPct);
      setInvertColors(saved.invertColors);
      setFlipX(saved.flipX);
      setHideFrame(saved.hideFrame);
      setActiveScaleDenom(saved.activeScaleDenom);
      renderer.setCamera({
        centerX: saved.centerX,
        centerY: saved.centerY,
        pxPerUnit: saved.pxPerUnit,
        rotationDeg: saved.rotationDeg,
        flipX: saved.flipX,
      });
    } else {
      renderer.fitBox(scene.bounds, 'contain', autoRotateFit, 12);
      setActiveScaleDenom(null);
    }

    setTilesEnabled(false);
    setActiveTileIdx(0);
    setHiddenLayers(new Set());
    setPerfMetrics(renderer.getPerfMetrics());
  }, [scene, autoRotateFit]);

  // Sync style to renderer without recreating paths
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    const tiles: CalcoTileRegion[] = tilesEnabled
      ? computeCalcoTiles(
          hideFrame ? scene.geometryBounds : scene.bounds,
          (window.innerWidth * 0.88) / Math.max(0.0001, camReadout.pxPerUnit),
          (window.innerHeight * 0.84) / Math.max(0.0001, camReadout.pxPerUnit),
          0.15
        )
      : [];

    renderer.updateStyle({
      principalWidthPx,
      auxiliarWidthPx,
      distinguishAux,
      contrastPct,
      invertColors,
      showAlignmentGuides: showGuides,
      paperMarginCm: activePaper,
      pxPerCm: effectivePxPerCm,
      visibleCats: {
        ...visibleCats,
        marco: hideFrame ? false : visibleCats.marco,
      },
      hiddenLayers,
      activeTile: tilesEnabled ? tiles[activeTileIdx] ?? null : null,
      isLocked,
    });
  }, [
    principalWidthPx,
    auxiliarWidthPx,
    distinguishAux,
    contrastPct,
    invertColors,
    showGuides,
    activePaper,
    effectivePxPerCm,
    visibleCats,
    hideFrame,
    hiddenLayers,
    tilesEnabled,
    activeTileIdx,
    isLocked,
    scene.bounds,
    scene.geometryBounds,
    camReadout.pxPerUnit,
  ]);

  // Persist per-exercise state whenever discrete settings/camera settle
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveExerciseState(scene.id, {
        centerX: camReadout.centerX,
        centerY: camReadout.centerY,
        pxPerUnit: camReadout.pxPerUnit,
        rotationDeg: camReadout.rotationDeg,
        flipX,
        principalWidthPx,
        auxiliarWidthPx,
        distinguishAux,
        contrastPct,
        invertColors,
        hideFrame,
        activeScaleDenom,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [
    scene.id,
    camReadout,
    flipX,
    principalWidthPx,
    auxiliarWidthPx,
    distinguishAux,
    contrastPct,
    invertColors,
    hideFrame,
    activeScaleDenom,
  ]);

  // Request Fullscreen & Screen Wake Lock on mount
  useEffect(() => {
    let wakeLock: { release: () => Promise<void> } | null = null;
    let cancelled = false;

    const enterFullscreen = async () => {
      try {
        if (!document.fullscreenElement && rootRef.current?.requestFullscreen) {
          await rootRef.current.requestFullscreen();
        }
      } catch {
        // Non-fatal
      }
    };

    const acquireWakeLock = async () => {
      try {
        const nav = navigator as unknown as {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock) {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // Ignore
      }
    };

    enterFullscreen();
    acquireWakeLock();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquireWakeLock();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      void cancelled;
      document.removeEventListener('visibilitychange', onVisibility);
      wakeLock?.release().catch(() => {});
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Auto-hide controls after inactivity when unlocked
  const bumpInactivity = useCallback(() => {
    if (isLocked) return;
    setControlsHidden(false);
    if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
    inactivityTimerRef.current = window.setTimeout(() => {
      if (!activePanel && !exercisesDrawerOpen && !tourOpen && !regionSelectMode) {
        setControlsHidden(true);
      }
    }, 4500);
  }, [activePanel, exercisesDrawerOpen, isLocked, regionSelectMode, tourOpen]);

  useEffect(() => {
    bumpInactivity();
    return () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
    };
  }, [bumpInactivity]);

  // Tiles list for UI
  const tiles: CalcoTileRegion[] = useMemo(() => {
    if (!tilesEnabled) return [];
    const target = hideFrame ? scene.geometryBounds : scene.bounds;
    const vpW = (window.innerWidth * 0.88) / Math.max(0.0001, camReadout.pxPerUnit);
    const vpH = (window.innerHeight * 0.84) / Math.max(0.0001, camReadout.pxPerUnit);
    return computeCalcoTiles(target, vpW, vpH, 0.15);
  }, [tilesEnabled, hideFrame, scene.geometryBounds, scene.bounds, camReadout.pxPerUnit]);

  const focusTile = (tile: CalcoTileRegion, idx: number) => {
    setActiveTileIdx(idx);
    rendererRef.current?.setCamera({
      centerX: (tile.bounds.minX + tile.bounds.maxX) / 2,
      centerY: (tile.bounds.minY + tile.bounds.maxY) / 2,
    });
  };

  // Fit presets
  const applyFit = (
    targetKind: 'sheet' | 'geometry',
    mode: 'contain' | 'width' | 'height' = 'contain'
  ) => {
    const box = targetKind === 'geometry' ? scene.geometryBounds : scene.bounds;
    rendererRef.current?.fitBox(box, mode, autoRotateFit, 10);
    setActiveScaleDenom(null);
  };

  // Physical architectural scale
  const applyPhysicalScale = (denom: number) => {
    const nextPxPerUnit = computePixelsPerDrawingUnit(
      effectivePxPerCm,
      scene.insunits,
      denom
    );
    rendererRef.current?.setCamera({ pxPerUnit: nextPxPerUnit });
    setActiveScaleDenom(denom);
  };

  // Millimeter precision nudging
  const nudgeByMm = useCallback(
    (dxMm: number, dyMm: number) => {
      const renderer = rendererRef.current;
      if (!renderer) return;
      const dxPx = (dxMm / 10) * effectivePxPerCm;
      const dyPx = (dyMm / 10) * effectivePxPerCm;
      renderer.panByScreenDelta(dxPx, dyPx);
      setCamReadout(renderer.getCamera());
    },
    [effectivePxPerCm]
  );

  // Keyboard shortcuts (Escape unlocks/closes, Arrows nudge by 1mm / Shift+Arrow by 5mm)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key === 'Escape') {
        if (isLocked) {
          setIsLocked(false);
          setControlsHidden(false);
          return;
        }
        if (regionSelectMode) {
          setRegionSelectMode(false);
          rendererRef.current?.updateStyle({ selectionRect: null });
          return;
        }
        if (activePanel) {
          setActivePanel(null);
          return;
        }
        if (exercisesDrawerOpen) {
          setExercisesDrawerOpen(false);
          return;
        }
        onExit();
        return;
      }

      if (isLocked) return;
      const step = e.shiftKey ? 5 : nudgeStepMm;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        nudgeByMm(-step, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        nudgeByMm(step, 0);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        nudgeByMm(0, -step);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        nudgeByMm(0, step);
      } else if (e.key.toLowerCase() === 'r') {
        const nextRot = ((rendererRef.current?.getCamera().rotationDeg ?? 0) + 90) % 360;
        rendererRef.current?.setCamera({ rotationDeg: nextRot });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel, exercisesDrawerOpen, isLocked, nudgeByMm, nudgeStepMm, onExit, regionSelectMode]);

  // Hold-anywhere-to-unlock when locked (1.1s hold prevents accidental paper touches)
  const holdRafRef = useRef<number | null>(null);
  const startHoldUnlock = (clientX: number, clientY: number) => {
    const started = performance.now();
    setUnlockHold({ active: true, x: clientX, y: clientY, pct: 0 });
    const tick = () => {
      const pct = Math.min(100, ((performance.now() - started) / 1100) * 100);
      setUnlockHold({ active: true, x: clientX, y: clientY, pct });
      if (pct >= 100) {
        setIsLocked(false);
        setControlsHidden(false);
        setUnlockHold({ active: false, x: 0, y: 0, pct: 0 });
        return;
      }
      holdRafRef.current = requestAnimationFrame(tick);
    };
    holdRafRef.current = requestAnimationFrame(tick);
  };
  const cancelHoldUnlock = () => {
    if (holdRafRef.current) cancelAnimationFrame(holdRafRef.current);
    setUnlockHold({ active: false, x: 0, y: 0, pct: 0 });
  };

  // Pointer & Multi-touch Pan / Pinch-Zoom / Region-Select
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isLocked) {
      e.currentTarget.setPointerCapture(e.pointerId);
      startHoldUnlock(e.clientX, e.clientY);
      return;
    }

    bumpInactivity();
    e.currentTarget.setPointerCapture(e.pointerId);

    if (regionSelectMode) {
      regionDragRef.current = { active: true, x1: e.clientX, y1: e.clientY };
      rendererRef.current?.updateStyle({
        selectionRect: { x1: e.clientX, y1: e.clientY, x2: e.clientX, y2: e.clientY },
      });
      return;
    }

    const ps = pointerStateRef.current;
    ps.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    ps.lastX = e.clientX;
    ps.lastY = e.clientY;
    if (ps.pointers.size === 2) {
      const pts = Array.from(ps.pointers.values());
      ps.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isLocked) {
      // Cancel unlock if user drags/slides paper across screen
      if (unlockHold.active && Math.hypot(e.clientX - unlockHold.x, e.clientY - unlockHold.y) > 18) {
        cancelHoldUnlock();
      }
      return;
    }

    if (regionSelectMode && regionDragRef.current.active) {
      rendererRef.current?.updateStyle({
        selectionRect: {
          x1: regionDragRef.current.x1,
          y1: regionDragRef.current.y1,
          x2: e.clientX,
          y2: e.clientY,
        },
      });
      return;
    }

    const ps = pointerStateRef.current;
    if (!ps.pointers.has(e.pointerId)) return;
    ps.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (ps.pointers.size === 2) {
      const pts = Array.from(ps.pointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (ps.pinchDist && ps.pinchDist > 8) {
        const factor = dist / ps.pinchDist;
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        rendererRef.current?.zoomAtScreenPoint(factor, midX, midY);
        setActiveScaleDenom(null);
      }
      ps.pinchDist = dist;
    } else if (ps.pointers.size === 1) {
      const dx = e.clientX - ps.lastX;
      const dy = e.clientY - ps.lastY;
      ps.lastX = e.clientX;
      ps.lastY = e.clientY;
      rendererRef.current?.panByScreenDelta(dx, dy);
    }

    if (rendererRef.current) {
      setPerfMetrics(rendererRef.current.getPerfMetrics());
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isLocked) {
      cancelHoldUnlock();
      return;
    }

    if (regionSelectMode && regionDragRef.current.active) {
      regionDragRef.current.active = false;
      const renderer = rendererRef.current;
      if (renderer) {
        renderer.updateStyle({ selectionRect: null });
        if (
          Math.abs(e.clientX - regionDragRef.current.x1) > 16 &&
          Math.abs(e.clientY - regionDragRef.current.y1) > 16
        ) {
          const p1 = renderer.screenToWorld(regionDragRef.current.x1, regionDragRef.current.y1);
          const p2 = renderer.screenToWorld(e.clientX, e.clientY);
          const box: WorldBox2D = {
            minX: Math.min(p1.x, p2.x),
            minY: Math.min(p1.y, p2.y),
            maxX: Math.max(p1.x, p2.x),
            maxY: Math.max(p1.y, p2.y),
          };
          renderer.fitBox(box, 'contain', false, 8);
          setActiveScaleDenom(null);
        }
      }
      setRegionSelectMode(false);
      return;
    }

    const ps = pointerStateRef.current;
    ps.pointers.delete(e.pointerId);
    ps.pinchDist = null;
    if (rendererRef.current) {
      setCamReadout(rendererRef.current.getCamera());
      setPerfMetrics(rendererRef.current.getPerfMetrics());
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (isLocked) return;
    bumpInactivity();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    rendererRef.current?.zoomAtScreenPoint(factor, e.clientX, e.clientY);
    setActiveScaleDenom(null);
    if (rendererRef.current) {
      setPerfMetrics(rendererRef.current.getPerfMetrics());
    }
  };

  const applyStage = (preset: CalcoStagePreset) => {
    setStagePreset(preset);
    if (preset === 'step1') {
      setVisibleCats({
        principal: true,
        auxiliar: false,
        visibilidad: true,
        cotas: false,
        textos: false,
        marco: !hideFrame,
      });
    } else if (preset === 'step2') {
      setVisibleCats({
        principal: true,
        auxiliar: true,
        visibilidad: true,
        cotas: false,
        textos: false,
        marco: !hideFrame,
      });
    } else {
      setVisibleCats({
        principal: true,
        auxiliar: true,
        visibilidad: true,
        cotas: true,
        textos: true,
        marco: !hideFrame,
      });
    }
  };

  const resetAllSettings = () => {
    setPrincipalWidthPx(1.6);
    setAuxiliarWidthPx(0.95);
    setDistinguishAux(true);
    setContrastPct(100);
    setInvertColors(false);
    setFlipX(false);
    setHideFrame(false);
    setShowGuides(false);
    setPaperPresetId('none');
    setHiddenLayers(new Set());
    applyStage('all');
    rendererRef.current?.setCamera({ flipX: false });
    applyFit('sheet', 'contain');
  };

  // Current physical size of drawing on screen (cm)
  const { toMm } = getUnitMeta(scene.insunits);
  const activeBox = hideFrame ? scene.geometryBounds : scene.bounds;
  const physicalWcm =
    (((activeBox.maxX - activeBox.minX) * camReadout.pxPerUnit) / effectivePxPerCm).toFixed(1);
  const physicalHcm =
    (((activeBox.maxY - activeBox.minY) * camReadout.pxPerUnit) / effectivePxPerCm).toFixed(1);
  const realRatioDenom = Math.max(
    0.1,
    ((toMm / 10) * effectivePxPerCm) / Math.max(0.0001, camReadout.pxPerUnit)
  );

  const currentExIdx = exercises.findIndex((ex) => scene.title.includes(ex.code));

  return (
    <div
      ref={rootRef}
      onPointerMove={bumpInactivity}
      className={`fixed inset-0 z-50 overflow-hidden select-none ${
        invertColors ? 'bg-black text-white' : 'bg-white text-[#0B0F19]'
      }`}
    >
      {/* Pure High-Contrast Light Table Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        className={`h-full w-full touch-none ${
          isLocked
            ? 'cursor-default'
            : regionSelectMode
            ? 'cursor-crosshair'
            : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Minimal ephemeral unlock progress ring ONLY while user holds finger/mouse in Lock Mode */}
      {isLocked && unlockHold.active && (
        <div
          style={{ left: unlockHold.x - 28, top: unlockHold.y - 28 }}
          className="pointer-events-none fixed z-50 flex h-14 w-14 items-center justify-center rounded-full bg-black/75 text-white shadow-lg"
        >
          <svg className="h-11 w-11 -rotate-90" viewBox="0 0 36 36">
            <circle
              cx="18"
              cy="18"
              r="15"
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="3"
            />
            <circle
              cx="18"
              cy="18"
              r="15"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="3"
              strokeDasharray={94.2}
              strokeDashoffset={94.2 * (1 - unlockHold.pct / 100)}
              strokeLinecap="round"
            />
          </svg>
        </div>
      )}

      {/* ALL UI HIDDEN COMPLETELY WHEN LOCKED */}
      {!isLocked && (
        <>
          {/* Top Compact Header & Quick Fit Bar */}
          <div
            className={`pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 p-2.5 transition-opacity duration-200 sm:p-3 ${
              controlsHidden ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-black/10 bg-white/95 p-1 text-[#0B0F19] shadow-lg backdrop-blur-md">
              <button
                type="button"
                onClick={onExit}
                title="Salir del Modo Calco (Esc)"
                className="flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold hover:bg-black/5"
              >
                <X className="h-4 w-4" />
                <span className="hidden sm:inline">Salir</span>
              </button>

              {exercises.length > 0 && (
                <>
                  <div className="h-4 w-px bg-black/10" />
                  <button
                    type="button"
                    disabled={currentExIdx <= 0}
                    onClick={() => currentExIdx > 0 && onSelectExerciseInCalco(exercises[currentExIdx - 1])}
                    title="Lámina anterior"
                    className="flex h-9 w-8 items-center justify-center rounded-xl hover:bg-black/5 disabled:opacity-30"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    data-calco-tour="exercises"
                    onClick={() => setExercisesDrawerOpen(true)}
                    className="flex h-9 max-w-[180px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold hover:bg-black/5 sm:max-w-[260px]"
                  >
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                    <span className="truncate">{scene.title}</span>
                  </button>
                  <button
                    type="button"
                    disabled={currentExIdx < 0 || currentExIdx >= exercises.length - 1}
                    onClick={() =>
                      currentExIdx >= 0 &&
                      currentExIdx < exercises.length - 1 &&
                      onSelectExerciseInCalco(exercises[currentExIdx + 1])
                    }
                    title="Lámina siguiente"
                    className="flex h-9 w-8 items-center justify-center rounded-xl hover:bg-black/5 disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>

            {/* Quick Fit Modes */}
            <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-2xl border border-black/10 bg-white/95 p-1 text-[#0B0F19] shadow-lg backdrop-blur-md">
              <button
                type="button"
                onClick={() => applyFit('sheet', 'contain')}
                title="Ajustar lámina completa"
                className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold hover:bg-black/5"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Lámina</span>
              </button>
              <button
                type="button"
                onClick={() => applyFit('geometry', 'contain')}
                title="Ajustar solo el ejercicio (sin márgenes ni encabezado)"
                className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold hover:bg-black/5"
              >
                <span>Solo figura</span>
              </button>
              <button
                type="button"
                onClick={() => applyFit(hideFrame ? 'geometry' : 'sheet', 'width')}
                className="hidden h-8 items-center rounded-xl px-2 text-[11px] font-semibold hover:bg-black/5 sm:flex"
              >
                Ancho
              </button>
              <button
                type="button"
                onClick={() => applyFit(hideFrame ? 'geometry' : 'sheet', 'height')}
                className="hidden h-8 items-center rounded-xl px-2 text-[11px] font-semibold hover:bg-black/5 sm:flex"
              >
                Alto
              </button>
              <button
                type="button"
                onClick={() => {
                  setRegionSelectMode((v) => !v);
                  setActivePanel(null);
                }}
                title="Seleccionar región con el cursor"
                className={`flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold ${
                  regionSelectMode ? 'bg-blue-600 text-white' : 'hover:bg-black/5'
                }`}
              >
                <Crop className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Región</span>
              </button>
              <button
                type="button"
                onClick={() => setHideFrame((v) => !v)}
                title="Ocultar marcos y encabezados"
                className={`flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold ${
                  hideFrame ? 'bg-slate-900 text-white' : 'hover:bg-black/5'
                }`}
              >
                <EyeOff className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Sin marco</span>
              </button>
              <button
                type="button"
                onClick={() => setTourOpen(true)}
                title="Ver guía de Modo Calco"
                className="flex h-8 w-8 items-center justify-center rounded-xl hover:bg-black/5"
              >
                <HelpCircle className="h-4 w-4" />
              </button>
            </div>
          </div>

          {regionSelectMode && (
            <div className="pointer-events-none fixed top-16 left-1/2 z-20 -translate-x-1/2 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg">
              Arrastra un rectángulo sobre la zona que quieres calcar
            </div>
          )}

          {/* Bottom Dock & Active Panel */}
          <div
            className={`pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center p-2.5 pb-[max(12px,env(safe-area-inset-bottom))] transition-opacity duration-200 sm:p-3 ${
              controlsHidden ? 'opacity-0' : 'opacity-100'
            }`}
          >
            {/* Panel: Trazo y Luz */}
            {activePanel === 'style' && (
              <div className="pointer-events-auto mb-2 w-full max-w-md rounded-2xl border border-black/10 bg-white/96 p-4 text-[#0B0F19] shadow-2xl backdrop-blur-md">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-black/55">
                    Trazo y Mesa de Luz
                  </span>
                  {perfMetrics && (
                    <span className="rounded-md bg-black/5 px-2 py-0.5 font-mono text-[10px] text-black/65">
                      {perfMetrics.drawableCount} ent · {perfMetrics.lastFrameMs}ms · {perfMetrics.fps}fps
                    </span>
                  )}
                </div>

                <div className="mt-3 space-y-3">
                  <div>
                    <div className="flex justify-between text-xs font-semibold">
                      <span>Grosor líneas principales</span>
                      <span className="font-mono">{principalWidthPx.toFixed(1)} px</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={5}
                      step={0.1}
                      value={principalWidthPx}
                      onChange={(e) => setPrincipalWidthPx(Number(e.target.value))}
                      className="mt-1 w-full accent-blue-600"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-semibold">
                      <input
                        type="checkbox"
                        checked={distinguishAux}
                        onChange={(e) => setDistinguishAux(e.target.checked)}
                        className="h-4 w-4 accent-blue-600"
                      />
                      Distinguir líneas auxiliares (más finas)
                    </label>
                    {distinguishAux && (
                      <span className="font-mono text-[11px] text-black/60">
                        {auxiliarWidthPx.toFixed(1)} px
                      </span>
                    )}
                  </div>
                  {distinguishAux && (
                    <input
                      type="range"
                      min={0.3}
                      max={3}
                      step={0.05}
                      value={auxiliarWidthPx}
                      onChange={(e) => setAuxiliarWidthPx(Number(e.target.value))}
                      className="w-full accent-slate-600"
                    />
                  )}

                  <div>
                    <div className="flex justify-between text-xs font-semibold">
                      <span>Intensidad / Contraste</span>
                      <span className="font-mono">{contrastPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={100}
                      step={5}
                      value={contrastPct}
                      onChange={(e) => setContrastPct(Number(e.target.value))}
                      className="mt-1 w-full accent-blue-600"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setInvertColors((v) => !v)}
                      className={`flex h-10 items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                        invertColors
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-black/15 hover:bg-black/5'
                      }`}
                    >
                      <Contrast className="h-3.5 w-3.5" />
                      {invertColors ? 'Fondo negro' : 'Invertir colores'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !flipX;
                        setFlipX(next);
                        rendererRef.current?.setCamera({ flipX: next });
                      }}
                      className={`flex h-10 items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                        flipX
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-black/15 hover:bg-black/5'
                      }`}
                    >
                      <FlipHorizontal2 className="h-3.5 w-3.5" />
                      Espejo horizontal
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Panel: Escala física y Calibración */}
            {activePanel === 'scale' && (
              <div className="pointer-events-auto mb-2 max-h-[65vh] w-full max-w-md overflow-y-auto rounded-2xl border border-black/10 bg-white/96 p-4 text-[#0B0F19] shadow-2xl backdrop-blur-md">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-black/55">
                    Escala física y Calibración
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-blue-700">
                    {physicalWcm} × {physicalHcm} cm (~1:{realRatioDenom.toFixed(1)})
                  </span>
                </div>

                {calibrationStale && (
                  <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-50 p-2.5 text-[11px] text-amber-950">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      Cambió el zoom o pantalla desde tu última calibración. Verifica la regla abajo.
                    </span>
                  </div>
                )}

                <div className="mt-3">
                  <p className="text-[11px] font-semibold text-black/65">Escalas arquitectónicas</p>
                  <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                    {SCALE_PRESETS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => applyPhysicalScale(d)}
                        className={`h-9 rounded-xl border text-xs font-bold ${
                          activeScaleDenom === d
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-black/15 hover:bg-black/5'
                        }`}
                      >
                        1:{d}
                      </button>
                    ))}
                  </div>

                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-xs font-semibold">1 :</span>
                    <input
                      type="number"
                      min={0.1}
                      step={1}
                      value={customScale}
                      onChange={(e) => setCustomScale(e.target.value)}
                      className="h-9 w-24 rounded-xl border border-black/15 px-2.5 text-xs font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const val = Number(customScale);
                        if (Number.isFinite(val) && val > 0) applyPhysicalScale(val);
                      }}
                      className="h-9 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white"
                    >
                      Aplicar
                    </button>
                  </div>
                </div>

                {/* Paper Reference Overlay */}
                <div className="mt-3.5 border-t border-black/10 pt-3">
                  <p className="text-[11px] font-semibold text-black/65">Márgenes de hoja guía</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {PAPER_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPaperPresetId(p.id)}
                        className={`h-8 rounded-xl border px-2.5 text-[11px] font-bold ${
                          paperPresetId === p.id
                            ? 'border-amber-600 bg-amber-500 text-white'
                            : 'border-black/15 hover:bg-black/5'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Interactive Physical Screen Ruler */}
                <div className="mt-3.5 border-t border-black/10 pt-3">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>Calibrar regla física (10 cm)</span>
                    <span className="font-mono text-[11px] text-black/60">
                      {tempPxPerCm.toFixed(1)} px/cm
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-black/55">
                    Apoya suavemente una regla real sobre la pantalla y ajusta hasta que mida 10 cm exactos:
                  </p>

                  <div className="mt-2 overflow-x-auto py-1">
                    <div
                      style={{ width: `${tempPxPerCm * 10}px` }}
                      className="relative h-8 border-b-2 border-l-2 border-r-2 border-black bg-amber-50/70"
                    >
                      {Array.from({ length: 11 }).map((_, cm) => (
                        <div
                          key={cm}
                          style={{ left: `${cm * tempPxPerCm}px` }}
                          className="absolute bottom-0 flex flex-col items-center"
                        >
                          <div className="h-3 w-0.5 bg-black" />
                          <span className="text-[9px] font-bold">{cm}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTempPxPerCm((v) => Math.max(20, v - 0.5))}
                      className="h-8 rounded-lg border border-black/15 px-2 text-xs font-bold"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={20}
                      max={90}
                      step={0.25}
                      value={tempPxPerCm}
                      onChange={(e) => setTempPxPerCm(Number(e.target.value))}
                      className="flex-1 accent-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setTempPxPerCm((v) => Math.min(90, v + 0.5))}
                      className="h-8 rounded-lg border border-black/15 px-2 text-xs font-bold"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalibration(saveCalibration(tempPxPerCm))}
                      className="h-8 rounded-lg bg-blue-600 px-3 text-xs font-bold text-white"
                    >
                      Guardar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Panel: Precisión (Rotación, Nudge mm, Guías, Auto-rotar) */}
            {activePanel === 'precision' && (
              <div className="pointer-events-auto mb-2 w-full max-w-md rounded-2xl border border-black/10 bg-white/96 p-4 text-[#0B0F19] shadow-2xl backdrop-blur-md">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-black/55">
                    Precisión y Posición
                  </span>
                  <button
                    type="button"
                    onClick={resetAllSettings}
                    className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Restablecer todo
                  </button>
                </div>

                {/* Rotation */}
                <div className="mt-3">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>Rotación</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step={0.5}
                        value={customAngleInput}
                        onChange={(e) => setCustomAngleInput(e.target.value)}
                        onBlur={() => {
                          const v = Number(customAngleInput);
                          if (Number.isFinite(v)) rendererRef.current?.setCamera({ rotationDeg: v });
                        }}
                        className="h-7 w-16 rounded-lg border border-black/15 px-2 text-right font-mono text-xs"
                      />
                      <span>°</span>
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {[0, 90, 180, 270].map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() => rendererRef.current?.setCamera({ rotationDeg: deg })}
                        className={`h-8 rounded-xl border px-2.5 text-xs font-bold ${
                          Math.round(camReadout.rotationDeg) === deg
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-black/15 hover:bg-black/5'
                        }`}
                      >
                        {deg}°
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        rendererRef.current?.setCamera({
                          rotationDeg: camReadout.rotationDeg - 0.5,
                        })
                      }
                      className="h-8 rounded-xl border border-black/15 px-2.5 text-xs font-bold hover:bg-black/5"
                    >
                      −0.5°
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        rendererRef.current?.setCamera({
                          rotationDeg: camReadout.rotationDeg + 0.5,
                        })
                      }
                      className="h-8 rounded-xl border border-black/15 px-2.5 text-xs font-bold hover:bg-black/5"
                    >
                      +0.5°
                    </button>
                  </div>
                </div>

                {/* Millimeter Nudging */}
                <div className="mt-3.5 border-t border-black/10 pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Mover en milímetros (o flechas)</span>
                    <div className="flex rounded-lg border border-black/15 p-0.5 text-[11px] font-bold">
                      {([1, 5] as const).map((step) => (
                        <button
                          key={step}
                          type="button"
                          onClick={() => setNudgeStepMm(step)}
                          className={`rounded-md px-2 py-0.5 ${
                            nudgeStepMm === step ? 'bg-slate-900 text-white' : ''
                          }`}
                        >
                          {step} mm
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => nudgeByMm(-nudgeStepMm, 0)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-black/15 hover:bg-black/5"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeByMm(0, -nudgeStepMm)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-black/15 hover:bg-black/5"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeByMm(0, nudgeStepMm)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-black/15 hover:bg-black/5"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeByMm(nudgeStepMm, 0)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-black/15 hover:bg-black/5"
                    >
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Alignment Guides & Auto-Rotate */}
                <div className="mt-3.5 grid grid-cols-2 gap-2 border-t border-black/10 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowGuides((v) => !v)}
                    className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                      showGuides
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-black/15 hover:bg-black/5'
                    }`}
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    Guías de centro
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoRotateFit((v) => !v)}
                    className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                      autoRotateFit
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-black/15 hover:bg-black/5'
                    }`}
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Auto-rotar al ajustar
                  </button>
                </div>
              </div>
            )}

            {/* Panel: Etapas y Capas */}
            {activePanel === 'stages' && (
              <div className="pointer-events-auto mb-2 max-h-[60vh] w-full max-w-md overflow-y-auto rounded-2xl border border-black/10 bg-white/96 p-4 text-[#0B0F19] shadow-2xl backdrop-blur-md">
                <p className="text-xs font-bold uppercase tracking-wider text-black/55">
                  Calco por etapas y Capas
                </p>

                <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['all', 'Todo el dibujo'],
                      ['step1', '1. Estructura'],
                      ['step2', '2. + Auxiliares'],
                      ['step3', '3. + Cotas y Textos'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => applyStage(id)}
                      className={`h-9 rounded-xl border px-2.5 text-left text-xs font-bold ${
                        stagePreset === id
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-black/15 hover:bg-black/5'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="mt-3 space-y-1.5">
                  {(
                    [
                      ['principal', 'Líneas principales'],
                      ['auxiliar', 'Líneas auxiliares / proyección'],
                      ['visibilidad', 'Visibilidad / ocultas'],
                      ['cotas', 'Cotas'],
                      ['textos', 'Textos'],
                      ['marco', 'Marco y encabezado'],
                    ] as const
                  ).map(([cat, label]) => (
                    <label
                      key={cat}
                      className="flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-semibold hover:bg-black/5"
                    >
                      <span>{label}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-black/45">
                          {scene.categoryCounts[cat]}
                        </span>
                        <input
                          type="checkbox"
                          checked={cat === 'marco' ? !hideFrame && visibleCats.marco : visibleCats[cat]}
                          onChange={(e) => {
                            if (cat === 'marco') setHideFrame(!e.target.checked);
                            setVisibleCats((prev) => ({ ...prev, [cat]: e.target.checked }));
                          }}
                          className="h-4 w-4 accent-blue-600"
                        />
                      </div>
                    </label>
                  ))}
                </div>

                {scene.layers.length > 0 && (
                  <div className="mt-3 border-t border-black/10 pt-2.5">
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-black/45">
                      Capas del DWG ({scene.layers.length})
                    </p>
                    <div className="max-h-36 space-y-1 overflow-y-auto">
                      {scene.layers.map((layer) => {
                        const visible = !hiddenLayers.has(layer.name);
                        return (
                          <label
                            key={layer.name}
                            className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1 text-xs hover:bg-black/5"
                          >
                            <span className="truncate font-medium">{layer.name}</span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] text-black/45">
                                {layer.count}
                              </span>
                              <input
                                type="checkbox"
                                checked={visible}
                                onChange={() => {
                                  setHiddenLayers((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(layer.name)) next.delete(layer.name);
                                    else next.add(layer.name);
                                    return next;
                                  });
                                }}
                                className="h-3.5 w-3.5 accent-blue-600"
                              />
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Panel: Regiones (Dibujos grandes) */}
            {activePanel === 'tiles' && (
              <div className="pointer-events-auto mb-2 w-full max-w-md rounded-2xl border border-black/10 bg-white/96 p-4 text-[#0B0F19] shadow-2xl backdrop-blur-md">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-black/55">
                    Calco por regiones (solapadas 15%)
                  </span>
                  <button
                    type="button"
                    onClick={() => setTilesEnabled((v) => !v)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                      tilesEnabled ? 'bg-blue-600 text-white' : 'bg-black/8'
                    }`}
                  >
                    {tilesEnabled ? 'Activo' : 'Activar'}
                  </button>
                </div>
                {tilesEnabled && (
                  <div className="mt-3 grid grid-cols-3 gap-1.5">
                    {tiles.map((t, i) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => focusTile(t, i)}
                        className={`h-9 rounded-xl border text-xs font-bold ${
                          activeTileIdx === i
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-black/15 hover:bg-black/5'
                        }`}
                      >
                        Zona {t.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Main Bottom Light-Table Dock */}
            <div className="pointer-events-auto flex max-w-[96vw] flex-wrap items-center justify-center gap-1 rounded-2xl border border-black/10 bg-white/95 p-1.5 text-[#0B0F19] shadow-xl backdrop-blur-md">
              <button
                type="button"
                onClick={() => setActivePanel((p) => (p === 'style' ? null : 'style'))}
                className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                  activePanel === 'style' ? 'bg-slate-900 text-white' : 'hover:bg-black/5'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>Trazo</span>
              </button>

              <button
                type="button"
                data-calco-tour="scale"
                onClick={() => setActivePanel((p) => (p === 'scale' ? null : 'scale'))}
                className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                  activePanel === 'scale' ? 'bg-slate-900 text-white' : 'hover:bg-black/5'
                }`}
              >
                <Ruler className="h-4 w-4" />
                <span>{activeScaleDenom ? `1:${activeScaleDenom}` : 'Escala'}</span>
              </button>

              <button
                type="button"
                onClick={() => setActivePanel((p) => (p === 'precision' ? null : 'precision'))}
                className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                  activePanel === 'precision' ? 'bg-slate-900 text-white' : 'hover:bg-black/5'
                }`}
              >
                <Crosshair className="h-4 w-4" />
                <span className="hidden sm:inline">Posición</span>
              </button>

              <button
                type="button"
                onClick={() => setActivePanel((p) => (p === 'stages' ? null : 'stages'))}
                className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                  activePanel === 'stages' ? 'bg-slate-900 text-white' : 'hover:bg-black/5'
                }`}
              >
                <Layers className="h-4 w-4" />
                <span className="hidden sm:inline">Etapas</span>
              </button>

              <button
                type="button"
                onClick={() => setActivePanel((p) => (p === 'tiles' ? null : 'tiles'))}
                className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                  activePanel === 'tiles' || tilesEnabled
                    ? 'bg-slate-900 text-white'
                    : 'hover:bg-black/5'
                }`}
              >
                <Grid2x2 className="h-4 w-4" />
                <span className="hidden sm:inline">Regiones</span>
              </button>

              <button
                type="button"
                data-calco-tour="lock"
                onClick={() => {
                  setActivePanel(null);
                  setExercisesDrawerOpen(false);
                  setIsLocked(true);
                }}
                className="flex h-10 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
              >
                <Lock className="h-4 w-4" />
                <span>Bloquear</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Visual Thumbnail Exercise Selector */}
      <CalcoExerciseDrawer
        open={exercisesDrawerOpen && !isLocked}
        exercises={exercises}
        activeTitle={scene.title}
        onSelect={onSelectExerciseInCalco}
        onClose={() => setExercisesDrawerOpen(false)}
      />

      {/* Personalized Calco Onboarding */}
      <CalcoTour open={tourOpen && !isLocked} onClose={() => setTourOpen(false)} />
    </div>
  );
}
