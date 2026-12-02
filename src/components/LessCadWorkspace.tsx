import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Crop,
  FileDown,
  FolderOpen,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  MoreHorizontal,
  Pencil,
  Play,
  RotateCcw,
  Ruler,
  Scan,
  Sun,
  X,
} from 'lucide-react';
import {
  DEFAULT_DWG_FILENAME,
  getSavedTheme,
  saveTheme,
} from '../lesscad/cache';
import { formatCadError, lessCadEngine } from '../lesscad/engine';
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
import { EditPalette } from './lesscad/EditPalette';
import { ExercisesSheet } from './lesscad/ExercisesSheet';
import { LayersSheet } from './lesscad/LayersSheet';
import { LessCadIntro } from './lesscad/LessCadIntro';
import { PdfExportModal } from './lesscad/PdfExportModal';

interface LessCadWorkspaceProps {
  onFullscreenChange?: (isFullscreen: boolean) => void;
}

interface DragRect {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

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
    statusTimerRef.current = window.setTimeout(() => setStatusPill(null), 2100);
  }, []);

  const [stats, setStats] = useState<CadEngineStats | null>(null);
  const [layouts, setLayouts] = useState<CadLayoutInfo[]>([]);
  const [activeLayoutBtrId, setActiveLayoutBtrId] = useState<string>('');
  const [exercises, setExercises] = useState<ExerciseSheet[]>([]);
  const [activeExerciseId, setActiveExerciseId] = useState<string | null>(null);
  const [layers, setLayers] = useState<CadLayerSnapshot[]>([]);

  const [exercisesOpen, setExercisesOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [measureMenuOpen, setMeasureMenuOpen] = useState(false);

  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfInitialScope, setPdfInitialScope] = useState<PdfScope>('full');
  const [pdfInitialExercises, setPdfInitialExercises] = useState<string[]>([]);

  const [regionSelecting, setRegionSelecting] = useState(false);
  const [dragRect, setDragRect] = useState<DragRect | null>(null);
  const [pendingRegionBox, setPendingRegionBox] = useState<WorldBox2D | null>(null);
  const [savedRegionBox, setSavedRegionBox] = useState<WorldBox2D | null>(null);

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
      setActiveExerciseId(null);
      setSavedRegionBox(null);
      setPendingRegionBox(null);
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
        await lessCadEngine.init(host, theme);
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

  // Keep canvas sized on window/orientation resize & handle desktop shortcuts
  useEffect(() => {
    const onResize = () => lessCadEngine.resize();
    window.addEventListener('resize', onResize);

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key === 'Escape') {
        setRegionSelecting(false);
        setMoreMenuOpen(false);
        setMeasureMenuOpen(false);
        setPendingRegionBox(null);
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
  }, [errorMsg, exercises.length, loading, mode, notifyStatus]);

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
    await lessCadEngine.switchLayout(layout.blockTableRecordId);
    setActiveLayoutBtrId(layout.blockTableRecordId);
    notifyStatus(`Presentación: ${layout.name}`);
  };

  const handleSelectExercise = (exercise: ExerciseSheet) => {
    const modelLayout = layouts.find((l) => l.isModel);
    if (modelLayout) {
      setActiveLayoutBtrId(modelLayout.blockTableRecordId);
    }
    setActiveExerciseId(exercise.id);
    lessCadEngine.zoomToBox(exercise.bounds, 0.08);
    notifyStatus(`#${String(exercise.index).padStart(2, '0')} · ${exercise.code}`);
  };

  const handleResetView = () => {
    setActiveExerciseId(null);
    lessCadEngine.zoomToFit();
    setMoreMenuOpen(false);
    notifyStatus('Vista ajustada al plano');
  };

  const handleOpenLocalFile = async (file: File) => {
    setLoading(true);
    setErrorMsg(null);
    setMoreMenuOpen(false);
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

  const displayTitle = (stats?.fileName ?? DEFAULT_DWG_FILENAME).replace(/\.(dwg|dxf)$/i, '');

  return (
    <div
      ref={rootRef}
      className={`relative h-full w-full overflow-hidden select-none ${
        isDark ? 'bg-[#0E1116] text-slate-100' : 'bg-[#FAF9F6] text-[#0B0F19]'
      }`}
    >
      {/* Hidden File Input for importing future DWG/DXF */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".dwg,.dxf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleOpenLocalFile(file);
          e.currentTarget.value = '';
        }}
      />

      {/* Full-Viewport WebGL CAD Canvas Host */}
      <div
        ref={canvasHostRef}
        data-testid="lesscad-canvas-host"
        className="absolute inset-0 h-full w-full touch-none"
      />

      {/* Floating Top Architectural Context Bar */}
      <div
        className={`pointer-events-none fixed inset-x-0 z-30 flex justify-center px-2.5 sm:px-5 ${
          isFullscreen
            ? 'top-[max(8px,env(safe-area-inset-top))]'
            : 'top-[calc(max(8px,env(safe-area-inset-top))+54px)] sm:top-[64px]'
        }`}
      >
        <div
          className={`pointer-events-auto flex max-w-full items-center gap-1.5 rounded-2xl border px-2.5 py-1.5 backdrop-blur-md sm:gap-2.5 ${surfaceClass}`}
        >
          {/* File Name & Entity Count */}
          <div className="hidden min-w-0 items-center gap-2 pr-1 lg:flex">
            <span className="max-w-[180px] truncate text-xs font-bold tracking-tight">
              {displayTitle}
            </span>
            {stats && (
              <span
                className={`font-mono-tabular shrink-0 rounded-md bg-current/6 px-1.5 py-0.5 text-[10px] font-semibold ${mutedText}`}
              >
                {stats.modelEntityCount.toLocaleString('es-ES')} ent.
              </span>
            )}
          </div>

          {/* Layout / Presentation Switcher */}
          {layouts.length > 0 && (
            <div className="no-scrollbar flex max-w-[46vw] items-center gap-0.5 overflow-x-auto rounded-xl bg-current/6 p-0.5 sm:max-w-none">
              {layouts.map((lay) => {
                const active = lay.blockTableRecordId === activeLayoutBtrId;
                return (
                  <button
                    key={lay.id}
                    type="button"
                    onClick={() => handleSwitchLayout(lay)}
                    className={`tactile-btn min-h-[36px] shrink-0 rounded-[10px] px-2.5 text-[11px] font-semibold whitespace-nowrap ${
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

          {/* Individual Exercises Quick Access */}
          {exercises.length > 0 && (
            <button
              type="button"
              onClick={() => setExercisesOpen(true)}
              className="tactile-btn inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-current/12 px-2.5 text-[11px] font-semibold hover:bg-current/6"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-600" />
              <span>Ejercicios</span>
              <span className="font-mono-tabular rounded-md bg-blue-600/12 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">
                {exercises.length}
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
              }}
              className={`tactile-btn min-h-[36px] rounded-[10px] px-2.5 text-[11px] font-semibold ${
                mode === 'view'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'opacity-75 hover:opacity-100'
              }`}
            >
              Ver
            </button>
            <button
              type="button"
              onClick={() => setMode('edit')}
              className={`tactile-btn inline-flex min-h-[36px] items-center gap-1 rounded-[10px] px-2.5 text-[11px] font-semibold ${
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
              lessCadEngine.zoomToBox(pendingRegionBox, 0.04);
              setPendingRegionBox(null);
            }}
            className="tactile-btn min-h-[40px] rounded-xl bg-blue-600 px-3.5 text-xs font-bold text-white"
          >
            Ampliar región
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
            {/* Measure Submenu */}
            {measureMenuOpen && (
              <div
                className={`pointer-events-auto mb-2 flex items-center gap-1 rounded-2xl border p-1 backdrop-blur-md ${surfaceClass}`}
              >
                {[
                  { cmd: 'MEASUREDISTANCE', label: 'Distancia' },
                  { cmd: 'MEASUREAREA', label: 'Área' },
                  { cmd: 'MEASUREANGLE', label: 'Ángulo' },
                ].map((item) => (
                  <button
                    key={item.cmd}
                    type="button"
                    onClick={() => {
                      setMeasureMenuOpen(false);
                      lessCadEngine.runCommand(item.cmd);
                    }}
                    className="tactile-btn min-h-[40px] rounded-xl px-3 text-xs font-semibold hover:bg-current/8"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            {/* More Options Popover */}
            {moreMenuOpen && (
              <div
                className={`pointer-events-auto mb-2 grid min-w-[230px] grid-cols-1 gap-1 rounded-2xl border p-1.5 backdrop-blur-md ${surfaceClass}`}
              >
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
                  onClick={handleResetView}
                  className="tactile-btn flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold hover:bg-current/8"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Restablecer vista</span>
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
                  <span>Importar DWG / DXF…</span>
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
              </div>
            )}

            <nav
              aria-label="Herramientas principales de LessCAD"
              className={`pointer-events-auto flex items-center gap-1 rounded-2xl border p-1 backdrop-blur-md ${surfaceClass}`}
            >
              <button
                type="button"
                onClick={handleResetView}
                title="Ajustar plano a pantalla (Z)"
                className="tactile-btn flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold hover:bg-current/8"
              >
                <Scan className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Ajustar</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setMeasureMenuOpen(false);
                  setRegionSelecting(true);
                }}
                title="Seleccionar región para ampliar o exportar"
                className={`tactile-btn flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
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
                className="tactile-btn flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold hover:bg-current/8"
              >
                <Layers className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Capas</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setMeasureMenuOpen((v) => !v);
                }}
                title="Herramientas de medición"
                className={`tactile-btn flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                  measureMenuOpen ? 'bg-blue-600 text-white' : 'hover:bg-current/8'
                }`}
              >
                <Ruler className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Medir</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setMeasureMenuOpen(false);
                  setPdfInitialScope('full');
                  setPdfInitialExercises([]);
                  setPdfModalOpen(true);
                }}
                title="Exportar a PDF vectorial (P)"
                className="tactile-btn flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
              >
                <FileDown className="h-4 w-4 shrink-0" />
                <span>PDF</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMeasureMenuOpen(false);
                  setMoreMenuOpen((v) => !v);
                }}
                aria-label="Más opciones"
                className={`tactile-btn flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl hover:bg-current/8 ${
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

      {/* Cinematographic Descriptive-Geometry Intro (first load per session) */}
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
                Abrir otro DWG/DXF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sheets & Modals */}
      <ExercisesSheet
        open={exercisesOpen}
        theme={theme}
        exercises={exercises}
        activeExerciseId={activeExerciseId}
        onClose={() => setExercisesOpen(false)}
        onSelectExercise={handleSelectExercise}
        onExportExercises={(ids) => {
          setExercisesOpen(false);
          setPdfInitialScope('exercises');
          setPdfInitialExercises(ids);
          setPdfModalOpen(true);
        }}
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

      <PdfExportModal
        open={pdfModalOpen}
        theme={theme}
        fileName={stats?.fileName ?? DEFAULT_DWG_FILENAME}
        exercises={exercises}
        layouts={layouts}
        regionBox={savedRegionBox}
        initialScope={pdfInitialScope}
        initialExerciseIds={pdfInitialExercises}
        onClose={() => setPdfModalOpen(false)}
        onRequestSelectRegion={() => setRegionSelecting(true)}
      />
    </div>
  );
}
