import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CalcoSceneData } from '../../lesscad/calcoModel';
import {
  loadPdfDocumentFromFile,
  loadPdfDocumentFromUrl,
  type RenderedPdfPage,
  renderPdfPageToImage,
} from '../../lesscad/pdfPageLoader';
import type { CadTheme, ExerciseSheet, WorldBox2D } from '../../lesscad/types';

export interface PdfSheetPage extends RenderedPdfPage {
  id: string;
  code: string;
  title: string;
  /** World bounds inside the 2D PDF grid (mm-like units, 297x210 per sheet) */
  gridBounds: WorldBox2D;
}

export function buildPdfCalcoScene(page: PdfSheetPage): CalcoSceneData {
  const aspect = page.width > 0 && page.height > 0 ? page.width / page.height : 297 / 210;
  const w = 297;
  const h = Math.round((w / aspect) * 10) / 10;
  const bounds: WorldBox2D = { minX: 0, minY: 0, maxX: w, maxY: h };
  return {
    id: page.id,
    title: `${page.code} · ${page.title}`,
    bounds,
    geometryBounds: bounds,
    drawables: [],
    rasterImageUrl: page.dataUrl,
    insunits: 4, // mm
    categoryCounts: {
      principal: 1,
      auxiliar: 0,
      visibilidad: 0,
      cotas: 0,
      textos: 0,
      marco: 0,
    },
    layers: [{ name: 'PDF', count: 1 }],
    extractTimeMs: 1,
  };
}

function extractPageMeta(page: RenderedPdfPage): { code: string; title: string } {
  const joined = page.embeddedTokens.join(' ');
  const m = joined.match(/LAMINA\s+(\d+)/i);
  const code = m ? `LAMINA ${m[1]}` : `PÁG ${page.pageNumber}`;
  const cleanTokens = page.embeddedTokens
    .filter((t) => !/^(LAMINA|\d+)$/.test(t))
    .slice(0, 8);
  const title =
    cleanTokens.length > 0 ? cleanTokens.join(' ') : `Lámina ${page.pageNumber}`;
  return { code, title };
}

interface PdfProjectViewerProps {
  projectKey: string;
  file?: File;
  url?: string;
  theme: CadTheme;
  focusedSheetId?: string | null;
  zoomSignal?: number;
  onSheetsLoaded?: (sheets: ExerciseSheet[], pages: PdfSheetPage[]) => void;
  onSelectSheet: (sheet: ExerciseSheet, page: PdfSheetPage, anchor: { x: number; y: number }) => void;
  onOpenCalcoPage: (page: PdfSheetPage) => void;
  onStatus?: (msg: string) => void;
}

const SHEET_W = 297;
const SHEET_H = 210;
const GAP_X = 36;
const GAP_Y = 44;

