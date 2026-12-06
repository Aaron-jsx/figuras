import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  ChevronDown,
  FileCode2,
  FileDown,
  Home,
  Ruler,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  getSavedRenderProfile,
  probeDeviceGraphics,
  recordCadDiagnosticError,
  resolveEffectiveProfile,
} from '../../lesscad/adaptiveGraphics';
import { buildExerciseHierarchy } from '../../lesscad/calcoHierarchy';
import type { CalcoSceneData } from '../../lesscad/calcoModel';
import type { ExerciseSheet, WorldBox2D } from '../../lesscad/types';
import { CalcoModeWorkspace } from './CalcoModeWorkspace';
import { DiagnosticsModal } from './DiagnosticsModal';
import { ExercisesSheet } from './ExercisesSheet';
import { ProjectSheet, type WorkspaceProjectItem } from './ProjectSheet';
import { SheetContextMenu } from './SheetContextMenu';

const LazyPdfExportModal = lazy(() =>
  import('./PdfExportModal').then((m) => ({ default: m.PdfExportModal }))
);
const LazyLessCadVisionModal = lazy(() =>
  import('./LessCadVisionModal').then((m) => ({ default: m.LessCadVisionModal }))
);

interface LessCadLiteWorkspaceProps {
  onRequestFullMode?: () => void;
  onFullscreenChange?: (fullscreen: boolean) => void;
}

