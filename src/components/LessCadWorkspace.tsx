import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  Crop,
  Crosshair,
  FileCode2,
  FileDown,
  FolderOpen,
  HelpCircle,
  History,
  Layers,
  Loader2,
  Magnet,
  Maximize2,
  Minimize2,
  Moon,
  MoreHorizontal,
  MousePointerClick,
  Pencil,
  Play,
  RotateCcw,
  Ruler,
  Smartphone,
  Sun,
  SunMedium,
  X,
} from 'lucide-react';
import { buildExerciseHierarchy } from '../lesscad/calcoHierarchy';
import { type CalcoSceneData, extractCalcoScene } from '../lesscad/calcoModel';
import {
  DEFAULT_DWG_FILENAME,
  getSavedTheme,
  saveTheme,
} from '../lesscad/cache';
import { formatCadError, lessCadEngine } from '../lesscad/engine';
import {
  type AreaUnit,
  computeAngleDegrees,
  computeDistance,
  computePolygonAreaAndPerimeter,
  formatAreaInUnit,
  formatLength,
  getUnitMeta,
  type MeasurementRecord,
  type WorldPoint2D,
} from '../lesscad/measurements';
import type { InspectedEntityInfo, SnapPoint } from '../lesscad/spatialCad';
import type {
  ActiveCommandPrompt,
  CadEngineStats,
  CadLayerSnapshot,
  CadLayoutInfo,
  CadMode,
  CadTheme,
  ExerciseSheet,
  PdfScope,
  WorldBox2D,
} from '../lesscad/types';
import { CalcoModeWorkspace } from './lesscad/CalcoModeWorkspace';
import { DiagnosticsModal } from './lesscad/DiagnosticsModal';
import { EditPalette } from './lesscad/EditPalette';
import { EntityInspectorBar } from './lesscad/EntityInspectorBar';
import { ExercisesSheet } from './lesscad/ExercisesSheet';
import {
  InteractiveTour,
  isTourCompleted,
  type TourStepId,
} from './lesscad/InteractiveTour';
import { LayersSheet } from './lesscad/LayersSheet';
import { LessCadIntro } from './lesscad/LessCadIntro';
import {
  type ActiveMeasureTool,
  MeasurementOverlay,
} from './lesscad/MeasurementOverlay';
import { MeasurementsSheet } from './lesscad/MeasurementsSheet';
import { PdfExportModal } from './lesscad/PdfExportModal';
import {
  buildPdfCalcoScene,
  PdfProjectViewer,
  type PdfSheetPage,
} from './lesscad/PdfProjectViewer';
import { ProjectSheet, type WorkspaceProjectItem } from './lesscad/ProjectSheet';
import { SheetContextMenu } from './lesscad/SheetContextMenu';

const LessCadVisionModal = lazy(() =>
  import('./lesscad/LessCadVisionModal').then((m) => ({ default: m.LessCadVisionModal }))
);

interface LessCadWorkspaceProps {
  onFullscreenChange?: (isFullscreen: boolean) => void;
}