export function PdfProjectViewer({
  projectKey,
  file,
  url,
  theme,
  focusedSheetId,
  zoomSignal,
  onSheetsLoaded,
  onSelectSheet,
  onStatus,
}: PdfProjectViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onSheetsLoadedRef = useRef(onSheetsLoaded);
  onSheetsLoadedRef.current = onSheetsLoaded;
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pages, setPages] = useState<PdfSheetPage[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // Camera state: world center (cx, cy) and scale (px per world unit)
  const [cam, setCam] = useState({ cx: 0, cy: 0, scale: 1 });
  const dragRef = useRef<{
    active: boolean;
    sx: number;
    sy: number;
    cx: number;
    cy: number;
    moved: boolean;
  }>({ active: false, sx: 0, sy: 0, cx: 0, cy: 0, moved: false });

  const fitBox = useCallback((box: WorldBox2D) => {
    const el = containerRef.current;
    const vw = el?.clientWidth || window.innerWidth;
    const vh = el?.clientHeight || window.innerHeight;
    // Safe viewport margins avoiding top floating bar and bottom dock
    const safeTop = 128;
    const safeBottom = 96;
    const safeX = 32;
    const availW = Math.max(200, vw - safeX * 2);
    const availH = Math.max(180, vh - safeTop - safeBottom);
    const bw = Math.max(1, box.maxX - box.minX);
    const bh = Math.max(1, box.maxY - box.minY);
    const scale = Math.min(availW / bw, availH / bh) * 0.94;
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2 - (safeTop - safeBottom) / (2 * Math.max(0.05, scale));
    setCam({ cx, cy, scale });
  }, []);

  const worldBounds = useMemo<WorldBox2D | null>(() => {
    if (pages.length === 0) return null;
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const p of pages) {
      minX = Math.min(minX, p.gridBounds.minX);
      minY = Math.min(minY, p.gridBounds.minY);
      maxX = Math.max(maxX, p.gridBounds.maxX);
      maxY = Math.max(maxY, p.gridBounds.maxY);
    }
    return { minX, minY, maxX, maxY };
  }, [pages]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPages([]);

    (async () => {
      try {
        const doc = file
          ? await loadPdfDocumentFromFile(file)
          : url
          ? await loadPdfDocumentFromUrl(url)
          : null;
        if (!doc) throw new Error('Sin origen PDF.');

        const total = doc.numPages;
        const cols = total <= 2 ? total : total <= 6 ? 3 : 4;
        const builtPages: PdfSheetPage[] = [];

        for (let p = 1; p <= total; p++) {
          if (cancelled) return;
          const rendered = await renderPdfPageToImage(doc, p, 1280);
          if (cancelled) return;
          const col = (p - 1) % cols;
          const row = Math.floor((p - 1) / cols);
          const minX = col * (SHEET_W + GAP_X);
          const minY = row * (SHEET_H + GAP_Y);
          const { code, title } = extractPageMeta(rendered);
          builtPages.push({
            ...rendered,
            id: `${projectKey}-page-${p}`,
            code,
            title,
            gridBounds: {
              minX,
              minY,
              maxX: minX + SHEET_W,
              maxY: minY + SHEET_H,
            },
          });

          // Show first batch immediately and update progressively
          if (p === 1 || p === total || p % 2 === 0) {
            const snapshot = [...builtPages];
            setPages(snapshot);
            if (p === 1) {
              setLoading(false);
            }
          }
        }

        if (!cancelled && builtPages.length > 0) {
          const sheets: ExerciseSheet[] = builtPages.map((pg, idx) => ({
            id: pg.id,
            index: idx + 1,
            code: pg.code,
            title: pg.title,
            bounds: pg.gridBounds,
            entityCount: 1,
            geometryCount: 10,
            isEmptyTemplate: false,
          }));
          onSheetsLoadedRef.current?.(sheets, builtPages);
          onStatusRef.current?.(`Proyecto PDF cargado (${builtPages.length} láminas)`);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No se pudo cargar el PDF.');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [file, url, projectKey]);

  // Fit all sheets on load or when zoomSignal triggers
  useEffect(() => {
    if (worldBounds) {
      fitBox(worldBounds);
    }
  }, [worldBounds, fitBox, zoomSignal]);

  // Zoom to specific sheet when selected from Exercises drawer
  useEffect(() => {
    if (!focusedSheetId) return;
    const pg = pages.find((p) => p.id === focusedSheetId);
    if (pg) fitBox(pg.gridBounds);
  }, [focusedSheetId, pages, fitBox]);

  const toExerciseSheet = (pg: PdfSheetPage, idx: number): ExerciseSheet => ({
    id: pg.id,
    index: idx + 1,
    code: pg.code,
    title: pg.title,
    bounds: pg.gridBounds,
    entityCount: 1,
    geometryCount: 10,
    isEmptyTemplate: false,
  });

  const vw = containerRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1200);
  const vh = containerRef.current?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 800);

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 z-10 overflow-hidden touch-none select-none ${
        theme === 'light' ? 'bg-[#F1F4F9] text-slate-900' : 'bg-[#0E1116] text-slate-100'
      }`}
      onWheel={(e) => {
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        setCam((prev) => ({
          ...prev,
          scale: Math.max(0.15, Math.min(8, prev.scale * factor)),
        }));
      }}
      onPointerDown={(e) => {
        dragRef.current = {
          active: true,
          sx: e.clientX,
          sy: e.clientY,
          cx: cam.cx,
          cy: cam.cy,
          moved: false,
        };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.sx;
        const dy = e.clientY - dragRef.current.sy;
        if (Math.hypot(dx, dy) > 5) dragRef.current.moved = true;
        setCam((prev) => ({
          ...prev,
          cx: dragRef.current.cx - dx / prev.scale,
          cy: dragRef.current.cy - dy / prev.scale,
        }));
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerCancel={() => {
        dragRef.current.active = false;
      }}
    >
      {loading && pages.length === 0 ? (
        <div className="flex h-full items-center justify-center text-sm font-semibold opacity-70">
          Cargando láminas del PDF…
        </div>
      ) : error ? (
        <div className="flex h-full items-center justify-center p-6 text-center text-sm text-rose-500">
          {error}
        </div>
      ) : (
        <div
          style={{
            transform: `translate(${vw / 2 - cam.cx * cam.scale}px, ${vh / 2 - cam.cy * cam.scale}px) scale(${cam.scale})`,
            transformOrigin: '0 0',
          }}
          className="absolute top-0 left-0 will-change-transform"
        >
          {pages.map((pg, idx) => {
            const hovered = hoveredId === pg.id;
            return (
              <div
                key={pg.id}
                style={{
                  left: pg.gridBounds.minX,
                  top: pg.gridBounds.minY,
                  width: SHEET_W,
                  height: SHEET_H,
                }}
                onPointerEnter={() => setHoveredId(pg.id)}
                onPointerLeave={() => setHoveredId((prev) => (prev === pg.id ? null : prev))}
                onClick={(e) => {
                  if (dragRef.current.moved) return;
                  e.stopPropagation();
                  onSelectSheet(toExerciseSheet(pg, idx), pg, {
                    x: e.clientX,
                    y: e.clientY,
                  });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  fitBox(pg.gridBounds);
                }}
                className={`group absolute cursor-pointer rounded-[2px] bg-white shadow-[0_6px_22px_rgba(15,23,42,0.14)] transition-shadow ${
                  hovered ? 'ring-2 ring-blue-500 shadow-[0_12px_32px_rgba(37,99,235,0.28)]' : ''
                }`}
              >
                <div
                  style={{ fontSize: 9 }}
                  className={`pointer-events-none absolute -top-4 left-0 rounded px-1.5 py-0.5 font-mono font-bold transition ${
                    hovered
                      ? 'bg-blue-600 text-white'
                      : theme === 'light'
                      ? 'bg-slate-900/10 text-slate-700'
                      : 'bg-white/12 text-slate-200'
                  }`}
                >
                  {pg.code}
                </div>
                <img
                  src={pg.dataUrl}
                  alt={pg.code}
                  draggable={false}
                  className="h-full w-full object-contain"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
