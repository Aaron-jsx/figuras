import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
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
  Unlock,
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
import type { ExerciseSheet, WorldBox2D } from '../../lesscad/types';
import { CalcoTour, isCalcoTourDone } from './CalcoTour';

interface CalcoModeWorkspaceProps {
  scene: CalcoSceneData;
  exercises: ExerciseSheet[];
  onSelectExerciseInCalco: (ex: ExerciseSheet) => void;
  onExit: () => void;
}

const SCALE_PRESETS = [1, 2, 5, 10, 20, 25, 50, 100];

export function CalcoModeWorkspace({
  scene,
  exercises,
  onSelectExerciseInCalco,
  onExit,
}: CalcoModeWorkspaceProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Visual tracing settings
  const [lineWidthPx, setLineWidthPx] = useState(1.6);
  const [contrastPct, setContrastPct] = useState(100);
  const [flipX, setFlipX] = useState(false);

  // Transform state (world center, pxPerWorldUnit, rotationDeg)
  const [rotationDeg, setRotationDeg] = useState(0);
  const [center, setCenter] = useState<{ x: number; y: number }>(() => ({
    x: (scene.bounds.minX + scene.bounds.maxX) / 2,
    y: (scene.bounds.minY + scene.bounds.maxY) / 2,
  }));
  const [pxPerUnit, setPxPerUnit] = useState(1);
  const [activeScaleDenom, setActiveScaleDenom] = useState<number | null>(null);
  const [customScale, setCustomScale] = useState('15');

  // Physical screen calibration
  const [calibration, setCalibration] = useState<ScreenCalibration | null>(() =>
    loadCalibration()
  );
  const [tempPxPerCm, setTempPxPerCm] = useState<number>(
    () => loadCalibration()?.pxPerCm ?? 38
  );
  const calibrationStale = isCalibrationStale(calibration);

  // Staged tracing categories
  const [visibleCats, setVisibleCats] = useState<Record<CalcoCategory, boolean>>({
    principal: true,
    auxiliar: true,
    visibilidad: true,
    cotas: true,
    textos: true,
  });
  const [stagePreset, setStagePreset] = useState<CalcoStagePreset>('all');

  // Tile splitting for oversized drawings
  const [tilesEnabled, setTilesEnabled] = useState(false);
  const [activeTileIdx, setActiveTileIdx] = useState(0);

  // Panels & UI visibility / Locking
  const [activePanel, setActivePanel] = useState<
    null | 'style' | 'scale' | 'stages' | 'tiles' | 'exercises'
  >(null);
  const [isLocked, setIsLocked] = useState(false);
  const [controlsHidden, setControlsHidden] = useState(false);
  const [unlockProgress, setUnlockProgress] = useState(0);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [tourOpen, setTourOpen] = useState(() => !isCalcoTourDone());

  const inactivityTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{
    active: boolean;
    lastX: number;
    lastY: number;
    pinchDist: number | null;
  }>({ active: false, lastX: 0, lastY: 0, pinchDist: null });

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
        // Non-fatal if browser blocks auto-fullscreen
      }
    };

    const acquireWakeLock = async () => {
      try {
        const nav = navigator as unknown as {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock) {
          wakeLock = await nav.wakeLock.request('screen');
          if (!cancelled) setWakeLockActive(true);
        }
      } catch {
        if (!cancelled) setWakeLockActive(false);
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
      document.removeEventListener('visibilitychange', onVisibility);
      wakeLock?.release().catch(() => {});
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Fit scene initially when scene changes
  const resetToExactPosition = useCallback(
    (bounds: WorldBox2D = scene.bounds) => {
      const w = Math.max(1, window.innerWidth - 48);
      const h = Math.max(1, window.innerHeight - 96);
      const bw = Math.max(1, bounds.maxX - bounds.minX);
      const bh = Math.max(1, bounds.maxY - bounds.minY);
      const fitScale = Math.min(w / bw, h / bh) * 0.88;
      setCenter({
        x: (bounds.minX + bounds.maxX) / 2,
        y: (bounds.minY + bounds.maxY) / 2,
      });
      setPxPerUnit(fitScale);
      setRotationDeg(0);
      setActiveScaleDenom(null);
    },
    [scene.bounds]
  );

  useEffect(() => {
    resetToExactPosition(scene.bounds);
    setTilesEnabled(false);
    setActiveTileIdx(0);
  }, [scene, resetToExactPosition]);

  // Auto-hide controls after inactivity when unlocked
  const bumpInactivity = useCallback(() => {
    if (isLocked) return;
    setControlsHidden(false);
    if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
    inactivityTimerRef.current = window.setTimeout(() => {
      if (!activePanel && !tourOpen) {
        setControlsHidden(true);
      }
    }, 4500);
  }, [activePanel, isLocked, tourOpen]);

  useEffect(() => {
    bumpInactivity();
    return () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
    };
  }, [bumpInactivity]);

  // Compute tiles when enabled
  const tiles: CalcoTileRegion[] = useMemo(() => {
    if (!tilesEnabled) return [];
    const vpW = (window.innerWidth * 0.86) / Math.max(0.0001, pxPerUnit);
    const vpH = (window.innerHeight * 0.82) / Math.max(0.0001, pxPerUnit);
    return computeCalcoTiles(scene.bounds, vpW, vpH, 0.15);
  }, [tilesEnabled, scene.bounds, pxPerUnit]);

  const focusTile = (tile: CalcoTileRegion, idx: number) => {
    setActiveTileIdx(idx);
    setCenter({
      x: (tile.bounds.minX + tile.bounds.maxX) / 2,
      y: (tile.bounds.minY + tile.bounds.maxY) / 2,
    });
  };

  // Apply physical architectural scale
  const applyPhysicalScale = (denom: number) => {
    const pxCm = calibration?.pxPerCm ?? tempPxPerCm;
    const nextPxPerUnit = computePixelsPerDrawingUnit(pxCm, scene.insunits, denom);
    setPxPerUnit(nextPxPerUnit);
    setActiveScaleDenom(denom);
  };

  // Apply stage preset
  const applyStage = (preset: CalcoStagePreset) => {
    setStagePreset(preset);
    if (preset === 'step1') {
      setVisibleCats({
        principal: true,
        auxiliar: false,
        visibilidad: true,
        cotas: false,
        textos: false,
      });
    } else if (preset === 'step2') {
      setVisibleCats({
        principal: true,
        auxiliar: true,
        visibilidad: true,
        cotas: false,
        textos: false,
      });
    } else if (preset === 'step3') {
      setVisibleCats({
        principal: true,
        auxiliar: true,
        visibilidad: true,
        cotas: true,
        textos: true,
      });
    } else {
      setVisibleCats({
        principal: true,
        auxiliar: true,
        visibilidad: true,
        cotas: true,
        textos: true,
      });
    }
  };

  // High-speed pure white Canvas 2D Lightbox Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Pure white light-table background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate((rotationDeg * Math.PI) / 180);
      if (flipX) ctx.scale(-1, 1);

      const alpha = Math.max(0.1, Math.min(1, contrastPct / 100));
      ctx.strokeStyle = `rgba(0, 0, 0, ${alpha})`;
      ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const worldToLocalX = (wx: number) => (wx - center.x) * pxPerUnit;
      const worldToLocalY = (wy: number) => -(wy - center.y) * pxPerUnit;

      // Draw entities grouped by thickness
      ctx.lineWidth = lineWidthPx;
      ctx.beginPath();
      for (const d of scene.drawables) {
        if (!visibleCats[d.category]) continue;
        if (d.kind === 'line') {
          ctx.moveTo(worldToLocalX(d.x1), worldToLocalY(d.y1));
          ctx.lineTo(worldToLocalX(d.x2), worldToLocalY(d.y2));
        } else if (d.kind === 'polyline') {
          if (d.points.length < 2) continue;
          ctx.moveTo(worldToLocalX(d.points[0].x), worldToLocalY(d.points[0].y));
          for (let i = 1; i < d.points.length; i++) {
            ctx.lineTo(worldToLocalX(d.points[i].x), worldToLocalY(d.points[i].y));
          }
          if (d.closed) {
            ctx.lineTo(worldToLocalX(d.points[0].x), worldToLocalY(d.points[0].y));
          }
        }
      }
      ctx.stroke();

      // Circles & Arcs
      for (const d of scene.drawables) {
        if (!visibleCats[d.category]) continue;
        if (d.kind === 'circle') {
          const rPx = d.r * pxPerUnit;
          if (rPx < 0.4) continue;
          ctx.beginPath();
          ctx.arc(worldToLocalX(d.cx), worldToLocalY(d.cy), rPx, 0, Math.PI * 2);
          ctx.stroke();
        } else if (d.kind === 'arc') {
          const rPx = d.r * pxPerUnit;
          if (rPx < 0.4) continue;
          ctx.beginPath();
          ctx.arc(
            worldToLocalX(d.cx),
            worldToLocalY(d.cy),
            rPx,
            -d.endAngle,
            -d.startAngle
          );
          ctx.stroke();
        }
      }

      // Texts
      if (visibleCats.textos) {
        for (const d of scene.drawables) {
          if (d.kind !== 'text') continue;
          const fontPx = d.height * pxPerUnit;
          if (fontPx < 5) continue;
          ctx.save();
          ctx.translate(worldToLocalX(d.x), worldToLocalY(d.y));
          if (d.rotation) ctx.rotate(-d.rotation);
          ctx.font = `500 ${Math.min(72, fontPx)}px Archivo, sans-serif`;
          ctx.fillText(d.text, 0, 0);
          ctx.restore();
        }
      }

      // Tile registration crosshairs (+) when splitting large drawings
      if (tilesEnabled && tiles[activeTileIdx]) {
        const tb = tiles[activeTileIdx].bounds;
        const corners = [
          { x: tb.minX, y: tb.maxY },
          { x: tb.maxX, y: tb.maxY },
          { x: tb.minX, y: tb.minY },
          { x: tb.maxX, y: tb.minY },
        ];
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.75)';
        ctx.lineWidth = 1.5;
        for (const c of corners) {
          const sx = worldToLocalX(c.x);
          const sy = worldToLocalY(c.y);
          ctx.beginPath();
          ctx.moveTo(sx - 12, sy);
          ctx.lineTo(sx + 12, sy);
          ctx.moveTo(sx, sy - 12);
          ctx.lineTo(sx, sy + 12);
          ctx.stroke();
        }
      }

      ctx.restore();
    };

    render();
    window.addEventListener('resize', render);
    return () => window.removeEventListener('resize', render);
  }, [
    scene,
    center,
    pxPerUnit,
    rotationDeg,
    flipX,
    lineWidthPx,
    contrastPct,
    visibleCats,
    tilesEnabled,
    tiles,
    activeTileIdx,
  ]);

  // Pointer & Touch Pan/Zoom when UNLOCKED
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    bumpInactivity();
    if (isLocked) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current.active = true;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isLocked || !dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    // Rotate delta into unrotated world space
    const rad = (-rotationDeg * Math.PI) / 180;
    const rdx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const rdy = dx * Math.sin(rad) + dy * Math.cos(rad);
    const signX = flipX ? -1 : 1;

    setCenter((prev) => ({
      x: prev.x - (rdx * signX) / pxPerUnit,
      y: prev.y + rdy / pxPerUnit,
    }));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    bumpInactivity();
    if (isLocked) return;
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    setPxPerUnit((p) => Math.max(0.01, Math.min(200, p * factor)));
    setActiveScaleDenom(null);
  };

  // Hold-to-unlock gesture (prevents accidental unlocks while tracing on screen)
  const holdTimerRef = useRef<number | null>(null);
  const startHoldUnlock = () => {
    setUnlockProgress(0);
    const started = performance.now();
    const tick = () => {
      const pct = Math.min(100, ((performance.now() - started) / 600) * 100);
      setUnlockProgress(pct);
      if (pct >= 100) {
        setIsLocked(false);
        setControlsHidden(false);
        setUnlockProgress(0);
        return;
      }
      holdTimerRef.current = requestAnimationFrame(tick);
    };
    holdTimerRef.current = requestAnimationFrame(tick);
  };
  const cancelHoldUnlock = () => {
    if (holdTimerRef.current) cancelAnimationFrame(holdTimerRef.current);
    setUnlockProgress(0);
  };

  return (
    <div
      ref={rootRef}
      onPointerMove={bumpInactivity}
      className="fixed inset-0 z-50 overflow-hidden bg-white text-[#0B0F19] select-none"
    >
      {/* Pure White High-Contrast Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        className={`absolute inset-0 h-full w-full touch-none ${
          isLocked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Locked State: Discrete Hold-to-Unlock Pill in Top-Right */}
      {isLocked && (
        <div className="fixed top-[max(12px,env(safe-area-inset-top))] right-3 z-40 flex items-center gap-2">
          <button
            type="button"
            onPointerDown={startHoldUnlock}
            onPointerUp={cancelHoldUnlock}
            onPointerLeave={cancelHoldUnlock}
            onDoubleClick={() => {
              setIsLocked(false);
              setControlsHidden(false);
            }}
            className="relative overflow-hidden rounded-2xl border border-slate-900/15 bg-white/85 px-3.5 py-2 text-xs font-bold text-[#0B0F19] shadow-lg backdrop-blur-md"
          >
            <span
              className="absolute inset-y-0 left-0 bg-blue-600/20"
              style={{ width: `${unlockProgress}%` }}
            />
            <span className="relative flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-blue-600" />
              <span>Mantén para desbloquear</span>
            </span>
          </button>
        </div>
      )}

      {/* Auto-Hidden Controls Reveal Trigger */}
      {!isLocked && controlsHidden && (
        <button
          type="button"
          onClick={() => setControlsHidden(false)}
          className="fixed bottom-[max(14px,env(safe-area-inset-bottom))] left-1/2 z-40 -translate-x-1/2 rounded-full border border-slate-900/15 bg-white/90 px-4 py-2 text-xs font-bold shadow-lg backdrop-blur-md"
        >
          Mostrar controles de calco
        </button>
      )}

      {/* Top Bar (when unlocked & visible) */}
      {!isLocked && !controlsHidden && (
        <div className="pointer-events-none fixed inset-x-0 top-[max(10px,env(safe-area-inset-top))] z-30 flex items-center justify-between px-3 sm:px-5">
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-900/12 bg-white/94 px-3 py-1.5 shadow-lg backdrop-blur-md">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
            <span className="max-w-[160px] truncate text-xs font-extrabold sm:max-w-xs">
              Modo Calco · {scene.title}
            </span>
            {wakeLockActive && (
              <span className="hidden rounded-md bg-emerald-500/12 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-emerald-700 sm:inline">
                Pantalla activa
              </span>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTourOpen(true)}
              aria-label="Tutorial de Modo Calco"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-900/12 bg-white/94 shadow-md hover:bg-slate-50"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-900/12 bg-[#0B0F19] px-3.5 text-xs font-bold text-white shadow-md"
            >
              <X className="h-4 w-4" />
              <span>Salir</span>
            </button>
          </div>
        </div>
      )}

      {/* Active Sub-Panel (Style / Scale / Stages / Tiles / Exercises) */}
      {!isLocked && !controlsHidden && activePanel && (
        <div className="fixed bottom-[calc(max(14px,env(safe-area-inset-bottom))+64px)] left-1/2 z-40 w-[min(94vw,430px)] -translate-x-1/2 rounded-2xl border border-slate-900/12 bg-white/98 p-4 shadow-2xl backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-extrabold tracking-wide uppercase text-slate-600">
              {activePanel === 'style' && 'Línea, Contraste y Rotación'}
              {activePanel === 'scale' && 'Calibración y Escala Física'}
              {activePanel === 'stages' && 'Calco Inteligente por Etapas'}
              {activePanel === 'tiles' && 'Dividir Dibujo Grande (Mosaico)'}
              {activePanel === 'exercises' && 'Cambiar Ejercicio a Calcar'}
            </h3>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              className="rounded-lg p-1 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {activePanel === 'style' && (
            <div className="space-y-3 text-xs">
              <div>
                <div className="mb-1 flex justify-between font-semibold">
                  <span>Grosor de líneas</span>
                  <span className="font-mono-tabular">{lineWidthPx.toFixed(1)} px</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={5}
                  step={0.1}
                  value={lineWidthPx}
                  onChange={(e) => setLineWidthPx(Number(e.target.value))}
                  className="studio-range w-full"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between font-semibold">
                  <span>Intensidad / Contraste</span>
                  <span className="font-mono-tabular">{contrastPct}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={100}
                  step={5}
                  value={contrastPct}
                  onChange={(e) => setContrastPct(Number(e.target.value))}
                  className="studio-range w-full"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between font-semibold">
                  <span>Rotación libre</span>
                  <span className="font-mono-tabular">{rotationDeg}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={rotationDeg}
                  onChange={(e) => setRotationDeg(Number(e.target.value))}
                  className="studio-range w-full"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[0, 90, 180, -90].map((ang) => (
                    <button
                      key={ang}
                      type="button"
                      onClick={() => setRotationDeg(ang)}
                      className={`font-mono-tabular rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                        rotationDeg === ang
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-900/12'
                      }`}
                    >
                      {ang}°
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setFlipX((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                      flipX ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-900/12'
                    }`}
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                    <span>Espejo</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activePanel === 'scale' && (
            <div className="space-y-3 text-xs">
              {calibrationStale && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-50 p-2 text-[11px] text-amber-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Cambió la resolución o zoom del navegador. Vuelve a calibrar con tu regla.</span>
                </div>
              )}

              {/* Virtual Ruler Calibration */}
              <div className="rounded-xl border border-slate-900/10 bg-slate-50 p-2.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-bold">Regla de calibración (5 cm reales)</span>
                  <span className="font-mono-tabular text-[11px] text-slate-500">
                    {tempPxPerCm.toFixed(1)} px/cm
                  </span>
                </div>
                <div className="overflow-hidden py-1">
                  <div
                    className="relative h-7 border-b-2 border-l-2 border-r-2 border-slate-900 bg-white"
                    style={{ width: `${tempPxPerCm * 5}px`, maxWidth: '100%' }}
                  >
                    {[0, 1, 2, 3, 4, 5].map((cm) => (
                      <span
                        key={cm}
                        className="absolute bottom-0 h-3 border-l border-slate-900 font-mono-tabular text-[9px] font-bold"
                        style={{ left: `${cm * tempPxPerCm}px` }}
                      >
                        <span className="ml-0.5">{cm}</span>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="range"
                    min={24}
                    max={72}
                    step={0.5}
                    value={tempPxPerCm}
                    onChange={(e) => setTempPxPerCm(Number(e.target.value))}
                    className="studio-range flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const saved = saveCalibration(tempPxPerCm);
                      setCalibration(saved);
                    }}
                    className="rounded-lg bg-[#0B0F19] px-2.5 py-1.5 text-[11px] font-bold text-white"
                  >
                    Guardar
                  </button>
                </div>
              </div>

              {/* Architectural Scale Presets */}
              <div>
                <p className="mb-1.5 font-bold">Escalas arquitectónicas</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {SCALE_PRESETS.map((denom) => (
                    <button
                      key={denom}
                      type="button"
                      onClick={() => applyPhysicalScale(denom)}
                      className={`font-mono-tabular min-h-[34px] rounded-lg border text-[11px] font-bold ${
                        activeScaleDenom === denom
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-900/12 hover:bg-slate-50'
                      }`}
                    >
                      1:{denom}
                    </button>
                  ))}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <span className="font-mono-tabular font-semibold">1 :</span>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={customScale}
                    onChange={(e) => setCustomScale(e.target.value)}
                    className="w-20 rounded-lg border border-slate-900/15 px-2 py-1 font-mono-tabular text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = Number(customScale);
                      if (val > 0) applyPhysicalScale(val);
                    }}
                    className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white"
                  >
                    Aplicar escala
                  </button>
                </div>
              </div>
            </div>
          )}

          {activePanel === 'stages' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'step1', label: '1. Estructura principal' },
                    { id: 'step2', label: '2. + Auxiliares' },
                    { id: 'step3', label: '3. + Cotas y textos' },
                    { id: 'all', label: 'Todo visible' },
                  ] as Array<{ id: CalcoStagePreset; label: string }>
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => applyStage(st.id)}
                    className={`min-h-[36px] rounded-xl border px-2.5 text-left font-semibold ${
                      stagePreset === st.id
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-900/12 hover:bg-slate-50'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              <div className="space-y-1 border-t border-slate-900/10 pt-2">
                {(
                  [
                    { id: 'principal', label: 'Líneas principales' },
                    { id: 'auxiliar', label: 'Líneas auxiliares / proyectantes' },
                    { id: 'visibilidad', label: 'Visibilidad' },
                    { id: 'cotas', label: 'Cotas' },
                    { id: 'textos', label: 'Textos y anotaciones' },
                  ] as Array<{ id: CalcoCategory; label: string }>
                ).map((cat) => (
                  <label
                    key={cat.id}
                    className="flex min-h-[34px] cursor-pointer items-center justify-between rounded-lg px-2 hover:bg-slate-50"
                  >
                    <span className="font-medium">
                      {cat.label}{' '}
                      <span className="font-mono-tabular text-[10px] text-slate-400">
                        ({scene.categoryCounts[cat.id]})
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      checked={visibleCats[cat.id]}
                      onChange={() =>
                        setVisibleCats((p) => ({ ...p, [cat.id]: !p[cat.id] }))
                      }
                      className="h-4 w-4 accent-blue-600"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {activePanel === 'tiles' && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span>Dividir en regiones con 15% solapamiento</span>
                <button
                  type="button"
                  onClick={() => setTilesEnabled((v) => !v)}
                  className={`rounded-xl px-3 py-1.5 font-bold ${
                    tilesEnabled
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-900/15'
                  }`}
                >
                  {tilesEnabled ? 'Activado' : 'Activar'}
                </button>
              </div>
              {tilesEnabled && (
                <>
                  <p className="text-[11px] text-slate-500">
                    Alinea las cruces azules (+) al cambiar tu hoja de papel entre regiones:
                  </p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {tiles.map((t, i) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => focusTile(t, i)}
                        className={`font-mono-tabular min-h-[36px] rounded-xl border font-bold ${
                          activeTileIdx === i
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-900/12 hover:bg-slate-50'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {activePanel === 'exercises' && (
            <div className="cad-scroll max-h-56 space-y-1 overflow-y-auto pr-1">
              {exercises.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => {
                    onSelectExerciseInCalco(ex);
                    setActivePanel(null);
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-900/10 px-3 py-2 text-left text-xs hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <span className="font-mono-tabular text-[10px] font-bold text-blue-600">
                      #{String(ex.index).padStart(2, '0')} · {ex.code}
                    </span>
                    <p className="truncate font-semibold">{ex.title}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bottom Dock (when unlocked & visible) */}
      {!isLocked && !controlsHidden && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(12px,env(safe-area-inset-bottom))] z-30 flex justify-center px-3">
          <nav
            aria-label="Controles de Modo Calco"
            className="pointer-events-auto flex max-w-[96vw] items-center gap-1 overflow-x-auto rounded-2xl border border-slate-900/12 bg-white/95 p-1 shadow-xl backdrop-blur-md no-scrollbar"
          >
            <button
              type="button"
              data-calco-tour="source"
              onClick={() =>
                setActivePanel((p) => (p === 'exercises' ? null : 'exercises'))
              }
              className={`flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                activePanel === 'exercises' ? 'bg-blue-600 text-white' : 'hover:bg-slate-100'
              }`}
            >
              <BookOpen className="h-4 w-4" />
              <span className="hidden sm:inline">Ejercicio</span>
            </button>

            <button
              type="button"
              onClick={() => setActivePanel((p) => (p === 'style' ? null : 'style'))}
              className={`flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                activePanel === 'style' ? 'bg-blue-600 text-white' : 'hover:bg-slate-100'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">Línea/Giro</span>
            </button>

            <button
              type="button"
              data-calco-tour="scale"
              onClick={() => setActivePanel((p) => (p === 'scale' ? null : 'scale'))}
              className={`flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                activePanel === 'scale' ? 'bg-blue-600 text-white' : 'hover:bg-slate-100'
              }`}
            >
              <Ruler className="h-4 w-4" />
              <span className="hidden sm:inline">
                {activeScaleDenom ? `1:${activeScaleDenom}` : 'Escala'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActivePanel((p) => (p === 'stages' ? null : 'stages'))}
              className={`flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                activePanel === 'stages' ? 'bg-blue-600 text-white' : 'hover:bg-slate-100'
              }`}
            >
              <Layers className="h-4 w-4" />
              <span className="hidden sm:inline">Etapas</span>
            </button>

            <button
              type="button"
              onClick={() => setActivePanel((p) => (p === 'tiles' ? null : 'tiles'))}
              className={`flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
                activePanel === 'tiles' ? 'bg-blue-600 text-white' : 'hover:bg-slate-100'
              }`}
            >
              <Grid2x2 className="h-4 w-4" />
              <span className="hidden sm:inline">Regiones</span>
            </button>

            <button
              type="button"
              onClick={() => setRotationDeg((d) => (d + 90) % 360)}
              title="Rotar 90°"
              className="flex min-h-[42px] shrink-0 items-center justify-center rounded-xl px-2.5 text-xs font-semibold hover:bg-slate-100"
            >
              <RotateCw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => resetToExactPosition(scene.bounds)}
              title="Restaurar posición exacta"
              className="flex min-h-[42px] shrink-0 items-center justify-center rounded-xl px-2.5 text-xs font-semibold hover:bg-slate-100"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              data-calco-tour="lock"
              onClick={() => {
                setActivePanel(null);
                setControlsHidden(true);
                setIsLocked(true);
              }}
              className="flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
            >
              <Unlock className="h-4 w-4" />
              <span>Bloquear</span>
            </button>
          </nav>
        </div>
      )}

      {/* First-Time Calco Tutorial */}
      <CalcoTour open={tourOpen} onClose={() => setTourOpen(false)} />
    </div>
  );
}

void Maximize2;
