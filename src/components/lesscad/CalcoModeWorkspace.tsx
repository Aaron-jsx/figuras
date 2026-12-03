import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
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
  Minimize2,
  RotateCcw,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  buildExerciseHierarchy,
  type CalcoExerciseGroup,
  getCalcoSheetScene,
  prefetchAdjacentExercises,
} from '../../lesscad/calcoHierarchy';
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
import { lessCadEngine } from '../../lesscad/engine';
import { getUnitMeta } from '../../lesscad/measurements';
import type { ExerciseSheet, WorldBox2D } from '../../lesscad/types';
import { CalcoContinuousViewer } from './CalcoContinuousViewer';
import { CalcoExerciseDrawer } from './CalcoExerciseDrawer';
import { CalcoTour, isCalcoTourDone } from './CalcoTour';

export type CalcoViewMode = 'continuo' | 'individual' | 'figure';
export type CalcoLightProfile = 'normal' | 'max_light' | 'reinforced' | 'precision' | 'custom';
export type CalcoInkProfile =
  | 'intense_black'
  | 'original_dwg'
  | 'reinforced'
  | 'ultraprecision'
  | 'principal_focus'
  | 'aux_attenuated'
  | 'construction_colors';

interface CalcoModeWorkspaceProps {
  scene: CalcoSceneData;
  exercises: ExerciseSheet[];
  onSelectExerciseInCalco?: (ex: ExerciseSheet) => void;
  onExit: () => void;
}

const SCALE_PRESETS = [1, 2, 5, 10, 20, 25, 50, 100];

const PAPER_PRESETS: Array<{ id: string; label: string; widthCm: number; heightCm: number }> = [
  { id: 'none', label: 'Sin papel', widthCm: 0, heightCm: 0 },
  { id: 'a5-h', label: 'A5 (21×14.8)', widthCm: 21.0, heightCm: 14.85 },
  { id: 'a4-h', label: 'A4 Horiz.', widthCm: 29.7, heightCm: 21.0 },
  { id: 'a4-v', label: 'A4 Vert.', widthCm: 21.0, heightCm: 29.7 },
  { id: 'carta-h', label: 'Carta H.', widthCm: 27.94, heightCm: 21.59 },
  { id: 'a3-h', label: 'A3 Horiz.', widthCm: 42.0, heightCm: 29.7 },
  { id: 'custom', label: 'Personalizado', widthCm: 25, heightCm: 18 },
];