export function LessCadLiteWorkspace({
  onRequestFullMode,
  onFullscreenChange,
}: LessCadLiteWorkspaceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [sheets, setSheets] = useState<ExerciseSheet[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [activeSheet, setActiveSheet] = useState<ExerciseSheet | null>(null);
  const [activeScene, setActiveScene] = useState<CalcoSceneData | null>(null);
  const sceneCacheRef = useRef<Map<string, CalcoSceneData>>(new Map());

  const [exercisesOpen, setExercisesOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [visionOpen, setVisionOpen] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfInitialIds, setPdfInitialIds] = useState<string[]>([]);
  const [calcoScene, setCalcoScene] = useState<CalcoSceneData | null>(null);

  const [contextSheet, setContextSheet] = useState<ExerciseSheet | null>(null);
  const [contextAnchor, setContextAnchor] = useState<{ x: number; y: number } | null>(null);
  const [hoveredSheet, setHoveredSheet] = useState<ExerciseSheet | null>(null);

  // Simple 2D distance measurement tool
  const [measureMode, setMeasureMode] = useState(false);
  const [measurePts, setMeasurePts] = useState<Array<{ x: number; y: number }>>([]);

  // Camera in world coordinates
  const camRef = useRef({ cx: 6000, cy: 5000, scale: 0.12 });
  const dragRef = useRef<{
    on: boolean;
    sx: number;
    sy: number;
    cx: number;
    cy: number;
    moved: boolean;
  }>({ on: false, sx: 0, sy: 0, cx: 0, cy: 0, moved: false });
  const rafRef = useRef<number | null>(null);

  const exerciseGroups = useMemo(() => buildExerciseHierarchy(sheets), [sheets]);

  const notify = useCallback((msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => {
      setStatusMsg((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const tw = Math.max(1, Math.floor(w * dpr));
    const th = Math.max(1, Math.floor(h * dpr));
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#F1F4F8';
    ctx.fillRect(0, 0, w, h);

    if (sheets.length === 0) return;

    const { cx, cy, scale } = camRef.current;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(scale, -scale);
    ctx.translate(-cx, -cy);

    const viewMinX = cx - w / (2 * scale);
    const viewMaxX = cx + w / (2 * scale);
    const viewMinY = cy - h / (2 * scale);
    const viewMaxY = cy + h / (2 * scale);

    // Draw visible sheet frames
    for (let i = 0; i < sheets.length; i++) {
      const s = sheets[i];
      const b = s.bounds;
      if (b.maxX < viewMinX || b.minX > viewMaxX || b.maxY < viewMinY || b.minY > viewMaxY) {
        continue;
      }
      const bw = b.maxX - b.minX;
      const bh = b.maxY - b.minY;
      ctx.fillStyle = s.isEmptyTemplate ? '#F8FAFC' : '#FFFFFF';
      ctx.fillRect(b.minX, b.minY, bw, bh);

      const isActive = activeSheet?.id === s.id;
      const isHover = hoveredSheet?.id === s.id;
      ctx.strokeStyle = isActive ? '#1D4ED8' : isHover ? '#3B82F6' : '#CBD5E1';
      ctx.lineWidth = (isActive || isHover ? 2 : 1) / Math.max(0.02, scale);
      ctx.strokeRect(b.minX, b.minY, bw, bh);

      // Draw sheet code badge when large enough on screen
      if (bw * scale > 44) {
        ctx.save();
        ctx.translate(b.minX + 4, b.maxY - 6);
        ctx.scale(1, -1);
        ctx.fillStyle = isActive ? '#1D4ED8' : '#475569';
        ctx.font = `bold ${Math.max(8, Math.min(13, 11 / scale))}px monospace`;
        ctx.fillText(s.code, 0, 0);
        ctx.restore();
      }
    }

    // Draw loaded vector geometry for active sheet
    if (activeScene) {
      const list = activeScene.drawables;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const lw = 1.15 / Math.max(0.05, scale);
      for (let i = 0; i < list.length; i++) {
        const d = list[i];
        ctx.strokeStyle = d.color || '#111827';
        ctx.lineWidth = lw;
        if (d.kind === 'line') {
          ctx.beginPath();
          ctx.moveTo(d.x1, d.y1);
          ctx.lineTo(d.x2, d.y2);
          ctx.stroke();
        } else if (d.kind === 'polyline' && d.points.length > 1) {
          ctx.beginPath();
          ctx.moveTo(d.points[0].x, d.points[0].y);
          for (let j = 1; j < d.points.length; j++) ctx.lineTo(d.points[j].x, d.points[j].y);
          if (d.closed) ctx.closePath();
          ctx.stroke();
        } else if (d.kind === 'circle') {
          ctx.beginPath();
          ctx.arc(d.cx, d.cy, d.r, 0, Math.PI * 2);
          ctx.stroke();
        } else if (d.kind === 'arc') {
          ctx.beginPath();
          ctx.arc(d.cx, d.cy, d.r, d.startAngle, d.endAngle);
          ctx.stroke();
        } else if (d.kind === 'text' && scale > 0.35) {
          ctx.save();
          ctx.translate(d.x, d.y);
          ctx.scale(1, -1);
          ctx.fillStyle = d.color || '#111827';
          ctx.font = `${Math.max(2.2, d.height || 3)}px sans-serif`;
          ctx.fillText(d.text, 0, 0);
          ctx.restore();
        }
      }
    }

    // Draw 2D distance measurement line if active
    if (measurePts.length > 0) {
      ctx.strokeStyle = '#0F766E';
      ctx.fillStyle = '#0F766E';
      ctx.lineWidth = 2 / Math.max(0.05, scale);
      for (const p of measurePts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4 / Math.max(0.05, scale), 0, Math.PI * 2);
        ctx.fill();
      }
      if (measurePts.length === 2) {
        ctx.beginPath();
        ctx.moveTo(measurePts[0].x, measurePts[0].y);
        ctx.lineTo(measurePts[1].x, measurePts[1].y);
        ctx.stroke();
      }
    }

    ctx.restore();
  }, [activeScene, activeSheet, hoveredSheet, measurePts, sheets]);

  const scheduleDraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      renderCanvas();
    });
  }, [renderCanvas]);

  const fitBox = useCallback(
    (box: WorldBox2D, margin = 0.14) => {
      const canvas = canvasRef.current;
      const w = canvas?.clientWidth || window.innerWidth;
      const h = canvas?.clientHeight || window.innerHeight;
      const bw = Math.max(1, box.maxX - box.minX);
      const bh = Math.max(1, box.maxY - box.minY);
      const scale = Math.min(w / (bw * (1 + margin * 2)), h / (bh * (1 + margin * 2)));
      camRef.current = {
        cx: (box.minX + box.maxX) / 2,
        cy: (box.minY + box.maxY) / 2,
        scale,
      };
      scheduleDraw();
    },
    [scheduleDraw]
  );

  const loadSheetScene = useCallback(
    async (sheet: ExerciseSheet): Promise<CalcoSceneData | null> => {
      const cached = sceneCacheRef.current.get(sheet.id);
      if (cached) return cached;
      try {
        const res = await fetch(`/sheets/data/${encodeURIComponent(sheet.id)}.json`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as CalcoSceneData;
        sceneCacheRef.current.set(sheet.id, data);
        return data;
      } catch (err) {
        recordCadDiagnosticError(
          `Lite sheet load failed (${sheet.id}): ${err instanceof Error ? err.message : String(err)}`
        );
        return null;
      }
    },
    []
  );

  const openSheet = useCallback(
    async (sheet: ExerciseSheet) => {
      setActiveSheet(sheet);
      fitBox(sheet.bounds, 0.14);
      const scene = await loadSheetScene(sheet);
      if (scene) {
        setActiveScene(scene);
        notify(`${sheet.code} · ${sheet.title}`);
      }
    },
    [fitBox, loadSheetScene, notify]
  );

  const openCalco = useCallback(
    async (sheet: ExerciseSheet) => {
      const scene = await loadSheetScene(sheet);
      if (scene) {
        setCalcoScene(scene);
        onFullscreenChange?.(true);
      } else {
        notify('No se pudo cargar la geometría de esta lámina.');
      }
    },
    [loadSheetScene, notify, onFullscreenChange]
  );

  // Initial load of lightweight 86 KB manifest.json
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/sheets/manifest.json');
        if (!res.ok) throw new Error(`No se pudo cargar el catálogo (${res.status})`);
        const data = (await res.json()) as { sheets: ExerciseSheet[] };
        if (cancelled) return;
        setSheets(data.sheets);
        setLoading(false);

        const first = data.sheets.find((s) => !s.isEmptyTemplate) ?? data.sheets[0];
        if (first) {
          setActiveSheet(first);
          fitBox(first.bounds, 0.16);
          const sc = await loadSheetScene(first);
          if (!cancelled && sc) setActiveScene(sc);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Error cargando catálogo Lite.');
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fitBox, loadSheetScene]);

  useEffect(() => {
    scheduleDraw();
  }, [scheduleDraw, sheets, activeScene, activeSheet, hoveredSheet, measurePts]);

  useEffect(() => {
    const onResize = () => scheduleDraw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [scheduleDraw]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { cx, cy, scale } = camRef.current;
    return {
      x: cx + (sx - rect.width / 2) / scale,
      y: cy - (sy - rect.height / 2) / scale,
    };
  };

  const findSheetAt = (clientX: number, clientY: number): ExerciseSheet | null => {
    const wp = screenToWorld(clientX, clientY);
    if (!wp) return null;
    return (
      sheets.find(
        (s) =>
          wp.x >= s.bounds.minX &&
          wp.x <= s.bounds.maxX &&
          wp.y >= s.bounds.minY &&
          wp.y <= s.bounds.maxY
      ) ?? null
    );
  };

  const projects: WorkspaceProjectItem[] = useMemo(
    () => [
      {
        id: 'dwg-main',
        name: 'OPERATIVIDAD DE LA DESCRIPTIVA - copia.dwg (Modo Lite)',
        kind: 'dwg',
      },
      {
        id: 'pdf-geometria',
        name: 'GEOMETRIA DESCRIPTIVA.pdf',
        kind: 'pdf',
        sheetCount: 7,
        isPreloaded: true,
      },
    ],
    []
  );

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#F1F4F8] text-[#0B0F19] select-none">
      {/* Lightweight Canvas 2D Viewport */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full touch-none"
        onWheel={(e) => {
          const factor = e.deltaY < 0 ? 1.14 : 0.88;
          camRef.current.scale = Math.max(0.0001, Math.min(200, camRef.current.scale * factor));
          scheduleDraw();
        }}
        onPointerDown={(e) => {
          if (measureMode) {
            const wp = screenToWorld(e.clientX, e.clientY);
            if (wp) {
              setMeasurePts((prev) => {
                const next = prev.length >= 2 ? [wp] : [...prev, wp];
                if (next.length === 2) {
                  const dist = Math.hypot(next[1].x - next[0].x, next[1].y - next[0].y);
                  notify(`Distancia: ${dist.toFixed(1)} mm`);
                }
                return next;
              });
            }
            return;
          }
          dragRef.current = {
            on: true,
            sx: e.clientX,
            sy: e.clientY,
            cx: camRef.current.cx,
            cy: camRef.current.cy,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          if (dragRef.current.on) {
            const dx = e.clientX - dragRef.current.sx;
            const dy = e.clientY - dragRef.current.sy;
            if (Math.hypot(dx, dy) > 5) dragRef.current.moved = true;
            camRef.current.cx = dragRef.current.cx - dx / camRef.current.scale;
            camRef.current.cy = dragRef.current.cy + dy / camRef.current.scale;
            scheduleDraw();
            return;
          }
          if (e.pointerType !== 'touch') {
            setHoveredSheet(findSheetAt(e.clientX, e.clientY));
          }
        }}
        onPointerUp={(e) => {
          const wasMoved = dragRef.current.moved;
          dragRef.current.on = false;
          if (!wasMoved && !measureMode) {
            const hit = findSheetAt(e.clientX, e.clientY);
            if (hit) {
              void openSheet(hit);
              setContextSheet(hit);
              setContextAnchor({ x: e.clientX, y: e.clientY });
            } else {
              setContextSheet(null);
            }
          }
        }}
        onDoubleClick={(e) => {
          const hit = findSheetAt(e.clientX, e.clientY);
          if (hit) {
            setContextSheet(null);
            void openSheet(hit);
          }
        }}
      />

      {/* Top Architectural Pill (Matches Full LessCAD) */}
      <div className="pointer-events-none fixed inset-x-0 top-[max(8px,env(safe-area-inset-top))] z-30 flex justify-center px-3 md:top-[64px]">
        <div className="pointer-events-auto flex h-[44px] items-center gap-1.5 rounded-2xl border border-slate-900/12 bg-white px-2 shadow-sm">
          <button
            type="button"
            onClick={() => setProjectOpen(true)}
            className="inline-flex h-[34px] max-w-[190px] items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 text-[11px] font-bold hover:bg-slate-200"
          >
            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-blue-600" />
            <span className="truncate">OPERATIVIDAD DE LA DESCRIPTIVA</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
          </button>

          <button
            type="button"
            onClick={() => setExercisesOpen(true)}
            className="inline-flex h-[34px] items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 text-[11px] font-semibold hover:bg-slate-100"
          >
            <BookOpen className="h-3.5 w-3.5 text-blue-600" />
            <span>Ejercicios</span>
            <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-700">
              {sheets.length}
            </span>
          </button>

          {activeSheet && (
            <button
              type="button"
              onClick={() => void openCalco(activeSheet)}
              className="inline-flex h-[34px] items-center gap-1 rounded-xl bg-amber-500 px-2.5 text-[11px] font-bold text-black hover:bg-amber-400"
            >
              <Sun className="h-3.5 w-3.5" />
              <span>Calcar</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom Dock */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[max(10px,env(safe-area-inset-bottom))] z-30 flex justify-center px-3">
        <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-slate-900/12 bg-white px-2 py-1 shadow-md">
          <button
            type="button"
            onClick={() => {
              if (activeSheet) fitBox(activeSheet.bounds, 0.14);
              else if (sheets[0]) fitBox(sheets[0].bounds, 0.5);
            }}
            className="flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold hover:bg-slate-100"
          >
            <Home className="h-3.5 w-3.5" />
            <span>Ajustar</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMeasureMode((v) => !v);
              setMeasurePts([]);
            }}
            className={`flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold ${
              measureMode ? 'bg-teal-700 text-white' : 'hover:bg-slate-100'
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
            <span>Medir</span>
          </button>
          <button
            type="button"
            onClick={() => setVisionOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold hover:bg-slate-100"
          >
            <Camera className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Cámara</span>
          </button>
          {activeSheet && (
            <button
              type="button"
              onClick={() => {
                setPdfInitialIds([activeSheet.id]);
                setPdfModalOpen(true);
              }}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>
          )}
        </div>
      </div>

      {/* Status Toast */}
      {statusMsg && (
        <div className="pointer-events-none fixed bottom-20 inset-x-0 z-30 flex justify-center">
          <div className="rounded-full bg-[#0B0F19] px-3.5 py-1.5 text-xs font-semibold text-white shadow">
            {statusMsg}
          </div>
        </div>
      )}

      {loading && (
        <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center text-sm font-semibold text-slate-600">
          Cargando catálogo ligero…
        </div>
      )}

      {errorMsg && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <p className="text-sm font-bold text-rose-600">Error en Modo Lite</p>
            <p className="mt-1 text-xs text-slate-600">{errorMsg}</p>
            <a
              href="/recovery.html"
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Abrir Recuperación HTML
            </a>
          </div>
        </div>
      )}

      <ExercisesSheet
        open={exercisesOpen}
        theme="light"
        exercises={sheets}
        activeExerciseId={activeSheet?.id ?? null}
        onClose={() => setExercisesOpen(false)}
        onOpenVision={() => setVisionOpen(true)}
        onSelectExercise={(ex) => void openSheet(ex)}
        onExportExercises={(ids) => {
          setExercisesOpen(false);
          setPdfInitialIds(ids);
          setPdfModalOpen(true);
        }}
        onOpenInCalco={(ex) => void openCalco(ex)}
      />

      <SheetContextMenu
        sheet={contextSheet}
        anchor={contextAnchor}
        theme="light"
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
        onOpenSheet={(s) => void openSheet(s)}
        onZoomToSheet={(s) => fitBox(s.bounds, 0.04)}
        onCalcar={(s) => void openCalco(s)}
        onExportPdf={(s) => {
          setPdfInitialIds([s.id]);
          setPdfModalOpen(true);
        }}
        onOpenExerciseDrawer={() => setExercisesOpen(true)}
        onSelectSiblingSheet={(s) => {
          setContextSheet(s);
          void openSheet(s);
        }}
      />

      <ProjectSheet
        open={projectOpen}
        theme="light"
        stats={{
          fileName: 'OPERATIVIDAD DE LA DESCRIPTIVA - copia.dwg',
          fileSizeBytes: 86 * 1024,
          fromCache: true,
          loadTimeMs: 120,
          modelEntityCount: 38036,
          layerCount: 12,
          layoutCount: 1,
          exerciseCount: sheets.length,
        }}
        projects={projects}
        activeProjectId="dwg-main"
        onSelectProject={(id) => {
          if (id === 'pdf-geometria' && onRequestFullMode) {
            setProjectOpen(false);
            onRequestFullMode();
          }
        }}
        onClose={() => setProjectOpen(false)}
        onImportNewFile={() => {
          if (onRequestFullMode) onRequestFullMode();
        }}
      />

      <DiagnosticsModal
        open={diagnosticsOpen}
        theme="light"
        onClose={() => setDiagnosticsOpen(false)}
        onProfileChanged={(p) => {
          const next = resolveEffectiveProfile(p, probeDeviceGraphics());
          if (next !== 'compatibility' && onRequestFullMode) {
            onRequestFullMode();
          } else {
            notify(`Perfil guardado: ${p} (recarga si cambias de motor)`);
          }
        }}
      />

      {pdfModalOpen && (
        <Suspense fallback={null}>
          <LazyPdfExportModal
            open={pdfModalOpen}
            theme="light"
            fileName="OPERATIVIDAD DE LA DESCRIPTIVA - copia.dwg"
            exercises={sheets}
            layouts={[]}
            regionBox={null}
            measurements={[]}
            initialScope="exercises"
            initialExerciseIds={pdfInitialIds}
            onClose={() => setPdfModalOpen(false)}
            onRequestSelectRegion={() => {}}
          />
        </Suspense>
      )}

      {visionOpen && (
        <Suspense fallback={null}>
          <LazyLessCadVisionModal
            exercises={sheets}
            onClose={() => setVisionOpen(false)}
            onOpenSheet={(s) => void openSheet(s)}
            onCalcarSheet={(s) => void openCalco(s)}
            onExportPdfSheet={(s) => {
              setPdfInitialIds([s.id]);
              setPdfModalOpen(true);
            }}
            onOpenExercises={() => setExercisesOpen(true)}
          />
        </Suspense>
      )}

      {calcoScene && (
        <CalcoModeWorkspace
          scene={calcoScene}
          exercises={sheets}
          onSelectExerciseInCalco={(ex) => void openCalco(ex)}
          onExit={() => {
            setCalcoScene(null);
            onFullscreenChange?.(false);
          }}
        />
      )}
    </div>
  );
}