interface DragRect {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

const TOOL_GUIDANCE: Record<Exclude<ActiveMeasureTool, 'pan'>, string> = {
  distance: 'Toca o haz clic en el primer y segundo punto',
  area: 'Marca vértices y pulsa «Cerrar contorno» para medir área',
  angle: 'Selecciona 1er punto, vértice central y 3er punto',
  radius: 'Toca un círculo o arco para medir su radio y diámetro',
  length: 'Toca una línea, arco o polilínea para medir su longitud',
  coordinate: 'Toca cualquier punto para fijar sus coordenadas (X, Y)',
  inspect: 'Toca una o varias entidades para ver sus propiedades',
};

export function LessCadWorkspace({ onFullscreenChange }: LessCadWorkspaceProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [theme, setTheme] = useState<CadTheme>(() => getSavedTheme());
  const [mode, setMode] = useState<CadMode>('view');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState({ pct: 0, stage: 'Iniciando motor CAD…' });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('lesscad:intro-seen') !== '1';
    } catch {
      return true;
    }
  });
  const [statusPill, setStatusPill] = useState<string | null>(null);
  const statusTimerRef = useRef<number | null>(null);

  const notifyStatus = useCallback((msg: string) => {
    setStatusPill(msg);
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => setStatusPill(null), 2200);
  }, []);

  const [stats, setStats] = useState<CadEngineStats | null>(null);
  const [layouts, setLayouts] = useState<CadLayoutInfo[]>([]);
  const [activeLayoutBtrId, setActiveLayoutBtrId] = useState<string>('');
  const [exercises, setExercises] = useState<ExerciseSheet[]>([]);
  const [activeExerciseId, setActiveExerciseId] = useState<string | null>(null);
  const [layers, setLayers] = useState<CadLayerSnapshot[]>([]);
  const [insunits, setInsunits] = useState<number>(4);

  const [exercisesOpen, setExercisesOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [measurementsOpen, setMeasurementsOpen] = useState(false);
  const [projectSheetOpen, setProjectSheetOpen] = useState(false);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [measureMenuOpen, setMeasureMenuOpen] = useState(false);

  // Interactive First-Time Tour
  const [tourOpen, setTourOpen] = useState(false);
  const [activeTourStep, setActiveTourStep] = useState<TourStepId>('welcome');
  const [tourSignal, setTourSignal] = useState<{ stepId: TourStepId; seq: number } | null>(null);
  const tourSeqRef = useRef(0);
  const tourPanStartRef = useRef<{ x: number; y: number } | null>(null);
  const tourTempMeasurementIdsRef = useRef<Set<string>>(new Set());
  const easterTapRef = useRef<{ count: number; last: number }>({ count: 0, last: 0 });

  // PWA Install Prompt
  const [installPrompt, setInstallPrompt] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  } | null>(null);
  const [isInstalledApp, setIsInstalledApp] = useState(false);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [visionOpen, setVisionOpen] = useState(false);
  const [visionFilterQuery, setVisionFilterQuery] = useState<string | null>(null);

  // Modo Calco (Digital Light Table) & Interactive Sheet Selection
  const [calcoScene, setCalcoScene] = useState<CalcoSceneData | null>(null);
  const [pdfProjects, setPdfProjects] = useState<WorkspaceProjectItem[]>([
    {
      id: 'pdf-geometria-descriptiva',
      name: 'GEOMETRIA DESCRIPTIVA.pdf',
      kind: 'pdf',
      url: '/pdf/' + encodeURIComponent('GEOMETRIA DESCRIPTIVA.pdf'),
    },
  ]);
  const [activeProjectId, setActiveProjectId] = useState<string>('dwg-main');
  const [pdfSheets, setPdfSheets] = useState<ExerciseSheet[]>([]);
  const [pdfPages, setPdfPages] = useState<PdfSheetPage[]>([]);
  const [pdfFocusedSheetId, setPdfFocusedSheetId] = useState<string | null>(null);
  const [pdfZoomSignal, setPdfZoomSignal] = useState(0);
  const savedReturnViewRef = useRef<WorldBox2D | null>(null);
  const [hoveredSheet, setHoveredSheet] = useState<ExerciseSheet | null>(null);
  const [hoveredRect, setHoveredRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [contextSheet, setContextSheet] = useState<ExerciseSheet | null>(null);
  const [contextAnchor, setContextAnchor] = useState<{ x: number; y: number } | null>(null);
  const tapGestureRef = useRef<{
    x: number;
    y: number;
    t: number;
    pointers: Set<number>;
    hadMultiTouch: boolean;
  }>({ x: 0, y: 0, t: 0, pointers: new Set(), hadMultiTouch: false });

  const exerciseGroups = useMemo(() => buildExerciseHierarchy(exercises), [exercises]);

  const findSheetAtClientPoint = useCallback(
    (clientX: number, clientY: number): ExerciseSheet | null => {
      if (exercises.length === 0) return null;
      const wp = lessCadEngine.screenToWorld(clientX, clientY);
      if (!wp) return null;
      let best: ExerciseSheet | null = null;
      let bestArea = Infinity;
      for (const ex of exercises) {
        if (
          wp.x >= ex.bounds.minX &&
          wp.x <= ex.bounds.maxX &&
          wp.y >= ex.bounds.minY &&
          wp.y <= ex.bounds.maxY
        ) {
          const area =
            (ex.bounds.maxX - ex.bounds.minX) * (ex.bounds.maxY - ex.bounds.minY);
          if (area < bestArea) {
            bestArea = area;
            best = ex;
          }
        }
      }
      return best;
    },
    [exercises]
  );

  const openCalcoWithBounds = useCallback(
    (title: string, bounds?: WorldBox2D | null, cacheKey?: string) => {
      const db = lessCadEngine.getDatabase();
      if (!db) {
        notifyStatus('Abre un plano primero para usar Modo Calco');
        return;
      }
      savedReturnViewRef.current = lessCadEngine.getCurrentViewBox();
      const extracted = extractCalcoScene(db, title, bounds, cacheKey);
      setCalcoScene(extracted);
      onFullscreenChange?.(true);
    },
    [notifyStatus, onFullscreenChange]
  );

  const triggerTourAction = useCallback((stepId: TourStepId) => {
    tourSeqRef.current += 1;
    setTourSignal({ stepId, seq: tourSeqRef.current });
  }, []);

  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfInitialScope, setPdfInitialScope] = useState<PdfScope>('full');
  const [pdfInitialExercises, setPdfInitialExercises] = useState<string[]>([]);

  const [regionSelecting, setRegionSelecting] = useState(false);
  const [dragRect, setDragRect] = useState<DragRect | null>(null);
  const [pendingRegionBox, setPendingRegionBox] = useState<WorldBox2D | null>(null);
  const [savedRegionBox, setSavedRegionBox] = useState<WorldBox2D | null>(null);

  // CAD Navigation / Measurement / Inspection States
  const [activeTool, setActiveTool] = useState<ActiveMeasureTool>('pan');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [areaUnit, setAreaUnit] = useState<AreaUnit>('cm2');
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>([]);
  const [selectedMeasurementId, setSelectedMeasurementId] = useState<string | null>(null);
  const [draftPoints, setDraftPoints] = useState<WorldPoint2D[]>([]);
  const [hoverWorld, setHoverWorld] = useState<WorldPoint2D | null>(null);
  const [activeSnap, setActiveSnap] = useState<SnapPoint | null>(null);
  const [loupeScreen, setLoupeScreen] = useState<{ x: number; y: number } | null>(null);
  const [inspectedEntities, setInspectedEntities] = useState<InspectedEntityInfo[]>([]);

  const [activePrompt, setActivePrompt] = useState<ActiveCommandPrompt | null>(null);

  const syncAfterDocumentLoad = useCallback(
    (result: {
      stats: CadEngineStats;
      layouts: CadLayoutInfo[];
      exercises: ExerciseSheet[];
    }) => {
      setStats(result.stats);
      setLayouts(result.layouts);
      setExercises(result.exercises);
      setActiveLayoutBtrId(lessCadEngine.getActiveLayoutBtrId());
      setLayers(lessCadEngine.getLayers());
      setInsunits(lessCadEngine.getInsunits());
      setActiveExerciseId(null);
      setSavedRegionBox(null);
      setPendingRegionBox(null);
      setMeasurements([]);
      setDraftPoints([]);
      setInspectedEntities([]);
      setActiveTool('pan');
      lessCadEngine.setNavigationMode('pan');
    },
    []
  );

  // Initialize CAD engine and open the real default DWG automatically
  useEffect(() => {
    let cancelled = false;
    let unsubscribeCmd = () => {};

    async function boot() {
      const host = canvasHostRef.current;
      if (!host) return;
      setLoading(true);
      setErrorMsg(null);

      try {
        await lessCadEngine.init(host, theme, (reason) => {
          if (!cancelled) notifyStatus(reason);
        });
        if (cancelled) return;

        const result = await lessCadEngine.openDefaultProject((pct, stage) => {
          if (!cancelled) setLoadProgress({ pct, stage });
        });
        if (cancelled) return;

        syncAfterDocumentLoad(result);
        unsubscribeCmd = lessCadEngine.subscribeCommandEvents((prompt) => {
          if (!cancelled) setActivePrompt(prompt);
        });
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(formatCadError(err));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    boot();

    return () => {
      cancelled = true;
      unsubscribeCmd();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const returnToPanMode = useCallback(() => {
    setActiveTool('pan');
    setDraftPoints([]);
    setHoverWorld(null);
    setActiveSnap(null);
    setLoupeScreen(null);
    setRegionSelecting(false);
    setDragRect(null);
    lessCadEngine.setNavigationMode('pan');
  }, []);

  // Keep canvas sized & handle desktop keyboard shortcuts
  useEffect(() => {
    const onResize = () => lessCadEngine.resize();
    window.addEventListener('resize', onResize);

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'Escape') {
        returnToPanMode();
        setMoreMenuOpen(false);
        setMeasureMenuOpen(false);
        setPendingRegionBox(null);
        lessCadEngine.cancelActiveCommand();
        return;
      }
      if (mode === 'edit' || loading || errorMsg) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.ctrlKey && !e.metaKey) {
        lessCadEngine.zoomToFit();
        notifyStatus('Vista ajustada al plano');
      } else if (k === 'l' && !e.ctrlKey && !e.metaKey) {
        setLayers(lessCadEngine.getLayers());
        setLayersOpen((v) => !v);
      } else if (k === 'e' && !e.ctrlKey && !e.metaKey && exercises.length > 0) {
        setExercisesOpen((v) => !v);
      } else if (k === 'p' && !e.ctrlKey && !e.metaKey) {
        setPdfInitialScope('full');
        setPdfModalOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [errorMsg, exercises.length, loading, mode, notifyStatus, returnToPanMode]);

  // Listen for PWA beforeinstallprompt & standalone mode
  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((navigator as unknown as { standalone?: boolean }).standalone);
    setIsInstalledApp(standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(
        e as unknown as {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
        }
      );
    };
    const onAppInstalled = () => {
      setIsInstalledApp(true);
      setInstallPrompt(null);
      notifyStatus('LessCAD instalada como aplicación');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [notifyStatus]);

  // Sync browser fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      onFullscreenChange?.(fs);
      setTimeout(() => lessCadEngine.resize(), 80);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [onFullscreenChange]);

  const handleInstallApp = async () => {
    setMoreMenuOpen(false);
    if (installPrompt) {
      try {
        await installPrompt.prompt();
        const choice = await installPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setInstallPrompt(null);
          notifyStatus('Instalando LessCAD…');
        }
      } catch {
        setInstallHelpOpen(true);
      }
      return;
    }
    setInstallHelpOpen(true);
  };

  const handleToggleTheme = () => {
    const next: CadTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    saveTheme(next);
    lessCadEngine.applyTheme(next);
    setMoreMenuOpen(false);
    notifyStatus(next === 'light' ? 'Tema papel albanene' : 'Tema mesa nocturna');
  };

  const handleToggleFullscreen = async () => {
    setMoreMenuOpen(false);
    try {
      if (!document.fullscreenElement && rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        const next = !isFullscreen;
        setIsFullscreen(next);
        onFullscreenChange?.(next);
      }
    } catch {
      const next = !isFullscreen;
      setIsFullscreen(next);
      onFullscreenChange?.(next);
    }
  };

  const handleSwitchLayout = async (layout: CadLayoutInfo) => {
    setActiveExerciseId(null);
    returnToPanMode();
    await lessCadEngine.switchLayout(layout.blockTableRecordId);
    setActiveLayoutBtrId(layout.blockTableRecordId);
    notifyStatus(`Presentación: ${layout.name}`);
    if (tourOpen && activeTourStep === 'layouts') {
      triggerTourAction('layouts');
    }
  };

  const handleSelectExercise = (exercise: ExerciseSheet) => {
    if (activePdfProject) {
      setActiveExerciseId(exercise.id);
      setPdfFocusedSheetId(exercise.id);
      notifyStatus(`#${String(exercise.index).padStart(2, '0')} · ${exercise.code}`);
      return;
    }
    const modelLayout = layouts.find((l) => l.isModel);
    if (modelLayout) {
      setActiveLayoutBtrId(modelLayout.blockTableRecordId);
    }
    setActiveExerciseId(exercise.id);
    lessCadEngine.zoomToBox(exercise.bounds, 0.14);
    notifyStatus(`#${String(exercise.index).padStart(2, '0')} · ${exercise.code}`);
  };

  const handleResetView = () => {
    setActiveExerciseId(null);
    if (activePdfProject) {
      setPdfFocusedSheetId(null);
      setPdfZoomSignal((s) => s + 1);
      setMoreMenuOpen(false);
      notifyStatus('Vista ajustada al proyecto PDF');
      return;
    }
    lessCadEngine.resetView();
    setMoreMenuOpen(false);
    notifyStatus('Vista ajustada al plano');
    if (tourOpen && activeTourStep === 'reset') {
      triggerTourAction('reset');
    }
  };

  const handleGoBackView = () => {
    setMoreMenuOpen(false);
    if (lessCadEngine.goBackView()) {
      notifyStatus('Vista anterior restaurada');
    } else {
      notifyStatus('No hay vista anterior');
    }
  };

  const handleOpenLocalFile = async (file: File) => {
    setMoreMenuOpen(false);
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      setErrorMsg(null);
      const existing = pdfProjects.find(
        (p) => p.name === file.name && p.file?.size === file.size
      );
      if (existing) {
        setActiveProjectId(existing.id);
      } else {
        const newId = `pdf-${Date.now()}`;
        setPdfProjects((prev) => [
          ...prev,
          { id: newId, name: file.name, kind: 'pdf', file },
        ]);
        setActiveProjectId(newId);
      }
      return;
    }
    setActiveProjectId('dwg-main');
    setLoading(true);
    setErrorMsg(null);
    try {
      const result = await lessCadEngine.openLocalFile(file, (pct, stage) => {
        setLoadProgress({ pct, stage });
      });
      syncAfterDocumentLoad(result);
    } catch (err) {
      setErrorMsg(formatCadError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleToggleLayerVisibility = (layerName: string, nextOn: boolean) => {
    lessCadEngine.toggleLayerVisibility(layerName, nextOn);
    setLayers(lessCadEngine.getLayers());
    notifyStatus(`Capa "${layerName}" ${nextOn ? 'visible' : 'oculta'}`);
  };

  const handleToggleLayerLock = (layerName: string, nextLocked: boolean) => {
    lessCadEngine.toggleLayerLock(layerName, nextLocked);
    setLayers(lessCadEngine.getLayers());
  };

  const handleShowAllLayers = () => {
    lessCadEngine.setAllLayersOn();
    setLayers(lessCadEngine.getLayers());
    notifyStatus('Todas las capas visibles');
  };

  const selectMeasureTool = (tool: ActiveMeasureTool) => {
    setMeasureMenuOpen(false);
    setMoreMenuOpen(false);
    setDraftPoints([]);
    setHoverWorld(null);
    setActiveSnap(null);
    setActiveTool(tool);
    if (tool === 'pan') {
      lessCadEngine.setNavigationMode('pan');
    } else {
      lessCadEngine.setNavigationMode('pan');
      if (tourOpen && activeTourStep === 'measure') {
        triggerTourAction('measure');
      }
    }
  };

  const resolveSnappedPoint = (clientX: number, clientY: number): {
    world: WorldPoint2D;
    snap: SnapPoint | null;
  } | null => {
    const raw = lessCadEngine.screenToWorld(clientX, clientY);
    if (!raw) return null;
    if (!snapEnabled) return { world: raw, snap: null };
    const tol = lessCadEngine.getWorldToleranceForPixels(18);
    const snap = lessCadEngine.findNearestSnap(raw.x, raw.y, tol);
    return {
      world: snap ? { x: snap.x, y: snap.y } : raw,
      snap,
    };
  };

  const commitAreaPolygon = (pts: WorldPoint2D[]) => {
    if (pts.length < 3) return;
    const { area, perimeter } = computePolygonAreaAndPerimeter(pts);
    const rec: MeasurementRecord = {
      id: `m-${Date.now()}`,
      kind: 'area',
      points: pts,
      visible: true,
      label: `${formatAreaInUnit(area, insunits, areaUnit)} (P: ${formatLength(
        perimeter,
        insunits
      )})`,
      primaryValue: area,
      secondaryValue: perimeter,
      createdAt: Date.now(),
    };
    setMeasurements((prev) => [rec, ...prev]);
    if (tourOpen) tourTempMeasurementIdsRef.current.add(rec.id);
    setSelectedMeasurementId(rec.id);
    setDraftPoints([]);
    notifyStatus(`Área: ${formatAreaInUnit(area, insunits, areaUnit)}`);
    if (tourOpen && activeTourStep === 'measure') triggerTourAction('measure');
  };

  // Interactive Tool Layer (with -68px touch offset on mobile so finger never hides the point)
  const getEffectiveCoords = (e: React.PointerEvent<HTMLDivElement>) => {
    const isTouch = e.pointerType === 'touch';
    return {
      x: e.clientX,
      y: isTouch ? Math.max(40, e.clientY - 68) : e.clientY,
      isTouch,
    };
  };

  const handleToolPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y, isTouch } = getEffectiveCoords(e);
    const resolved = resolveSnappedPoint(x, y);
    if (!resolved) return;
    setHoverWorld(resolved.world);
    setActiveSnap(resolved.snap);
    if (isTouch) {
      setLoupeScreen({ x, y });
    }
  };

  const handleToolPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { x, y, isTouch } = getEffectiveCoords(e);
    const resolved = resolveSnappedPoint(x, y);
    if (!resolved) return;
    setHoverWorld(resolved.world);
    setActiveSnap(resolved.snap);
    if (isTouch) {
      setLoupeScreen({ x, y });
    } else {
      setLoupeScreen(null);
    }
  };

  const handleToolPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const { x, y } = getEffectiveCoords(e);
    setLoupeScreen(null);
    const resolved = resolveSnappedPoint(x, y);
    if (!resolved) return;
    const pt = resolved.world;

    if (activeTool === 'distance') {
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
      } else {
        const p1 = draftPoints[0];
        const { distance, dx, dy } = computeDistance(p1, pt);
        const rec: MeasurementRecord = {
          id: `m-${Date.now()}`,
          kind: 'distance',
          points: [p1, pt],
          visible: true,
          label: formatLength(distance, insunits),
          primaryValue: distance,
          deltaX: dx,
          deltaY: dy,
          createdAt: Date.now(),
        };
        setMeasurements((prev) => [rec, ...prev]);
        if (tourOpen) tourTempMeasurementIdsRef.current.add(rec.id);
        setSelectedMeasurementId(rec.id);
        setDraftPoints([]);
        notifyStatus(`Distancia: ${formatLength(distance, insunits)}`);
        if (tourOpen && activeTourStep === 'measure') triggerTourAction('measure');
      }
      return;
    }

    if (activeTool === 'area') {
      setDraftPoints((prev) => [...prev, pt]);
      return;
    }

    if (activeTool === 'angle') {
      if (draftPoints.length < 2) {
        setDraftPoints((prev) => [...prev, pt]);
      } else {
        const deg = computeAngleDegrees(draftPoints[0], draftPoints[1], pt);
        const rec: MeasurementRecord = {
          id: `m-${Date.now()}`,
          kind: 'angle',
          points: [draftPoints[0], draftPoints[1], pt],
          visible: true,
          label: `${deg.toFixed(2)}°`,
          primaryValue: deg,
          createdAt: Date.now(),
        };
        setMeasurements((prev) => [rec, ...prev]);
        setSelectedMeasurementId(rec.id);
        setDraftPoints([]);
        notifyStatus(`Ángulo: ${deg.toFixed(2)}°`);
      }
      return;
    }

    if (activeTool === 'radius') {
      const tol = lessCadEngine.getWorldToleranceForPixels(20);
      const circle = lessCadEngine.findNearestCircleOrArc(pt.x, pt.y, tol);
      if (!circle) {
        notifyStatus('Toca el borde de un círculo o arco');
        return;
      }
      const rec: MeasurementRecord = {
        id: `m-${Date.now()}`,
        kind: 'radius',
        points: [pt],
        center: { x: circle.cx, y: circle.cy },
        visible: true,
        radius: circle.r,
        primaryValue: circle.r,
        secondaryValue: circle.r * 2,
        label: `R ${formatLength(circle.r, insunits)} · Ø ${formatLength(circle.r * 2, insunits)}`,
        createdAt: Date.now(),
      };
      setMeasurements((prev) => [rec, ...prev]);
      setSelectedMeasurementId(rec.id);
      notifyStatus(rec.label);
      return;
    }

    if (activeTool === 'length') {
      const tol = lessCadEngine.getWorldToleranceForPixels(20);
      const ent = lessCadEngine.findNearestEntity(pt.x, pt.y, tol);
      if (!ent || ent.length === undefined) {
        notifyStatus('Toca una línea, arco o polilínea');
        return;
      }
      const rec: MeasurementRecord = {
        id: `m-${Date.now()}`,
        kind: 'length',
        points: [pt],
        visible: true,
        primaryValue: ent.length,
        label: `L: ${formatLength(ent.length, insunits)}`,
        createdAt: Date.now(),
      };
      setMeasurements((prev) => [rec, ...prev]);
      setSelectedMeasurementId(rec.id);
      notifyStatus(rec.label);
      return;
    }

    if (activeTool === 'coordinate') {
      const label = `X: ${pt.x.toFixed(2)} · Y: ${pt.y.toFixed(2)}`;
      const rec: MeasurementRecord = {
        id: `m-${Date.now()}`,
        kind: 'coordinate',
        points: [pt],
        visible: true,
        primaryValue: pt.x,
        secondaryValue: pt.y,
        label,
        createdAt: Date.now(),
      };
      setMeasurements((prev) => [rec, ...prev]);
      setSelectedMeasurementId(rec.id);
      notifyStatus(label);
      return;
    }

    if (activeTool === 'inspect') {
      const tol = lessCadEngine.getWorldToleranceForPixels(20);
      const ent = lessCadEngine.findNearestEntity(pt.x, pt.y, tol);
      if (!ent) {
        notifyStatus('Ninguna entidad en ese punto');
        return;
      }
      setInspectedEntities((prev) => {
        if (e.shiftKey) {
          const exists = prev.some((x) => x.id === ent.id);
          return exists ? prev.filter((x) => x.id !== ent.id) : [...prev, ent];
        }
        return [ent];
      });
    }
  };

  // Interactive Region Selection Overlay handlers
  const handleRegionPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragRect({
      startX: e.clientX,
      startY: e.clientY,
      endX: e.clientX,
      endY: e.clientY,
    });
  };

  const handleRegionPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRect) return;
    setDragRect((prev) =>
      prev ? { ...prev, endX: e.clientX, endY: e.clientY } : null
    );
  };

  const handleRegionPointerUp = () => {
    if (!dragRect) return;
    const width = Math.abs(dragRect.endX - dragRect.startX);
    const height = Math.abs(dragRect.endY - dragRect.startY);
    if (width >= 16 && height >= 16) {
      const p1 = lessCadEngine.screenToWorld(dragRect.startX, dragRect.startY);
      const p2 = lessCadEngine.screenToWorld(dragRect.endX, dragRect.endY);
      if (p1 && p2) {
        const box: WorldBox2D = {
          minX: Math.min(p1.x, p2.x),
          minY: Math.min(p1.y, p2.y),
          maxX: Math.max(p1.x, p2.x),
          maxY: Math.max(p1.y, p2.y),
        };
        setPendingRegionBox(box);
        setSavedRegionBox(box);
      }
    }
    setDragRect(null);
    setRegionSelecting(false);
  };

  const isDark = theme === 'dark';
  const surfaceClass = isDark
    ? 'bg-[#141820]/92 text-slate-100 border-white/12 shadow-[0_12px_32px_rgba(0,0,0,0.45)]'
    : 'bg-white/94 text-[#0B0F19] border-slate-900/12 shadow-[0_12px_32px_rgba(15,23,42,0.10)]';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const unitMeta = getUnitMeta(insunits);

  const projects: WorkspaceProjectItem[] = useMemo(
    () => [
      {
        id: 'dwg-main',
        name: stats?.fileName ?? DEFAULT_DWG_FILENAME,
        kind: 'dwg',
      },
      ...pdfProjects,
    ],
    [pdfProjects, stats?.fileName]
  );

  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const activePdfProject = activeProject?.kind === 'pdf' ? activeProject : null;
  const activeExercises = activePdfProject ? pdfSheets : exercises;

  const openCalcoForSheet = useCallback(
    (s: ExerciseSheet) => {
      if (activePdfProject) {
        const pg = pdfPages.find((p) => p.id === s.id);
        if (pg) {
          setCalcoScene(buildPdfCalcoScene(pg));
          onFullscreenChange?.(true);
        }
        return;
      }
      openCalcoWithBounds(`${s.code} · ${s.title}`, s.bounds, s.id);
    },
    [activePdfProject, onFullscreenChange, openCalcoWithBounds, pdfPages]
  );

  const displayTitle = (
    activeProject?.name ?? stats?.fileName ?? DEFAULT_DWG_FILENAME
  ).replace(/\.(dwg|dxf|pdf)$/i, '');

  return (
    <div
      ref={rootRef}
      className={`relative h-full w-full overflow-hidden select-none ${
        isDark ? 'bg-[#0E1116] text-slate-100' : 'bg-[#FAF9F6] text-[#0B0F19]'
      }`}
    >
      {/* Hidden File Input for importing DWG / DXF / PDF */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".dwg,.dxf,.pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleOpenLocalFile(file);
          e.currentTarget.value = '';
        }}
      />

      {/* Full-Viewport WebGL CAD Canvas Host (suspended when Modo Calco is active) */}
      <div
        ref={canvasHostRef}
        data-testid="lesscad-canvas-host"
        style={calcoScene ? { visibility: 'hidden', pointerEvents: 'none' } : undefined}
        onWheel={() => {
          if (tourOpen && activeTourStep === 'zoom') {
            triggerTourAction('zoom');
          }
        }}
        onTouchMove={(e) => {
          if (tourOpen && activeTourStep === 'zoom' && e.touches.length >= 2) {
            triggerTourAction('zoom');
          }
        }}
        onPointerDown={(e) => {
          const tg = tapGestureRef.current;
          tg.pointers.add(e.pointerId);
          if (tg.pointers.size > 1) {
            tg.hadMultiTouch = true;
          } else {
            tg.x = e.clientX;
            tg.y = e.clientY;
            tg.t = performance.now();
            tg.hadMultiTouch = false;
          }
          if (tourOpen && activeTourStep === 'pan' && activeTool === 'pan') {
            tourPanStartRef.current = { x: e.clientX, y: e.clientY };
          }
        }}
        onPointerMove={(e) => {
          if (activeTool !== 'pan' || regionSelecting || loading || errorMsg || e.pointerType === 'touch') {
            return;
          }
          const hit = findSheetAtClientPoint(e.clientX, e.clientY);
          setHoveredSheet(hit);
          if (hit) {
            const p1 = lessCadEngine.worldToScreen(hit.bounds.minX, hit.bounds.maxY);
            const p2 = lessCadEngine.worldToScreen(hit.bounds.maxX, hit.bounds.minY);
            if (p1 && p2) {
              setHoveredRect({
                x: Math.min(p1.x, p2.x),
                y: Math.min(p1.y, p2.y),
                w: Math.abs(p2.x - p1.x),
                h: Math.abs(p2.y - p1.y),
              });
            }
          } else {
            setHoveredRect(null);
          }
        }}
        onPointerLeave={() => {
          setHoveredSheet(null);
          setHoveredRect(null);
        }}
        onPointerCancel={(e) => {
          tapGestureRef.current.pointers.delete(e.pointerId);
          if (tapGestureRef.current.pointers.size === 0) {
            tapGestureRef.current.hadMultiTouch = false;
          }
        }}
        onPointerUp={(e) => {
          const tg = tapGestureRef.current;
          tg.pointers.delete(e.pointerId);
          const dist = Math.hypot(e.clientX - tg.x, e.clientY - tg.y);
          const dt = performance.now() - tg.t;

          if (tourOpen && activeTourStep === 'pan' && tourPanStartRef.current) {
            const tourDist = Math.hypot(
              e.clientX - tourPanStartRef.current.x,
              e.clientY - tourPanStartRef.current.y
            );
            tourPanStartRef.current = null;
            if (tourDist >= 24) {
              triggerTourAction('pan');
            }
          }

          const maxTapDist = e.pointerType === 'touch' ? 16 : 8;
          if (
            !tg.hadMultiTouch &&
            tg.pointers.size === 0 &&
            dist < maxTapDist &&
            dt < 450 &&
            activeTool === 'pan' &&
            !regionSelecting &&
            !loading &&
            !errorMsg &&
            !tourOpen &&
            (e.button === 0 || e.pointerType === 'touch')
          ) {
            const hit = findSheetAtClientPoint(e.clientX, e.clientY);
            if (hit) {
              setActiveExerciseId(hit.id);
              setContextSheet(hit);
              setContextAnchor({ x: e.clientX, y: e.clientY });
            } else {
              setContextSheet(null);
              setContextAnchor(null);
            }
          }
        }}
        onDoubleClick={(e) => {
          if (activeTool !== 'pan' || regionSelecting || loading || errorMsg) return;
          const hit = findSheetAtClientPoint(e.clientX, e.clientY);
          if (hit) {
            setContextSheet(null);
            setActiveExerciseId(hit.id);
            lessCadEngine.zoomToBox(hit.bounds, 0.14);
            notifyStatus(`${hit.code} abierta`);
          }
        }}
        className="absolute inset-0 h-full w-full touch-none"
      />

      {/* Subtle Interactive Sheet Hover Outline */}
      {hoveredSheet && hoveredRect && hoveredRect.w > 18 && hoveredRect.h > 14 && !calcoScene && (
        <div
          style={{
            left: hoveredRect.x,
            top: hoveredRect.y,
            width: hoveredRect.w,
            height: hoveredRect.h,
          }}
          className="pointer-events-none fixed z-10 rounded-sm border-2 border-blue-500/65 bg-blue-500/[0.04] transition-all duration-75"
        >
          <span className="absolute -top-6 left-0 rounded-md bg-blue-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white shadow">
            {hoveredSheet.code}
          </span>
        </div>
      )}

      {/* Synchronized Vector SVG Overlay for Real Measurements & OSnap */}
      {!loading && !errorMsg && (
        <MeasurementOverlay
          theme={theme}
          activeTool={activeTool}
          measurements={measurements}
          draftPoints={draftPoints}
          hoverWorld={hoverWorld}
          activeSnap={activeSnap}
          areaUnit={areaUnit}
          insunits={insunits}
          selectedMeasurementId={selectedMeasurementId}
          onSelectMeasurement={(id) => {
            setSelectedMeasurementId(id);
            setMeasurementsOpen(true);
          }}
        />
      )}

      {/* Interactive Capture Layer when a Point/Measure/Inspect Tool is Active */}
      {activeTool !== 'pan' && !regionSelecting && !loading && !errorMsg && (
        <div
          onPointerDown={handleToolPointerDown}
          onPointerMove={handleToolPointerMove}
          onPointerUp={handleToolPointerUp}
          onPointerCancel={() => {
            setLoupeScreen(null);
            setHoverWorld(null);
            setActiveSnap(null);
          }}
          className="fixed inset-0 z-25 cursor-crosshair touch-none"
        />
      )}

      {/* Mobile Touch Precision Loupe (appears above finger while placing measurement points) */}
      {loupeScreen && hoverWorld && activeTool !== 'pan' && (
        <div
          className={`pointer-events-none fixed z-40 -translate-x-1/2 rounded-xl border px-3 py-1.5 font-mono-tabular text-[11px] font-bold shadow-xl backdrop-blur-md ${surfaceClass}`}
          style={{
            left: Math.max(84, Math.min(window.innerWidth - 84, loupeScreen.x)),
            top: Math.max(76, loupeScreen.y - 78),
          }}
        >
          <span>
            X: {hoverWorld.x.toFixed(1)} · Y: {hoverWorld.y.toFixed(1)}
          </span>
          {activeSnap && (
            <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] text-emerald-500 uppercase">
              {activeSnap.kind}
            </span>
          )}
        </div>
      )}

      {/* Contextual Active Tool Guidance Bar (with obvious Cancel / Return to Pan button) */}
      {activeTool !== 'pan' && !regionSelecting && !loading && !errorMsg && (
        <div className="pointer-events-none fixed top-[calc(max(8px,env(safe-area-inset-top))+102px)] inset-x-0 z-30 flex justify-center px-3 lg:top-[116px]">
          <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-2xl border border-blue-500/30 bg-[#0B0F19]/95 px-3 py-1.5 text-xs font-medium text-white shadow-xl backdrop-blur-md">
            <Crosshair className="h-3.5 w-3.5 shrink-0 text-teal-400" />
            <span className="truncate">{TOOL_GUIDANCE[activeTool]}</span>

            {activeTool === 'area' && draftPoints.length >= 3 && (
              <button
                type="button"
                onClick={() => commitAreaPolygon(draftPoints)}
                className="tactile-btn inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg bg-teal-600 px-2.5 text-[11px] font-bold text-white"
              >
                <Check className="h-3.5 w-3.5" />
                Cerrar
              </button>
            )}

            <button
              type="button"
              onClick={() => setSnapEnabled((v) => !v)}
              title="Activar/desactivar Object Snap"
              className={`tactile-btn inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold ${
                snapEnabled
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-white/10 text-slate-300'
              }`}
            >
              <Magnet className="h-3 w-3" />
              <span className="hidden sm:inline">Snap</span>
            </button>

            <button
              type="button"
              data-tour="back-to-pan-btn"
              onClick={returnToPanMode}
              className="tactile-btn inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg bg-white/15 px-2.5 text-[11px] font-bold hover:bg-white/25"
            >
              <X className="h-3.5 w-3.5" />
              <span>Navegar</span>
            </button>
          </div>
        </div>
      )}

      {/* Floating Top Architectural Context Bar (Single slim 44px row + lightweight chips below on mobile; 1 unified pill on lg+) */}
      <div
        className={`pointer-events-none fixed inset-x-0 z-30 flex flex-col items-stretch gap-1.5 px-2.5 md:items-center md:px-5 ${
          isFullscreen
            ? 'top-[max(8px,env(safe-area-inset-top))]'
            : 'top-[max(8px,env(safe-area-inset-top))] md:top-[64px]'
        }`}
      >
        {/* Main 44px Top Row (on mobile sits cleanly beside the 72px hamburger button) */}
        <div
          className={`flex items-center gap-1.5 lg:w-auto lg:justify-center ${
            isFullscreen ? '' : 'pl-[78px] md:pl-0'
          }`}
        >
          <div
            className={`pointer-events-auto flex h-[44px] w-full items-center gap-1 rounded-2xl border px-1.5 backdrop-blur-md lg:h-auto lg:w-auto lg:gap-2 lg:px-2.5 lg:py-1.5 ${surfaceClass}`}
          >
            {/* Project Selector */}
            <button
              type="button"
              data-tour="project-selector"
              onClick={() => {
                const now = Date.now();
                if (now - easterTapRef.current.last < 650) {
                  easterTapRef.current.count += 1;
                } else {
                  easterTapRef.current.count = 1;
                }
                easterTapRef.current.last = now;
                if (easterTapRef.current.count >= 5) {
                  easterTapRef.current.count = 0;
                  notifyStatus('Hecho con cariño para ti, arquitecta.');
                }

                setLayoutMenuOpen(false);
                setProjectSheetOpen(true);
                if (tourOpen && activeTourStep === 'project') {
                  triggerTourAction('project');
                }
              }}
              title="Cambiar o importar proyecto DWG/DXF"
              className="tactile-btn inline-flex h-[34px] min-w-0 flex-1 items-center justify-between gap-1 rounded-xl bg-current/6 px-2 text-left text-[11px] font-bold hover:bg-current/10 lg:flex-initial lg:max-w-[210px] lg:px-2.5"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span className="truncate">{displayTitle}</span>
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-65" />
            </button>

            {/* Desktop Layout / Presentation Switcher (DWG only) */}
            {!activePdfProject && layouts.length > 0 && (
              <div
                data-tour="layout-selector"
                className="no-scrollbar hidden items-center gap-0.5 overflow-x-auto rounded-xl bg-current/6 p-0.5 lg:flex"
              >
                {layouts.map((lay) => {
                  const active = lay.blockTableRecordId === activeLayoutBtrId;
                  return (
                    <button
                      key={lay.id}
                      type="button"
                      onClick={() => handleSwitchLayout(lay)}
                      className={`tactile-btn min-h-[34px] shrink-0 rounded-[10px] px-2.5 text-[11px] font-semibold whitespace-nowrap ${
                        active
                          ? isDark
                            ? 'bg-white text-[#0B0F19] shadow-sm'
                            : 'bg-[#0B0F19] text-white shadow-sm'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                    >
                      {lay.name}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Desktop Exercises Button */}
            {activeExercises.length > 0 && (
              <button
                type="button"
                data-tour="exercises-btn"
                onClick={() => {
                  setLayoutMenuOpen(false);
                  setExercisesOpen(true);
                  if (tourOpen && activeTourStep === 'exercises') {
                    triggerTourAction('exercises');
                  }
                }}
                title="Explorar y filtrar láminas y ejercicios (E)"
                className="tactile-btn hidden min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border border-current/12 px-2.5 text-[11px] font-semibold hover:bg-current/6 lg:inline-flex"
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span>Ejercicios</span>
                <span className="font-mono-tabular rounded-md bg-blue-600/12 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">
                  {activeExercises.length}
                </span>
              </button>
            )}

            {/* View / Edit Mode Toggle */}
            <div className="flex shrink-0 items-center rounded-xl bg-current/6 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setMode('view');
                  lessCadEngine.cancelActiveCommand();
                  returnToPanMode();
                }}
                className={`tactile-btn min-h-[30px] rounded-[9px] px-2 text-[11px] font-semibold lg:min-h-[34px] lg:px-2.5 ${
                  mode === 'view'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'opacity-75 hover:opacity-100'
                }`}
              >
                Ver
              </button>
              <button
                type="button"
                onClick={() => {
                  returnToPanMode();
                  setMode('edit');
                }}
                className={`tactile-btn inline-flex min-h-[30px] items-center gap-1 rounded-[9px] px-2 text-[11px] font-semibold lg:min-h-[34px] lg:px-2.5 ${
                  mode === 'edit'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'opacity-75 hover:opacity-100'
                }`}
              >
                <Pencil className="h-3 w-3" />
                <span className="hidden sm:inline">Editar</span>
              </button>
            </div>
          </div>
        </div>

        {/* Mobile/Tablet Lightweight Floating Chips (No heavy outer box!) */}
        <div className="flex items-center justify-center gap-1.5 lg:hidden">
          {!activePdfProject && layouts.length > 0 && (
            <div className="pointer-events-auto relative">
              <button
                type="button"
                data-tour="layout-selector"
                onClick={() => {
                  setLayoutMenuOpen((v) => !v);
                  if (tourOpen && activeTourStep === 'layouts') {
                    triggerTourAction('layouts');
                  }
                }}
                aria-label="Cambiar de plano o presentación"
                className={`tactile-btn inline-flex h-[34px] items-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold backdrop-blur-md ${surfaceClass}`}
              >
                <span className={`text-[10px] font-bold uppercase ${mutedText}`}>
                  Vista:
                </span>
                <span className="max-w-[96px] truncate font-bold">
                  {layouts.find((l) => l.blockTableRecordId === activeLayoutBtrId)?.name ?? 'Model'}
                </span>
                <ChevronDown className="h-3 w-3 opacity-65" />
              </button>

              {layoutMenuOpen && (
                <div
                  className={`absolute top-full left-0 z-50 mt-1.5 min-w-[220px] rounded-2xl border p-2 shadow-2xl backdrop-blur-md ${surfaceClass}`}
                >
                  <p className={`px-2 pb-1.5 text-[10px] font-bold tracking-wider uppercase ${mutedText}`}>
                    Cambiar plano / presentación
                  </p>
                  {layouts.map((lay) => {
                    const active = lay.blockTableRecordId === activeLayoutBtrId;
                    return (
                      <button
                        key={lay.id}
                        type="button"
                        onClick={() => {
                          setLayoutMenuOpen(false);
                          handleSwitchLayout(lay);
                        }}
                        className={`tactile-btn flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-semibold ${
                          active ? 'bg-blue-600 text-white' : 'hover:bg-current/8'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="block truncate">{lay.name}</span>
                          <span className={`block text-[10px] font-normal ${active ? 'text-blue-100' : mutedText}`}>
                            {lay.isModel ? 'Plano completo' : 'Hoja de presentación'}
                          </span>
                        </div>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeExercises.length > 0 && (
            <button
              type="button"
              data-tour="exercises-btn"
              onClick={() => {
                setLayoutMenuOpen(false);
                setExercisesOpen(true);
                if (tourOpen && activeTourStep === 'exercises') {
                  triggerTourAction('exercises');
                }
              }}
              className={`pointer-events-auto tactile-btn inline-flex h-[34px] items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold backdrop-blur-md ${surfaceClass}`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-600" />
              <span>Ejercicios</span>
              <span className="font-mono-tabular rounded-md bg-blue-600/12 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">
                {activeExercises.length}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Desktop Live Coordinate & Unit Indicator */}
      {!loading && !errorMsg && (
        <div
          className={`pointer-events-none fixed bottom-4 left-4 z-20 hidden items-center gap-2 rounded-xl border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold backdrop-blur-md lg:flex ${surfaceClass}`}
        >
          <span>{activeTool === 'pan' ? 'NAVEGAR' : activeTool.toUpperCase()}</span>
          <span className="opacity-30">|</span>
          <span>UDS: {unitMeta.short}</span>
          {hoverWorld && (
            <>
              <span className="opacity-30">|</span>
              <span>
                {hoverWorld.x.toFixed(1)}, {hoverWorld.y.toFixed(1)}
              </span>
            </>
          )}
        </div>
      )}

      {/* Entity Inspector Floating Card */}
      {!loading && !errorMsg && (
        <EntityInspectorBar
          theme={theme}
          entities={inspectedEntities}
          insunits={insunits}
          areaUnit={areaUnit}
          onClear={() => setInspectedEntities([])}
          onCopySummary={(txt) => {
            navigator.clipboard?.writeText(txt);
            notifyStatus('Propiedades copiadas');
          }}
        />
      )}

      {/* Edit Mode Palette */}
      {mode === 'edit' && !loading && !errorMsg && (
        <EditPalette
          theme={theme}
          activePrompt={activePrompt}
          onRunCommand={(cmd) => lessCadEngine.runCommand(cmd)}
          onCancelCommand={() => lessCadEngine.cancelActiveCommand()}
        />
      )}

      {/* Region Selection Interactive Overlay */}
      {regionSelecting && (
        <div
          onPointerDown={handleRegionPointerDown}
          onPointerMove={handleRegionPointerMove}
          onPointerUp={handleRegionPointerUp}
          className="fixed inset-0 z-40 cursor-crosshair touch-none bg-black/10"
        >
          <div className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+116px)] left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-2xl bg-[#0B0F19] px-4 py-2 text-xs font-semibold text-white shadow-xl">
            <span>Arrastra un rectángulo sobre el plano</span>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                setRegionSelecting(false);
                setDragRect(null);
              }}
              className="pointer-events-auto rounded-lg bg-white/15 px-2.5 py-1 text-[11px] hover:bg-white/25"
            >
              Cancelar
            </button>
          </div>

          {dragRect && (
            <div
              className="pointer-events-none fixed border-2 border-blue-500 bg-blue-500/15"
              style={{
                left: Math.min(dragRect.startX, dragRect.endX),
                top: Math.min(dragRect.startY, dragRect.endY),
                width: Math.abs(dragRect.endX - dragRect.startX),
                height: Math.abs(dragRect.endY - dragRect.startY),
              }}
            />
          )}
        </div>
      )}

      {/* Pending Region Action Pill */}
      {pendingRegionBox && (
        <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+76px)] left-1/2 z-40 flex -translate-x-1/2 items-center gap-1.5 rounded-2xl border border-blue-600/30 bg-[#0B0F19] p-1.5 text-white shadow-2xl">
          <button
            type="button"
            onClick={() => {
              lessCadEngine.zoomToBox(pendingRegionBox, 0.08);
              setPendingRegionBox(null);
              notifyStatus('Región ampliada');
            }}
            className="tactile-btn min-h-[40px] rounded-xl bg-blue-600 px-3.5 text-xs font-bold text-white"
          >
            Ampliar región
          </button>
          <button
            type="button"
            onClick={() => {
              openCalcoWithBounds('Región seleccionada', pendingRegionBox);
              setPendingRegionBox(null);
            }}
            className="tactile-btn min-h-[40px] rounded-xl bg-amber-500 px-3 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            Calcar
          </button>
          <button
            type="button"
            onClick={() => {
              setPdfInitialScope('region');
              setPdfModalOpen(true);
              setPendingRegionBox(null);
            }}
            className="tactile-btn min-h-[40px] rounded-xl bg-white/12 px-3.5 text-xs font-semibold hover:bg-white/20"
          >
            Exportar PDF
          </button>
          <button
            type="button"
            onClick={() => setPendingRegionBox(null)}
            aria-label="Cerrar acciones de región"
            className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Floating Bottom Ergonomic Action Dock */}
      {!loading && !errorMsg && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(12px,env(safe-area-inset-bottom))] z-30 flex justify-center px-3">
          <div className="relative flex flex-col items-center">
            {/* Measure & Inspect Submenu */}
            {measureMenuOpen && (
              <div
                className={`pointer-events-auto mb-2 grid max-w-[92vw] grid-cols-2 gap-1 rounded-2xl border p-1.5 backdrop-blur-md sm:grid-cols-4 ${surfaceClass}`}
              >
                {(
                  [
                    { id: 'distance', label: 'Distancia' },
                    { id: 'area', label: 'Área / Perím.' },
                    { id: 'angle', label: 'Ángulo' },
                    { id: 'radius', label: 'Radio / Ø' },
                    { id: 'length', label: 'Longitud' },
                    { id: 'coordinate', label: 'Coordenada' },
                    { id: 'inspect', label: 'Inspeccionar' },
                  ] as Array<{ id: ActiveMeasureTool; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectMeasureTool(item.id)}
                    className={`tactile-btn min-h-[40px] rounded-xl px-3 text-xs font-semibold ${
                      activeTool === item.id
                        ? 'bg-blue-600 text-white'
                        : 'hover:bg-current/8'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setMeasureMenuOpen(false);
                    setMeasurementsOpen(true);
                  }}
                  className="tactile-btn inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-current/12 px-3 text-xs font-semibold hover:bg-current/8"
                >
                  <History className="h-3.5 w-3.5" />
                  <span>Historial ({measurements.length})</span>
                </button>
              </div>
            )}

            {/* More Options Popover */}
            {moreMenuOpen && (
              <div
                className={`pointer-events-auto mb-2 grid min-w-[240px] grid-cols-1 gap-1 rounded-2xl border p-1.5 backdrop-blur-md ${surfaceClass}`}
              >
                <button
                  type="button"
                  onClick={handleGoBackView}
                  className="tactile-btn flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold hover:bg-current/8"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Vista anterior</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetView}
                  className="tactile-btn flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold hover:bg-current/8"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Restablecer vista</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleTheme}
                  className="tactile-btn flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold hover:bg-current/8"
                >
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  <span>{isDark ? 'Tema claro (Papel)' : 'Tema oscuro (Noche)'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  className="tactile-btn flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold hover:bg-current/8"
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" />
                  ) : (
                    <Maximize2 className="h-4 w-4" />
                  )}
                  <span>{isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="tactile-btn flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold hover:bg-current/8"
                >
                  <FolderOpen className="h-4 w-4" />
                  <span>Importar DWG / DXF / PDF…</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setShowIntro(true);
                  }}
                  className="tactile-btn flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold hover:bg-current/8"
                >
                  <Play className="h-4 w-4" />
                  <span>Ver secuencia de inicio</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setTourOpen(true);
                  }}
                  className="tactile-btn flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold hover:bg-current/8"
                >
                  <HelpCircle className="h-4 w-4" />
                  <span>Ver tutorial interactivo</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setDiagnosticsOpen(true);
                  }}
                  className="tactile-btn flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold hover:bg-current/8"
                >
                  <Activity className="h-4 w-4" />
                  <span>Diagnóstico técnico</span>
                </button>
                {!isInstalledApp && (
                  <button
                    type="button"
                    onClick={handleInstallApp}
                    className="tactile-btn flex min-h-[44px] items-center gap-2.5 rounded-xl bg-blue-600/10 px-3 text-xs font-bold text-blue-600 hover:bg-blue-600/20"
                  >
                    <Smartphone className="h-4 w-4" />
                    <span>Instalar aplicación</span>
                  </button>
                )}
              </div>
            )}

            <nav
              aria-label="Herramientas principales de LessCAD"
              className={`pointer-events-auto flex max-w-[96vw] items-center gap-0.5 rounded-2xl border p-1 backdrop-blur-md sm:gap-1 ${surfaceClass}`}
            >
              <button
                type="button"
                onClick={handleGoBackView}
                title="Regresar a la vista anterior"
                aria-label="Regresar a la vista anterior"
                className="tactile-btn flex min-h-[44px] min-w-[40px] items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold hover:bg-current/8 sm:min-w-[44px] sm:px-2.5"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" />
                <span className="hidden md:inline">Volver</span>
              </button>

              <button
                type="button"
                data-tour="reset-btn"
                onClick={handleResetView}
                title="Restaurar y ajustar todo el plano (Z)"
                aria-label="Restaurar vista del plano"
                className="tactile-btn flex min-h-[44px] min-w-[40px] items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold hover:bg-current/8 sm:min-w-[44px] sm:px-2.5"
              >
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Restaurar</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setMeasureMenuOpen(false);
                  setRegionSelecting(true);
                }}
                title="Seleccionar región para ampliar o exportar"
                aria-label="Seleccionar región"
                className={`tactile-btn flex min-h-[44px] min-w-[40px] items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold sm:min-w-[44px] sm:px-2.5 ${
                  regionSelecting ? 'bg-blue-600 text-white' : 'hover:bg-current/8'
                }`}
              >
                <Crop className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Región</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setMeasureMenuOpen(false);
                  setLayers(lessCadEngine.getLayers());
                  setLayersOpen(true);
                }}
                title="Control de capas (L)"
                aria-label="Capas"
                className="tactile-btn flex min-h-[44px] min-w-[40px] items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold hover:bg-current/8 sm:min-w-[44px] sm:px-2.5"
              >
                <Layers className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Capas</span>
              </button>

              <button
                type="button"
                data-tour="measure-btn"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setMeasureMenuOpen((v) => !v);
                }}
                title="Medir e inspeccionar entidades"
                aria-label="Medir"
                className={`tactile-btn flex min-h-[44px] min-w-[40px] items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold sm:min-w-[44px] sm:px-2.5 ${
                  measureMenuOpen || activeTool !== 'pan'
                    ? 'bg-blue-600 text-white'
                    : 'hover:bg-current/8'
                }`}
              >
                {activeTool === 'inspect' ? (
                  <MousePointerClick className="h-4 w-4 shrink-0" />
                ) : (
                  <Ruler className="h-4 w-4 shrink-0" />
                )}
                <span className="hidden sm:inline">Medir</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setMeasureMenuOpen(false);
                  setVisionOpen(true);
                }}
                title="Buscar ejercicio con la cámara (LessCAD Vision)"
                aria-label="Buscar con cámara"
                className="tactile-btn flex min-h-[44px] min-w-[40px] items-center justify-center gap-1 rounded-xl border border-sky-500/35 bg-sky-500/12 px-2 text-xs font-bold text-sky-700 hover:bg-sky-500/20 sm:min-w-[44px] sm:px-2.5"
              >
                <Camera className="h-4 w-4 shrink-0" />
                <span className="hidden lg:inline">Buscar con cámara</span>
              </button>

              {activeExerciseId && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setMeasureMenuOpen(false);
                    const activeEx = exercises.find((e) => e.id === activeExerciseId);
                    if (activeEx) {
                      openCalcoWithBounds(`${activeEx.code} · ${activeEx.title}`, activeEx.bounds, activeEx.id);
                    }
                  }}
                  title="Calcar la lámina seleccionada"
                  className="tactile-btn flex min-h-[44px] min-w-[40px] items-center justify-center gap-1 rounded-xl border border-amber-500/35 bg-amber-500/12 px-2 text-xs font-bold text-amber-700 hover:bg-amber-500/20 sm:min-w-[44px] sm:px-2.5"
                >
                  <SunMedium className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">Calcar</span>
                </button>
              )}

              <button
                type="button"
                data-tour="export-btn"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setMeasureMenuOpen(false);
                  setPdfInitialScope('full');
                  setPdfInitialExercises([]);
                  setPdfModalOpen(true);
                }}
                title="Exportar plano (PDF / PNG) (P)"
                className="tactile-btn flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 sm:px-3"
              >
                <FileDown className="h-4 w-4 shrink-0" />
                <span>Exportar</span>
              </button>

              <button
                type="button"
                data-tour="more-btn"
                onClick={() => {
                  setMeasureMenuOpen(false);
                  setMoreMenuOpen((v) => !v);
                }}
                aria-label="Más opciones"
                className={`tactile-btn flex min-h-[44px] min-w-[40px] items-center justify-center rounded-xl hover:bg-current/8 sm:min-w-[44px] ${
                  moreMenuOpen ? 'bg-current/10' : ''
                }`}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </nav>
          </div>
        </div>
      )}

      {/* Architectural Status Feedback Pill */}
      <AnimatePresence>
        {statusPill && !loading && !showIntro && (
          <motion.div
            initial={{ opacity: 0, transform: 'translate3d(0, 8px, 0) scale(0.96)' }}
            animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0) scale(1)' }}
            exit={{ opacity: 0, transform: 'translate3d(0, 6px, 0) scale(0.96)' }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            className={`pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+74px)] left-1/2 z-30 -translate-x-1/2 rounded-xl border px-3 py-1.5 font-mono-tabular text-[11px] font-semibold backdrop-blur-md ${surfaceClass}`}
          >
            {statusPill}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Architectural Descriptive-Geometry Intro (first load per session) */}
      {showIntro && !errorMsg && (
        <LessCadIntro
          theme={theme}
          progressPct={loadProgress.pct}
          stageLabel={loadProgress.stage}
          isReady={!loading}
          onFinish={() => {
            try {
              sessionStorage.setItem('lesscad:intro-seen', '1');
            } catch {
              // Ignore
            }
            setShowIntro(false);
            if (!isTourCompleted()) {
              window.setTimeout(() => setTourOpen(true), 260);
            }
          }}
        />
      )}

      {/* Compact Loading Overlay (subsequent local file imports) */}
      {loading && !showIntro && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/25 p-4 backdrop-blur-xs">
          <div
            className={`w-full max-w-sm rounded-2xl border p-5 shadow-2xl ${surfaceClass}`}
          >
            <div className="flex items-center gap-3">
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-blue-600" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{DEFAULT_DWG_FILENAME}</p>
                <p className={`mt-0.5 text-xs ${mutedText}`}>{loadProgress.stage}</p>
              </div>
              <span className="font-mono-tabular text-xs font-bold">
                {loadProgress.pct}%
              </span>
            </div>
            <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-current/10">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-300"
                style={{ width: `${loadProgress.pct}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Error State (Never shows [object Object]) */}
      {errorMsg && !loading && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          <div
            className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${surfaceClass}`}
          >
            <h3 className="text-base font-bold text-rose-500">
              No se pudo abrir el plano
            </h3>
            <p className={`mt-2 text-xs leading-relaxed ${mutedText}`}>{errorMsg}</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="tactile-btn min-h-[42px] rounded-xl bg-blue-600 px-4 text-xs font-bold text-white"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="tactile-btn min-h-[42px] rounded-xl border border-current/15 px-4 text-xs font-semibold"
              >
                Abrir otro DWG/DXF/PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sheets & Modals */}
      <ExercisesSheet
        open={exercisesOpen}
        theme={theme}
        exercises={activeExercises}
        activeExerciseId={activeExerciseId}
        externalFilterQuery={visionFilterQuery}
        onClose={() => setExercisesOpen(false)}
        onOpenVision={() => setVisionOpen(true)}
        onSelectExercise={handleSelectExercise}
        onExportExercises={(ids) => {
          setExercisesOpen(false);
          setPdfInitialScope('exercises');
          setPdfInitialExercises(ids);
          setPdfModalOpen(true);
        }}
        onOpenInCalco={(ex) => openCalcoForSheet(ex)}
      />

      <LayersSheet
        open={layersOpen}
        theme={theme}
        layers={layers}
        onClose={() => setLayersOpen(false)}
        onToggleVisibility={handleToggleLayerVisibility}
        onToggleLock={handleToggleLayerLock}
        onShowAll={handleShowAllLayers}
      />

      <MeasurementsSheet
        open={measurementsOpen}
        theme={theme}
        measurements={measurements}
        areaUnit={areaUnit}
        insunits={insunits}
        onChangeAreaUnit={setAreaUnit}
        onClose={() => setMeasurementsOpen(false)}
        onFocus={(m) => {
          if (m.points.length === 0) return;
          const xs = m.points.map((p) => p.x);
          const ys = m.points.map((p) => p.y);
          const pad = 40;
          lessCadEngine.zoomToBox(
            {
              minX: Math.min(...xs) - pad,
              minY: Math.min(...ys) - pad,
              maxX: Math.max(...xs) + pad,
              maxY: Math.max(...ys) + pad,
            },
            0.25
          );
          setSelectedMeasurementId(m.id);
          setMeasurementsOpen(false);
        }}
        onToggleVisibility={(id) =>
          setMeasurements((prev) =>
            prev.map((m) => (m.id === id ? { ...m, visible: !m.visible } : m))
          )
        }
        onCopy={(m) => {
          navigator.clipboard?.writeText(m.label);
          notifyStatus('Medición copiada');
        }}
        onDelete={(id) =>
          setMeasurements((prev) => prev.filter((m) => m.id !== id))
        }
        onClearAll={() => {
          setMeasurements([]);
          notifyStatus('Mediciones limpiadas');
        }}
      />

      <PdfExportModal
        open={pdfModalOpen}
        theme={theme}
        fileName={stats?.fileName ?? DEFAULT_DWG_FILENAME}
        exercises={exercises}
        layouts={layouts}
        regionBox={savedRegionBox}
        measurements={measurements}
        initialScope={pdfInitialScope}
        initialExerciseIds={pdfInitialExercises}
        onClose={() => setPdfModalOpen(false)}
        onRequestSelectRegion={() => setRegionSelecting(true)}
      />
      <ProjectSheet
        open={projectSheetOpen}
        theme={theme}
        stats={stats}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={(id) => {
          setActiveProjectId(id);
          const chosen = projects.find((p) => p.id === id);
          if (chosen) notifyStatus(`Proyecto activo: ${chosen.name}`);
        }}
        onClose={() => setProjectSheetOpen(false)}
        onImportNewFile={() => fileInputRef.current?.click()}
      />

      <DiagnosticsModal
        open={diagnosticsOpen}
        theme={theme}
        onClose={() => setDiagnosticsOpen(false)}
        onProfileChanged={(p) => notifyStatus(`Perfil gráfico: ${p}`)}
      />

      {/* iOS / Browser Install Guide Modal (fallback when native prompt isn't exposed) */}
      <AnimatePresence>
        {installHelpOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4"
            onClick={() => setInstallHelpOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-label="Instalar LessCAD como aplicación"
              initial={{ opacity: 0, transform: 'translate3d(0, 20px, 0)' }}
              animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)' }}
              exit={{ opacity: 0, transform: 'translate3d(0, 16px, 0)' }}
              transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
              onClick={(e) => e.stopPropagation()}
              className={`w-full rounded-t-3xl border p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-sm sm:rounded-2xl ${surfaceClass}`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
                    <Smartphone className="h-4 w-4" />
                  </div>
                  <h3 className="text-sm font-bold">Instalar LessCAD</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setInstallHelpOpen(false)}
                  aria-label="Cerrar"
                  className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-current/8"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3.5 space-y-2.5 text-xs leading-relaxed">
                <p className={mutedText}>
                  Para abrir LessCAD directo desde tu pantalla de inicio como aplicación:
                </p>
                <div className="rounded-xl border border-current/10 bg-current/[0.03] p-3">
                  <p className="font-bold">En iPhone (Safari):</p>
                  <p className={`mt-0.5 ${mutedText}`}>
                    1. Toca el botón <strong>Compartir</strong> (cuadro con flecha ↑).<br />
                    2. Elige <strong>«Añadir a pantalla de inicio»</strong>.
                  </p>
                </div>
                <div className="rounded-xl border border-current/10 bg-current/[0.03] p-3">
                  <p className="font-bold">En Android (Chrome) o PC:</p>
                  <p className={`mt-0.5 ${mutedText}`}>
                    Abre el menú del navegador (⋮) y toca <strong>«Instalar aplicación»</strong> o <strong>«Añadir a pantalla de inicio»</strong>.
                  </p>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <InteractiveTour
        open={tourOpen && !loading && !showIntro && !errorMsg}
        theme={theme}
        completedActionSignal={tourSignal}
        onStepChange={(stepId) => setActiveTourStep(stepId)}
        onClose={() => {
          setTourOpen(false);
          // Clean up temporary measurements created during the interactive tour
          if (tourTempMeasurementIdsRef.current.size > 0) {
            const tempIds = tourTempMeasurementIdsRef.current;
            setMeasurements((prev) => prev.filter((m) => !tempIds.has(m.id)));
            tourTempMeasurementIdsRef.current.clear();
          }
          returnToPanMode();
        }}
      />
      <SheetContextMenu
        sheet={contextSheet}
        anchor={contextAnchor}
        theme={theme}
        exerciseGroup={
          contextSheet
            ? exerciseGroups.find((g) => g.sheets.some((s) => s.id === contextSheet.id)) ?? null
            : null
        }
        totalGroups={exerciseGroups.length}
        onClose={() => {
          setContextSheet(null);
          setContextAnchor(null);
        }}
        onOpenSheet={(s) => {
          setActiveExerciseId(s.id);
          if (activePdfProject) {
            setPdfFocusedSheetId(s.id);
          } else {
            lessCadEngine.zoomToBox(s.bounds, 0.14);
          }
          notifyStatus(`${s.code} · ${s.title}`);
        }}
        onZoomToSheet={(s) => {
          setActiveExerciseId(s.id);
          if (activePdfProject) {
            setPdfFocusedSheetId(s.id);
          } else {
            lessCadEngine.zoomToBox(s.bounds, 0.04);
          }
        }}
        onCalcar={(s) => {
          setActiveExerciseId(s.id);
          openCalcoForSheet(s);
        }}
        onExportPdf={(s) => {
          setPdfInitialScope('exercises');
          setPdfInitialExercises([s.id]);
          setPdfModalOpen(true);
        }}
        onOpenExerciseDrawer={() => setExercisesOpen(true)}
        onSelectSiblingSheet={(s) => {
          setActiveExerciseId(s.id);
          setContextSheet(s);
          lessCadEngine.zoomToBox(s.bounds, 0.14);
        }}
      />

      {/* Lazy-loaded LessCAD Vision Camera Scanner */}
      {visionOpen && (
        <Suspense fallback={null}>
          <LessCadVisionModal
            exercises={exercises}
            onClose={() => setVisionOpen(false)}
            onOpenSheet={(s) => {
              setActiveExerciseId(s.id);
              lessCadEngine.zoomToBox(s.bounds, 0.14);
              notifyStatus(`${s.code} · ${s.title}`);
            }}
            onCalcarSheet={(s) => {
              setActiveExerciseId(s.id);
              openCalcoWithBounds(`${s.code} · ${s.title}`, s.bounds, s.id);
            }}
            onExportPdfSheet={(s) => {
              setPdfInitialScope('exercises');
              setPdfInitialExercises([s.id]);
              setPdfModalOpen(true);
            }}
            onOpenExercises={() => setExercisesOpen(true)}
            onFilterByMatch={(q) => {
              setVisionFilterQuery(q);
              setExercisesOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* PDF Project Viewer (Continuous 2D CAD Sheet Grid inside LessCAD Workspace) */}
      {activePdfProject && !calcoScene && (
        <PdfProjectViewer
          projectKey={activePdfProject.id}
          file={activePdfProject.file}
          url={activePdfProject.url}
          theme={theme}
          focusedSheetId={pdfFocusedSheetId}
          zoomSignal={pdfZoomSignal}
          onSheetsLoaded={(sheets, pages) => {
            setPdfSheets(sheets);
            setPdfPages(pages);
          }}
          onSelectSheet={(sheet, _page, anchor) => {
            setActiveExerciseId(sheet.id);
            setContextSheet(sheet);
            setContextAnchor(anchor);
          }}
          onOpenCalcoPage={(page) => {
            setCalcoScene(buildPdfCalcoScene(page));
            onFullscreenChange?.(true);
          }}
          onStatus={notifyStatus}
        />
      )}

      {/* Modo Calco (Digital Light Table Fullscreen Overlay — Unified for DWG & PDF) */}
      {calcoScene && (
        <CalcoModeWorkspace
          scene={calcoScene}
          exercises={activeExercises}
          onSelectExerciseInCalco={(ex) => openCalcoForSheet(ex)}
          onExit={() => {
            setCalcoScene(null);
            onFullscreenChange?.(false);
            if (savedReturnViewRef.current) {
              const box = savedReturnViewRef.current;
              window.setTimeout(() => lessCadEngine.zoomToBox(box, 0, false), 60);
            }
          }}
        />
      )}
    </div>
  );
}