interface SavedExerciseCalcoState {
  viewMode: CalcoViewMode;
  sheetIdx: number;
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

const EX_STATE_PREFIX = 'lesscad:calco-group:v3:';

function loadGroupState(groupId: string): SavedExerciseCalcoState | null {
  try {
    const raw = localStorage.getItem(`${EX_STATE_PREFIX}${groupId}`);
    return raw ? (JSON.parse(raw) as SavedExerciseCalcoState) : null;
  } catch {
    return null;
  }
}

function saveGroupState(groupId: string, state: SavedExerciseCalcoState): void {
  try {
    localStorage.setItem(`${EX_STATE_PREFIX}${groupId}`, JSON.stringify(state));
  } catch {
    // Ignore quota errors
  }
}

export function CalcoModeWorkspace({
  scene: initialScene,
  exercises,
  onSelectExerciseInCalco,
  onExit,
}: CalcoModeWorkspaceProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<CalcoLightTableRenderer | null>(null);
  const continuousScrollRef = useRef<HTMLDivElement | null>(null);

  const db = lessCadEngine.getDatabase();

  // Real Hierarchy: Proyecto -> Ejercicio -> Láminas
  const groups: CalcoExerciseGroup[] = useMemo(
    () => buildExerciseHierarchy(exercises),
    [exercises]
  );

  // Locate initial group & sheet matching initialScene (strict ID match first, never substring match)
  const initialLocation = useMemo(() => {
    for (let g = 0; g < groups.length; g++) {
      const sIdx = groups[g].sheets.findIndex((s) => s.id === initialScene.id);
      if (sIdx >= 0) return { g, s: sIdx };
    }
    for (let g = 0; g < groups.length; g++) {
      const sIdx = groups[g].sheets.findIndex(
        (s) => `${s.code} · ${s.title}` === initialScene.title
      );
      if (sIdx >= 0) return { g, s: sIdx };
    }
    return { g: 0, s: 0 };
  }, [groups, initialScene.id, initialScene.title]);

  const [activeGroupIdx, setActiveGroupIdx] = useState(initialLocation.g);
  const [activeSheetIdx, setActiveSheetIdx] = useState(initialLocation.s);
  const [viewMode, setViewMode] = useState<CalcoViewMode>('individual');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const currentGroup = groups[activeGroupIdx] ?? null;
  const currentSheet = currentGroup?.sheets[activeSheetIdx] ?? null;

  const isRasterScene = Boolean(initialScene.rasterImageUrl);

  // Active scene for Individual / Figure mode (cached per sheet, zero DWG re-parse)
  const activeScene: CalcoSceneData = useMemo(() => {
    if (isRasterScene || !db) {
      return initialScene;
    }
    if (currentSheet) {
      return getCalcoSheetScene(db, currentSheet);
    }
    return initialScene;
  }, [db, currentSheet, initialScene, isRasterScene]);

  // Smart prefetch of previous & next exercises (DWG only)
  useEffect(() => {
    if (isRasterScene || !db) return;
    return prefetchAdjacentExercises(db, groups, activeGroupIdx);
  }, [db, groups, activeGroupIdx, isRasterScene]);

  // Visual tracing settings & intelligent lighting profiles
  const [lightProfile, setLightProfile] = useState<CalcoLightProfile>('normal');
  const [brightnessHint, setBrightnessHint] = useState<string | null>(null);
  const [principalWidthPx, setPrincipalWidthPx] = useState(1.6);
  const [auxiliarWidthPx, setAuxiliarWidthPx] = useState(0.95);
  const [distinguishAux, setDistinguishAux] = useState(true);
  const [contrastPct, setContrastPct] = useState(100);
  const [invertColors, setInvertColors] = useState(false);
  const [useOriginalColors, setUseOriginalColors] = useState(false);
  const [flipX, setFlipX] = useState(false);
  const [hideFrame, setHideFrame] = useState(false);
  const [autoRotateFit, setAutoRotateFit] = useState(false);

  const applyLightingProfile = useCallback(async (profile: CalcoLightProfile) => {
    setLightProfile(profile);
    if (profile === 'normal') {
      setInvertColors(false);
      setPrincipalWidthPx(1.6);
      setAuxiliarWidthPx(0.95);
      setContrastPct(100);
      setBrightnessHint(null);
    } else if (profile === 'max_light') {
      setInvertColors(false);
      setUseOriginalColors(false);
      setPrincipalWidthPx(2.3);
      setAuxiliarWidthPx(1.35);
      setContrastPct(100);
      setBrightnessHint(
        'Tiquita, súbele todo el brillito al portátil para que puedas ver mejor las líneas a través de la hoja.'
      );
      window.setTimeout(() => setBrightnessHint(null), 6500);
      try {
        if (!document.fullscreenElement && rootRef.current?.requestFullscreen) {
          await rootRef.current.requestFullscreen();
        }
      } catch {
        // Non-fatal
      }
    } else if (profile === 'reinforced') {
      setInvertColors(false);
      setPrincipalWidthPx(2.8);
      setAuxiliarWidthPx(1.6);
      setContrastPct(100);
      setBrightnessHint(null);
    } else if (profile === 'precision') {
      setInvertColors(false);
      setPrincipalWidthPx(0.95);
      setAuxiliarWidthPx(0.6);
      setContrastPct(95);
      setBrightnessHint(null);
    }
  }, []);

  // Camera readout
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

  // Precision overlays, Grid, Rulers & Focus Mode
  const [showGuides, setShowGuides] = useState(false);
  const [showRulers, setShowRulers] = useState(false);
  const [gridSpacingMm, setGridSpacingMm] = useState<number>(0);
  const [paperPresetId, setPaperPresetId] = useState('none');
  const [customPaperW, setCustomPaperW] = useState('25');
  const [customPaperH, setCustomPaperH] = useState('18');
  const [inkProfile, setInkProfile] = useState<CalcoInkProfile>('intense_black');
  const [auxOpacityMult, setAuxOpacityMult] = useState(0.55);
  const [focusBox, setFocusBox] = useState<WorldBox2D | null>(null);
  const [regionActionKind, setRegionActionKind] = useState<'zoom' | 'focus'>('zoom');
  const [lockCareHint, setLockCareHint] = useState(false);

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

  // Tile splitting
  const [tilesEnabled, setTilesEnabled] = useState(false);
  const [activeTileIdx, setActiveTileIdx] = useState(0);

  // Region box selection
  const [regionSelectMode, setRegionSelectMode] = useState(false);
  const regionDragRef = useRef<{ active: boolean; x1: number; y1: number }>({
    active: false,
    x1: 0,
    y1: 0,
  });

  // Panels, Drawer, Lock, Transition Banner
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
  const [transitionBanner, setTransitionBanner] = useState<{
    title: string;
    subtitle: string;
  } | null>(null);

  const inactivityTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const pointerStateRef = useRef<{
    pointers: Map<number, { x: number; y: number }>;
    lastX: number;
    lastY: number;
    pinchDist: number | null;
  }>({ pointers: new Map(), lastX: 0, lastY: 0, pinchDist: null });

  const effectivePxPerCm = calibration?.pxPerCm ?? tempPxPerCm;
  const activePaper = useMemo(() => {
    if (paperPresetId === 'custom') {
      const w = Number(customPaperW);
      const h = Number(customPaperH);
      return Number.isFinite(w) && w > 1 && Number.isFinite(h) && h > 1
        ? { widthCm: w, heightCm: h }
        : null;
    }
    const p = PAPER_PRESETS.find((x) => x.id === paperPresetId);
    return p && p.widthCm > 0 ? { widthCm: p.widthCm, heightCm: p.heightCm } : null;
  }, [paperPresetId, customPaperW, customPaperH]);

  const applyInkProfile = useCallback((profile: CalcoInkProfile) => {
    setInkProfile(profile);
    if (profile === 'intense_black') {
      setUseOriginalColors(false);
      setPrincipalWidthPx(1.6);
      setAuxiliarWidthPx(0.95);
      setDistinguishAux(true);
      setAuxOpacityMult(0.55);
      setContrastPct(100);
    } else if (profile === 'original_dwg' || profile === 'construction_colors') {
      setUseOriginalColors(true);
      setPrincipalWidthPx(profile === 'construction_colors' ? 1.8 : 1.5);
      setAuxiliarWidthPx(1.0);
      setDistinguishAux(profile === 'construction_colors');
      setAuxOpacityMult(0.65);
      setContrastPct(100);
    } else if (profile === 'reinforced') {
      setUseOriginalColors(false);
      setPrincipalWidthPx(2.8);
      setAuxiliarWidthPx(1.6);
      setDistinguishAux(true);
      setAuxOpacityMult(0.75);
      setContrastPct(100);
    } else if (profile === 'ultraprecision') {
      setUseOriginalColors(false);
      setPrincipalWidthPx(0.75);
      setAuxiliarWidthPx(0.45);
      setDistinguishAux(true);
      setAuxOpacityMult(0.45);
      setContrastPct(95);
    } else if (profile === 'principal_focus') {
      setUseOriginalColors(false);
      setPrincipalWidthPx(2.4);
      setAuxiliarWidthPx(0.65);
      setDistinguishAux(true);
      setAuxOpacityMult(0.28);
      setContrastPct(100);
    } else if (profile === 'aux_attenuated') {
      setUseOriginalColors(false);
      setPrincipalWidthPx(1.7);
      setAuxiliarWidthPx(0.6);
      setDistinguishAux(true);
      setAuxOpacityMult(0.22);
      setContrastPct(100);
    }
  }, []);

  const showExerciseTransition = useCallback((group: CalcoExerciseGroup) => {
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    setTransitionBanner({
      title: `Ejercicio ${group.index} · ${group.title}`,
      subtitle: `${group.sheets.length} ${group.sheets.length === 1 ? 'lámina' : 'láminas'}`,
    });
    bannerTimerRef.current = window.setTimeout(() => {
      setTransitionBanner(null);
    }, 1700);
  }, []);

  const switchToGroup = useCallback(
    (nextGroupIdx: number, nextSheetIdx = 0) => {
      if (nextGroupIdx < 0 || nextGroupIdx >= groups.length) return;
      const targetGroup = groups[nextGroupIdx];
      const clampedSheet = Math.max(0, Math.min(targetGroup.sheets.length - 1, nextSheetIdx));

      setActiveGroupIdx(nextGroupIdx);
      setActiveSheetIdx(clampedSheet);
      setTilesEnabled(false);
      setActiveTileIdx(0);
      setHiddenLayers(new Set());
      showExerciseTransition(targetGroup);
      if ((isRasterScene || !db) && targetGroup.sheets[clampedSheet]) {
        onSelectExerciseInCalco?.(targetGroup.sheets[clampedSheet]);
      }
    },
    [db, groups, isRasterScene, onSelectExerciseInCalco, showExerciseTransition]
  );

  const switchSheetWithinGroup = useCallback(
    (nextSheetIdx: number) => {
      if (!currentGroup) return;
      const clamped = Math.max(0, Math.min(currentGroup.sheets.length - 1, nextSheetIdx));
      setActiveSheetIdx(clamped);
      if (viewMode === 'continuo' && continuousScrollRef.current) {
        const targetEl = continuousScrollRef.current.querySelector(
          `[data-sheet-idx="${clamped}"]`
        );
        targetEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [currentGroup, viewMode]
  );

  // Initialize Single-Sheet / Figure Light Table Renderer
  useEffect(() => {
    if (viewMode === 'continuo') {
      rendererRef.current?.destroy();
      rendererRef.current = null;
      return;
    }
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
  }, [viewMode]);

  // Load activeScene into Individual/Figure renderer & restore saved state
  useEffect(() => {
    if (viewMode === 'continuo') return;
    const renderer = rendererRef.current;
    if (!renderer) return;

    renderer.setScene(activeScene);
    const saved = currentGroup ? loadGroupState(currentGroup.id) : null;
    const isSameSheet = saved && saved.sheetIdx === activeSheetIdx;

    if (viewMode === 'figure') {
      renderer.fitBox(activeScene.geometryBounds, 'contain', autoRotateFit, 10);
      setActiveScaleDenom(null);
    } else if (isSameSheet && saved) {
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
      renderer.fitBox(activeScene.bounds, 'contain', autoRotateFit, 10);
      setActiveScaleDenom(null);
    }

    setPerfMetrics(renderer.getPerfMetrics());
  }, [activeScene, viewMode, currentGroup, activeSheetIdx, autoRotateFit]);

  // Sync style to renderer without re-extracting paths
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    const effectiveHideFrame = viewMode === 'figure' ? true : hideFrame;
    const targetBox = effectiveHideFrame ? activeScene.geometryBounds : activeScene.bounds;
    const tiles: CalcoTileRegion[] = tilesEnabled
      ? computeCalcoTiles(
          targetBox,
          (window.innerWidth * 0.88) / Math.max(0.0001, camReadout.pxPerUnit),
          (window.innerHeight * 0.84) / Math.max(0.0001, camReadout.pxPerUnit),
          0.15
        )
      : [];

    renderer.updateStyle({
      principalWidthPx,
      auxiliarWidthPx,
      distinguishAux,
      auxOpacityMultiplier: auxOpacityMult,
      contrastPct,
      invertColors,
      useOriginalColors,
      showAlignmentGuides: showGuides,
      gridSpacingMm,
      showRulers,
      focusBox,
      paperMarginCm: activePaper,
      pxPerCm: effectivePxPerCm,
      visibleCats: {
        ...visibleCats,
        marco: effectiveHideFrame ? false : visibleCats.marco,
      },
      hiddenLayers,
      activeTile: tilesEnabled ? tiles[activeTileIdx] ?? null : null,
      isLocked,
    });
  }, [
    viewMode,
    principalWidthPx,
    auxiliarWidthPx,
    distinguishAux,
    auxOpacityMult,
    contrastPct,
    invertColors,
    useOriginalColors,
    showGuides,
    gridSpacingMm,
    showRulers,
    focusBox,
    activePaper,
    effectivePxPerCm,
    visibleCats,
    hideFrame,
    hiddenLayers,
    tilesEnabled,
    activeTileIdx,
    isLocked,
    activeScene.bounds,
    activeScene.geometryBounds,
    camReadout.pxPerUnit,
  ]);

  // Persist per-exercise state
  useEffect(() => {
    if (!currentGroup) return;
    const timer = window.setTimeout(() => {
      saveGroupState(currentGroup.id, {
        viewMode,
        sheetIdx: activeSheetIdx,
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
    currentGroup,
    viewMode,
    activeSheetIdx,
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

  // Fullscreen & Screen Wake Lock
  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    let wakeLock: { release: () => Promise<void> } | null = null;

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

    acquireWakeLock();
    const onFs = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      // If user pressed Esc to exit browser fullscreen while locked, unlock cleanly too
      if (!fs) {
        setIsLocked(false);
        setControlsHidden(false);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquireWakeLock();
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('fullscreenchange', onFs);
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
    }, 5000);
  }, [activePanel, exercisesDrawerOpen, isLocked, regionSelectMode, tourOpen]);

  useEffect(() => {
    bumpInactivity();
    return () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
    };
  }, [bumpInactivity]);

  const tiles: CalcoTileRegion[] = useMemo(() => {
    if (!tilesEnabled || viewMode === 'continuo') return [];
    const target =
      viewMode === 'figure' || hideFrame ? activeScene.geometryBounds : activeScene.bounds;
    const vpW = (window.innerWidth * 0.88) / Math.max(0.0001, camReadout.pxPerUnit);
    const vpH = (window.innerHeight * 0.84) / Math.max(0.0001, camReadout.pxPerUnit);
    return computeCalcoTiles(target, vpW, vpH, 0.15);
  }, [
    tilesEnabled,
    viewMode,
    hideFrame,
    activeScene.geometryBounds,
    activeScene.bounds,
    camReadout.pxPerUnit,
  ]);

  const focusTile = (tile: CalcoTileRegion, idx: number) => {
    setActiveTileIdx(idx);
    rendererRef.current?.setCamera({
      centerX: (tile.bounds.minX + tile.bounds.maxX) / 2,
      centerY: (tile.bounds.minY + tile.bounds.maxY) / 2,
    });
  };

  const applyFit = (
    targetKind: 'sheet' | 'geometry',
    mode: 'contain' | 'width' | 'height' = 'contain'
  ) => {
    const box = targetKind === 'geometry' ? activeScene.geometryBounds : activeScene.bounds;
    rendererRef.current?.fitBox(box, mode, autoRotateFit, 10);
    setActiveScaleDenom(null);
  };

  const applyPhysicalScale = (denom: number) => {
    const nextPxPerUnit = computePixelsPerDrawingUnit(
      effectivePxPerCm,
      activeScene.insunits,
      denom
    );
    rendererRef.current?.setCamera({ pxPerUnit: nextPxPerUnit });
    setActiveScaleDenom(denom);
  };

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

  // Keyboard navigation & precision shortcuts (never conflict with tracing)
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

      // Exercise navigation: Alt+Up/Down or J/K
      if ((e.altKey && e.key === 'ArrowUp') || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        switchToGroup(activeGroupIdx - 1, 0);
        return;
      }
      if ((e.altKey && e.key === 'ArrowDown') || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        switchToGroup(activeGroupIdx + 1, 0);
        return;
      }

      // Sheet navigation within exercise: PageUp/PageDown or [/]
      if (e.key === 'PageUp' || e.key === '[') {
        e.preventDefault();
        switchSheetWithinGroup(activeSheetIdx - 1);
        return;
      }
      if (e.key === 'PageDown' || e.key === ']') {
        e.preventDefault();
        switchSheetWithinGroup(activeSheetIdx + 1);
        return;
      }

      // Mode shortcuts: 1=Continuo, 2=Individual, 3=Figura, 4=Bloquear(Calco)
      if (e.key === '1') {
        setViewMode('continuo');
        return;
      }
      if (e.key === '2') {
        setViewMode('individual');
        return;
      }
      if (e.key === '3') {
        setViewMode('figure');
        return;
      }
      if (e.key === '4') {
        setActivePanel(null);
        setExercisesDrawerOpen(false);
        setIsLocked(true);
        return;
      }

      // Precision mm nudging in Individual / Figure mode
      if (viewMode !== 'continuo') {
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
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    activeGroupIdx,
    activePanel,
    activeSheetIdx,
    exercisesDrawerOpen,
    isLocked,
    nudgeByMm,
    nudgeStepMm,
    onExit,
    regionSelectMode,
    switchSheetWithinGroup,
    switchToGroup,
    viewMode,
  ]);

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

  // Pointer & Multi-touch handlers for Individual / Figure Canvas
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

    if (rendererRef.current) setPerfMetrics(rendererRef.current.getPerfMetrics());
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
          if (regionActionKind === 'focus') {
            setFocusBox(box);
          }
          renderer.fitBox(box, 'contain', false, 8);
          setActiveScaleDenom(null);
        }
      }
      setRegionSelectMode(false);
      setRegionActionKind('zoom');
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
    if (rendererRef.current) setPerfMetrics(rendererRef.current.getPerfMetrics());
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
    applyFit(viewMode === 'figure' ? 'geometry' : 'sheet', 'contain');
  };

  // Physical readout
  const { toMm } = getUnitMeta(activeScene.insunits);
  const activeBox =
    viewMode === 'figure' || hideFrame ? activeScene.geometryBounds : activeScene.bounds;
  const physicalWcm =
    (((activeBox.maxX - activeBox.minX) * camReadout.pxPerUnit) / effectivePxPerCm).toFixed(1);
  const physicalHcm =
    (((activeBox.maxY - activeBox.minY) * camReadout.pxPerUnit) / effectivePxPerCm).toFixed(1);
  const realRatioDenom = Math.max(
    0.1,
    ((toMm / 10) * effectivePxPerCm) / Math.max(0.0001, camReadout.pxPerUnit)
  );

  return (
    <div
      ref={rootRef}
      onPointerMove={bumpInactivity}
      className={`fixed inset-0 z-50 overflow-hidden select-none ${
        invertColors ? 'bg-black text-white' : 'bg-white text-[#0B0F19]'
      }`}
    >
      {/* VIEWER AREA: Continuo (Virtualized Vertical) OR Individual/Figure (Single Light-Table Canvas) */}
      {viewMode === 'continuo' && currentGroup ? (
        <div
          className="h-full w-full"
          onPointerDown={(e) => {
            if (isLocked) {
              startHoldUnlock(e.clientX, e.clientY);
            }
          }}
          onPointerUp={() => {
            if (isLocked) cancelHoldUnlock();
          }}
        >
          <CalcoContinuousViewer
            db={db}
            sheets={currentGroup.sheets}
            activeSheetIdx={activeSheetIdx}
            isLocked={isLocked}
            hideFrame={hideFrame}
            principalWidthPx={principalWidthPx}
            auxiliarWidthPx={auxiliarWidthPx}
            distinguishAux={distinguishAux}
            contrastPct={contrastPct}
            invertColors={invertColors}
            visibleCats={visibleCats}
            hiddenLayers={hiddenLayers}
            activeScaleDenom={activeScaleDenom}
            pxPerCm={effectivePxPerCm}
            rotationDeg={camReadout.rotationDeg}
            flipX={flipX}
            scrollContainerRef={continuousScrollRef}
            onActiveSheetChange={setActiveSheetIdx}
            onOpenSheetMode={(idx, mode) => {
              setActiveSheetIdx(idx);
              setViewMode(mode);
            }}
          />
        </div>
      ) : (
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
      )}

      {/* Ephemeral unlock progress ring ONLY while holding in Lock Mode */}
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

      {/* Discreet 2.2s Paper Care Tip right after locking */}
      {isLocked && lockCareHint && (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-full bg-black/75 px-4 py-1.5 text-[11px] font-medium text-white shadow-lg">
          Apoya el papel suavemente sin presionar la pantalla · Esc o mantén pulsado para salir
        </div>
      )}

      {/* ALL UI HIDDEN COMPLETELY WHEN LOCKED */}
      {!isLocked && (
        <>
          {/* Exclusive Calco Top Bar */}
          <header
            className={`pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 p-2.5 transition-opacity duration-200 sm:p-3 ${
              controlsHidden ? 'opacity-0' : 'opacity-100'
            }`}
          >
            {/* Left: Exit to LessCAD + Exercise & Sheet Indicator */}
            <div className="pointer-events-auto flex max-w-full items-center gap-1 rounded-2xl border border-black/10 bg-white/95 p-1 text-[#0B0F19] shadow-lg backdrop-blur-md">
              <button
                type="button"
                onClick={onExit}
                title="Regresar a LessCAD (Esc)"
                className="flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold hover:bg-black/5"
              >
                <ArrowLeft className="h-4 w-4" />
                <span className="hidden sm:inline">LessCAD</span>
              </button>

              {currentGroup && (
                <>
                  <div className="h-4 w-px bg-black/10" />
                  <button
                    type="button"
                    data-calco-tour="exercises"
                    onClick={() => setExercisesDrawerOpen(true)}
                    className="flex h-9 max-w-[190px] items-center gap-2 rounded-xl px-2.5 text-left hover:bg-black/5 sm:max-w-[300px]"
                  >
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                    <div className="min-w-0 leading-tight">
                      <p className="truncate text-[11px] font-bold">
                        Ej. {currentGroup.index}/{groups.length} · {currentGroup.title}
                      </p>
                      <p className="truncate text-[10px] font-medium text-black/55">
                        {currentSheet?.code} ({activeSheetIdx + 1}/{currentGroup.sheets.length})
                      </p>
                    </div>
                  </button>

                  {/* Sheet navigation within same exercise */}
                  {currentGroup.sheets.length > 1 && (
                    <div className="flex items-center border-l border-black/10 pl-1">
                      <button
                        type="button"
                        disabled={activeSheetIdx <= 0}
                        onClick={() => switchSheetWithinGroup(activeSheetIdx - 1)}
                        title="Lámina anterior (RePág)"
                        className="flex h-8 w-7 items-center justify-center rounded-lg hover:bg-black/5 disabled:opacity-30"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={activeSheetIdx >= currentGroup.sheets.length - 1}
                        onClick={() => switchSheetWithinGroup(activeSheetIdx + 1)}
                        title="Lámina siguiente (AvPág)"
                        className="flex h-8 w-7 items-center justify-center rounded-lg hover:bg-black/5 disabled:opacity-30"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Right: 4 Viewing Modes + Quick Utilities */}
            <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-black/10 bg-white/95 p-1 text-[#0B0F19] shadow-lg backdrop-blur-md">
              <div className="flex items-center rounded-xl bg-black/[0.04] p-0.5">
                {(
                  isRasterScene
                    ? ([
                        ['individual', 'Individual'],
                        ['figure', 'Figura'],
                      ] as const)
                    : ([
                        ['continuo', 'Continuo'],
                        ['individual', 'Individual'],
                        ['figure', 'Figura'],
                      ] as const)
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setViewMode(m)}
                    className={`h-8 rounded-lg px-2.5 text-[11px] font-bold transition ${
                      viewMode === m
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'text-black/70 hover:text-black'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {viewMode !== 'continuo' && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      applyFit(viewMode === 'figure' || hideFrame ? 'geometry' : 'sheet', 'contain')
                    }
                    title="Centrar y ajustar"
                    className="hidden h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold hover:bg-black/5 sm:flex"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRegionSelectMode((v) => !v);
                      setActivePanel(null);
                    }}
                    title="Seleccionar región"
                    className={`flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold ${
                      regionSelectMode ? 'bg-blue-600 text-white' : 'hover:bg-black/5'
                    }`}
                  >
                    <Crop className="h-3.5 w-3.5" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setHideFrame((v) => !v)}
                title="Ocultar marcos y encabezados"
                className={`flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold ${
                  hideFrame || viewMode === 'figure' ? 'bg-slate-900 text-white' : 'hover:bg-black/5'
                }`}
              >
                <EyeOff className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                title="Pantalla completa"
                className="hidden h-8 w-8 items-center justify-center rounded-xl hover:bg-black/5 sm:flex"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setTourOpen(true)}
                title="Guía de Modo Calco"
                className="flex h-8 w-8 items-center justify-center rounded-xl hover:bg-black/5"
              >
                <HelpCircle className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Non-blocking Exercise Transition Banner */}
          {transitionBanner && (
            <div className="pointer-events-none fixed top-16 left-1/2 z-30 -translate-x-1/2 animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="flex items-center gap-2 rounded-full border border-black/10 bg-slate-900/92 px-4 py-1.5 text-white shadow-xl backdrop-blur-md">
                <Sparkles className="h-3.5 w-3.5 text-blue-400" />
                <span className="text-xs font-bold">{transitionBanner.title}</span>
                <span className="text-[11px] text-white/65">· {transitionBanner.subtitle}</span>
              </div>
            </div>
          )}

          {/* Personalized Brightness Hint for Luz Máxima */}
          {brightnessHint && (
            <div className="pointer-events-none fixed top-24 left-1/2 z-30 w-[90vw] max-w-md -translate-x-1/2 animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="flex items-center gap-2.5 rounded-2xl border border-amber-400/50 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-950 shadow-xl">
                <Sun className="h-4 w-4 shrink-0 text-amber-600" />
                <span>{brightnessHint}</span>
              </div>
            </div>
          )}

          {/* Floating Up / Down Exercise Navigation Buttons */}
          {groups.length > 1 && (
            <div
              className={`pointer-events-auto fixed right-3 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-1.5 rounded-2xl border border-black/10 bg-white/95 p-1.5 text-[#0B0F19] shadow-xl backdrop-blur-md transition-opacity duration-200 ${
                controlsHidden ? 'opacity-0' : 'opacity-100'
              }`}
            >
              <button
                type="button"
                disabled={activeGroupIdx <= 0}
                onClick={() => switchToGroup(activeGroupIdx - 1, 0)}
                title="Ejercicio anterior (Alt+↑)"
                aria-label="Ejercicio anterior"
                className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-black/5 disabled:opacity-30"
              >
                <ChevronUp className="h-5 w-5" />
              </button>
              <span className="font-mono text-[10px] font-bold text-black/60">
                {activeGroupIdx + 1}/{groups.length}
              </span>
              <button
                type="button"
                disabled={activeGroupIdx >= groups.length - 1}
                onClick={() => switchToGroup(activeGroupIdx + 1, 0)}
                title="Ejercicio siguiente (Alt+↓)"
                aria-label="Ejercicio siguiente"
                className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-black/5 disabled:opacity-30"
              >
                <ChevronDown className="h-5 w-5" />
              </button>
            </div>
          )}

          {regionSelectMode && (
            <div className="pointer-events-none fixed top-16 left-1/2 z-20 -translate-x-1/2 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg">
              Arrastra un rectángulo sobre la zona que quieres calcar
            </div>
          )}

          {/* Exclusive Calco Bottom Dock */}
          <div
            className={`pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center p-2.5 pb-[max(12px,env(safe-area-inset-bottom))] transition-opacity duration-200 sm:p-3 ${
              controlsHidden ? 'opacity-0' : 'opacity-100'
            }`}
          >
            {/* Panel: Trazo, Iluminación y Prueba de Visibilidad */}
            {activePanel === 'style' && (
              <div className="pointer-events-auto mb-2 max-h-[65vh] w-full max-w-md overflow-y-auto rounded-2xl border border-black/10 bg-white/96 p-4 text-[#0B0F19] shadow-2xl backdrop-blur-md">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-black/55">
                    Iluminación, Trazo y Visibilidad
                  </span>
                  {perfMetrics && (
                    <span className="rounded-md bg-black/5 px-2 py-0.5 font-mono text-[10px] text-black/65">
                      {perfMetrics.drawableCount} ent · {perfMetrics.lastFrameMs}ms · {perfMetrics.fps}fps
                    </span>
                  )}
                </div>

                {/* Smart Lighting Profiles */}
                <div className="mt-2.5">
                  <p className="text-[11px] font-semibold text-black/60">Perfil de iluminación</p>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {(
                      [
                        ['normal', 'Calco normal'],
                        ['max_light', 'Luz máxima'],
                        ['reinforced', 'Trazos reforzados'],
                        ['precision', 'Precisión'],
                        ['custom', 'Personalizado'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => applyLightingProfile(id)}
                        className={`h-8 rounded-xl border px-2 text-[11px] font-bold transition ${
                          lightProfile === id
                            ? id === 'max_light'
                              ? 'border-amber-500 bg-amber-500 text-white'
                              : 'border-blue-600 bg-blue-600 text-white'
                            : 'border-black/15 hover:bg-black/5'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Modo Tinta Reforzada (7 Perfiles) */}
                <div className="mt-2.5">
                  <p className="text-[11px] font-semibold text-black/60">Modo tinta reforzada</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {(
                      [
                        ['intense_black', 'Negro intenso'],
                        ['original_dwg', 'Original DWG'],
                        ['reinforced', 'Trazos reforzados'],
                        ['ultraprecision', 'Ultraprecisión'],
                        ['principal_focus', 'Principales dest.'],
                        ['aux_attenuated', 'Aux. atenuadas'],
                        ['construction_colors', 'Colores constr.'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => applyInkProfile(id)}
                        className={`h-7 rounded-lg border px-2 text-[10px] font-bold transition ${
                          inkProfile === id
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-black/15 hover:bg-black/5'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Paper Visibility Calibration Test */}
                <div className="mt-3 rounded-xl border border-black/10 bg-white p-2.5">
                  <p className="text-[11px] font-bold text-[#0B0F19]">
                    Prueba de visibilidad a través del papel
                  </p>
                  <p className="text-[10px] text-black/55">
                    Pon la hoja encima y toca la línea más fina que distingas bien:
                  </p>
                  <div className="mt-2 grid grid-cols-5 gap-1.5">
                    {[0.8, 1.2, 1.8, 2.4, 3.2].map((w) => {
                      const active = Math.abs(principalWidthPx - w) < 0.12;
                      return (
                        <button
                          key={w}
                          type="button"
                          onClick={() => {
                            setPrincipalWidthPx(w);
                            setAuxiliarWidthPx(Math.max(0.4, Math.round(w * 0.58 * 10) / 10));
                            setLightProfile('custom');
                          }}
                          className={`flex flex-col items-center gap-1 rounded-lg border bg-white py-2 transition ${
                            active
                              ? 'border-blue-600 ring-2 ring-blue-600/20'
                              : 'border-black/10 hover:border-black/30'
                          }`}
                        >
                          <div className="flex h-4 w-full items-center justify-center px-2">
                            <div
                              style={{ height: `${w}px` }}
                              className="w-full rounded-full bg-black"
                            />
                          </div>
                          <span className="font-mono text-[9px] font-bold text-black/70">
                            {w}px
                          </span>
                        </button>
                      );
                    })}
                  </div>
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
                      onChange={(e) => {
                        setPrincipalWidthPx(Number(e.target.value));
                        setLightProfile('custom');
                      }}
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

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setUseOriginalColors((v) => !v)}
                      className={`flex h-10 items-center justify-center gap-1 rounded-xl border text-[11px] font-bold ${
                        useOriginalColors
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-black/15 hover:bg-black/5'
                      }`}
                    >
                      {useOriginalColors ? 'Colores DWG' : 'Negro alto'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setInvertColors((v) => !v)}
                      className={`flex h-10 items-center justify-center gap-1 rounded-xl border text-[11px] font-bold ${
                        invertColors
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-black/15 hover:bg-black/5'
                      }`}
                    >
                      <Contrast className="h-3.5 w-3.5" />
                      {invertColors ? 'Negro' : 'Invertir'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !flipX;
                        setFlipX(next);
                        rendererRef.current?.setCamera({ flipX: next });
                      }}
                      className={`flex h-10 items-center justify-center gap-1 rounded-xl border text-[11px] font-bold ${
                        flipX
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-black/15 hover:bg-black/5'
                      }`}
                    >
                      <FlipHorizontal2 className="h-3.5 w-3.5" />
                      Espejo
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
                  {viewMode !== 'continuo' && (
                    <span className="font-mono text-[11px] font-semibold text-blue-700">
                      {physicalWcm} × {physicalHcm} cm (~1:{realRatioDenom.toFixed(1)})
                    </span>
                  )}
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

                <div className="mt-3.5 border-t border-black/10 pt-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-semibold text-black/65">
                      Asistente de tamaño de papel
                    </p>
                    {activePaper && (
                      <button
                        type="button"
                        onClick={() => {
                          const bw = Math.max(1, activeBox.maxX - activeBox.minX);
                          const bh = Math.max(1, activeBox.maxY - activeBox.minY);
                          const pwPx = activePaper.widthCm * effectivePxPerCm * 0.92;
                          const phPx = activePaper.heightCm * effectivePxPerCm * 0.92;
                          const fitPaperScale = Math.min(pwPx / bw, phPx / bh);
                          rendererRef.current?.setCamera({
                            centerX: (activeBox.minX + activeBox.maxX) / 2,
                            centerY: (activeBox.minY + activeBox.maxY) / 2,
                            pxPerUnit: fitPaperScale,
                          });
                          setActiveScaleDenom(null);
                        }}
                        className="rounded-lg bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-500/25"
                      >
                        Ajustar a la hoja
                      </button>
                    )}
                  </div>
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
                  {paperPresetId === 'custom' && (
                    <div className="mt-2 flex items-center gap-2 text-xs">
                      <input
                        type="number"
                        min={5}
                        max={100}
                        value={customPaperW}
                        onChange={(e) => setCustomPaperW(e.target.value)}
                        className="h-8 w-16 rounded-lg border border-black/15 px-2 text-center font-mono text-xs"
                      />
                      <span>×</span>
                      <input
                        type="number"
                        min={5}
                        max={100}
                        value={customPaperH}
                        onChange={(e) => setCustomPaperH(e.target.value)}
                        className="h-8 w-16 rounded-lg border border-black/15 px-2 text-center font-mono text-xs"
                      />
                      <span className="text-[11px] text-black/60">cm</span>
                    </div>
                  )}
                  {((activePaper &&
                    (activePaper.widthCm * effectivePxPerCm > window.innerWidth - 16 ||
                      activePaper.heightCm * effectivePxPerCm > window.innerHeight - 16)) ||
                    Number(physicalWcm) * effectivePxPerCm > window.innerWidth ||
                    Number(physicalHcm) * effectivePxPerCm > window.innerHeight) && (
                    <div className="mt-2 flex flex-col gap-1.5 rounded-xl border border-amber-500/35 bg-amber-50 p-2.5 text-[11px] text-amber-950">
                      <span>
                        El tamaño físico supera tu pantalla ({Math.round(window.innerWidth / effectivePxPerCm)}×
                        {Math.round(window.innerHeight / effectivePxPerCm)} cm útiles).
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setTilesEnabled(true);
                            setActivePanel('tiles');
                          }}
                          className="rounded-lg bg-amber-600 px-2 py-1 text-[10px] font-bold text-white"
                        >
                          Dividir en regiones
                        </button>
                        <button
                          type="button"
                          onClick={() => applyFit('sheet', 'contain')}
                          className="rounded-lg border border-amber-600/30 bg-white px-2 py-1 text-[10px] font-bold text-amber-900"
                        >
                          Ajustar visualmente
                        </button>
                      </div>
                    </div>
                  )}
                </div>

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

                {viewMode !== 'continuo' && (
                  <div className="mt-3.5 border-t border-black/10 pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">Mover en milímetros</span>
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
                )}

                {/* Calco Asistido: Cuadrícula calibrada, Reglas y Enfoque */}
                <div className="mt-3.5 border-t border-black/10 pt-3">
                  <p className="text-[11px] font-semibold text-black/65">Cuadrícula calibrada</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {[
                      [0, 'Sin cuadrícula'],
                      [5, '5 mm'],
                      [10, '1 cm'],
                      [20, '2 cm'],
                      [50, '5 cm'],
                    ].map(([mm, label]) => (
                      <button
                        key={mm}
                        type="button"
                        onClick={() => setGridSpacingMm(Number(mm))}
                        className={`h-7 rounded-lg border px-2 text-[10px] font-bold ${
                          gridSpacingMm === Number(mm)
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-black/15 hover:bg-black/5'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-black/10 pt-3">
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
                    onClick={() => setShowRulers((v) => !v)}
                    className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                      showRulers
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-black/15 hover:bg-black/5'
                    }`}
                  >
                    <Ruler className="h-3.5 w-3.5" />
                    Reglas bordes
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
                    Auto-rotar
                  </button>
                  {viewMode !== 'continuo' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (focusBox) {
                          setFocusBox(null);
                        } else {
                          setRegionActionKind('focus');
                          setRegionSelectMode(true);
                          setActivePanel(null);
                        }
                      }}
                      className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                        focusBox
                          ? 'border-amber-600 bg-amber-500 text-white'
                          : 'border-black/15 hover:bg-black/5'
                      }`}
                    >
                      <Crop className="h-3.5 w-3.5" />
                      {focusBox ? 'Quitar enfoque' : 'Enfocar figura'}
                    </button>
                  )}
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
                          {activeScene.categoryCounts[cat]}
                        </span>
                        <input
                          type="checkbox"
                          checked={
                            cat === 'marco' ? !hideFrame && visibleCats.marco : visibleCats[cat]
                          }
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

                {activeScene.layers.length > 0 && (
                  <div className="mt-3 border-t border-black/10 pt-2.5">
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-black/45">
                      Capas del DWG ({activeScene.layers.length})
                    </p>
                    <div className="max-h-36 space-y-1 overflow-y-auto">
                      {activeScene.layers.map((layer) => {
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
            {activePanel === 'tiles' && viewMode !== 'continuo' && (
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

            {/* Compact Bottom Light-Table Dock */}
            <div className="pointer-events-auto flex max-w-[96vw] flex-wrap items-center justify-center gap-1 rounded-2xl border border-black/10 bg-white/95 p-1.5 text-[#0B0F19] shadow-xl backdrop-blur-md">
              <button
                type="button"
                onClick={() =>
                  applyLightingProfile(lightProfile === 'max_light' ? 'normal' : 'max_light')
                }
                title="Activar Luz Máxima (fondo blanco RGB 255,255,255)"
                className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold ${
                  lightProfile === 'max_light'
                    ? 'bg-amber-500 text-white shadow-sm'
                    : 'hover:bg-black/5'
                }`}
              >
                <Sun className="h-4 w-4" />
                <span className="hidden sm:inline">Luz máx.</span>
              </button>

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

              {viewMode !== 'continuo' && (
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
              )}

              <button
                type="button"
                data-calco-tour="lock"
                onClick={() => {
                  setActivePanel(null);
                  setExercisesDrawerOpen(false);
                  setIsLocked(true);
                  setLockCareHint(true);
                  window.setTimeout(() => setLockCareHint(false), 2400);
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

      {/* Visual Hierarchy Exercise & Sheet Selector */}
      <CalcoExerciseDrawer
        open={exercisesDrawerOpen && !isLocked}
        groups={groups}
        activeGroupIdx={activeGroupIdx}
        activeSheetIdx={activeSheetIdx}
        onSelectGroupAndSheet={(gIdx, sIdx) => switchToGroup(gIdx, sIdx)}
        onClose={() => setExercisesDrawerOpen(false)}
      />

      {/* Personalized Calco Onboarding */}
      <CalcoTour open={tourOpen && !isLocked} onClose={() => setTourOpen(false)} />
    </div>
  );
}
