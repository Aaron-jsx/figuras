import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Lock,
  Maximize2,
  Minimize2,
  ScanSearch,
  Sun,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CadTheme } from '../../lesscad/types';
import {
  loadPdfDocumentFromFile,
  type RenderedPdfPage,
  renderPdfPageToImage,
} from '../../lesscad/pdfPageLoader';

export interface PdfProjectState {
  fileName: string;
  numPages: number;
  pages: RenderedPdfPage[];
}

interface PdfProjectViewerProps {
  file: File;
  theme: CadTheme;
  onClose: () => void;
  onSearchInDwg?: (page: RenderedPdfPage) => void;
  onStatus?: (msg: string) => void;
}

export function PdfProjectViewer({
  file,
  theme,
  onClose,
  onSearchInDwg,
  onStatus,
}: PdfProjectViewerProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pages, setPages] = useState<RenderedPdfPage[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [calcoLightMode, setCalcoLightMode] = useState(false);
  const [touchLocked, setTouchLocked] = useState(false);
  const [contrastBoost, setContrastBoost] = useState(1);

  const dragRef = useRef<{ active: boolean; sx: number; sy: number; px: number; py: number }>({
    active: false,
    sx: 0,
    sy: 0,
    px: 0,
    py: 0,
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPages([]);
    setCurrentPage(1);
    setZoom(1);
    setPan({ x: 0, y: 0 });

    (async () => {
      try {
        const doc = await loadPdfDocumentFromFile(file);
        const total = doc.numPages;
        const first = await renderPdfPageToImage(doc, 1, 1440);
        if (cancelled) return;
        setPages([first]);
        setLoading(false);
        onStatus?.(`PDF cargado: ${file.name} (${total} pág${total > 1 ? 's' : ''})`);

        // Progressively render remaining pages in background
        for (let p = 2; p <= total; p++) {
          if (cancelled) break;
          const rendered = await renderPdfPageToImage(doc, p, 1440);
          if (cancelled) break;
          setPages((prev) => [...prev, rendered]);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No se pudo abrir el archivo PDF.');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [file, onStatus]);

  const activePage = pages.find((p) => p.pageNumber === currentPage) ?? pages[0] ?? null;

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const surfaceCls =
    calcoLightMode || theme === 'light'
      ? 'border-slate-200 bg-white/95 text-slate-900'
      : 'border-white/15 bg-[#0B0F19]/92 text-white';

  return (
    <div
      className={`fixed inset-0 z-30 flex flex-col select-none ${
        calcoLightMode ? 'bg-white text-slate-900' : theme === 'light' ? 'bg-slate-100 text-slate-900' : 'bg-[#070B12] text-white'
      }`}
    >
      {/* Top Bar */}
      <header
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 backdrop-blur-md ${surfaceCls}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
            <FileText className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold">{file.name}</p>
            <p className="font-mono text-[10px] opacity-65">
              Proyecto PDF · {pages.length} {pages.length === 1 ? 'página' : 'páginas'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {pages.length > 1 && (
            <div className="flex items-center gap-1 rounded-xl border border-current/15 px-1.5 py-0.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => {
                  setCurrentPage((p) => Math.max(1, p - 1));
                  resetView();
                }}
                className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-current/10 disabled:opacity-35"
                title="Página anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-1 font-mono text-[11px] font-bold">
                {currentPage} / {pages.length}
              </span>
              <button
                type="button"
                disabled={currentPage >= pages.length}
                onClick={() => {
                  setCurrentPage((p) => Math.min(pages.length, p + 1));
                  resetView();
                }}
                className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-current/10 disabled:opacity-35"
                title="Página siguiente"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.25).toFixed(2))))}
            title="Alejar"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-current/15 hover:bg-current/10"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="min-w-[42px] text-center font-mono text-[11px] font-bold">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
            title="Acercar"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-current/15 hover:bg-current/10"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={resetView}
            title="Ajustar a pantalla"
            className="flex h-8 items-center gap-1 rounded-xl border border-current/15 px-2 text-[11px] font-semibold hover:bg-current/10"
          >
            {zoom === 1 ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Ajustar</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCalcoLightMode((v) => !v);
              if (calcoLightMode) setTouchLocked(false);
            }}
            title="Modo Calco (Mesa de Luz)"
            className={`flex h-8 items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold transition ${
              calcoLightMode
                ? 'bg-amber-500 text-black'
                : 'border border-current/15 hover:bg-current/10'
            }`}
          >
            <Sun className="h-3.5 w-3.5" />
            <span>Calcar</span>
          </button>

          {calcoLightMode && (
            <>
              <button
                type="button"
                onClick={() => setTouchLocked((v) => !v)}
                title={touchLocked ? 'Desbloquear hoja' : 'Bloquear hoja para calcar'}
                className={`flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold ${
                  touchLocked ? 'bg-rose-600 text-white' : 'border border-current/15'
                }`}
              >
                {touchLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setContrastBoost((c) => (c >= 1.6 ? 1 : Number((c + 0.3).toFixed(1))))}
                title="Contraste de líneas"
                className="flex h-8 items-center gap-1 rounded-xl border border-current/15 px-2 text-[11px] font-bold"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>×{contrastBoost.toFixed(1)}</span>
              </button>
            </>
          )}

          {onSearchInDwg && activePage && (
            <button
              type="button"
              onClick={() => onSearchInDwg(activePage)}
              title="Buscar esta lámina en el DWG"
              className="flex h-8 items-center gap-1 rounded-xl bg-blue-600 px-2.5 text-[11px] font-bold text-white hover:bg-blue-500"
            >
              <ScanSearch className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Buscar en DWG</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            title="Volver al proyecto DWG"
            className="flex h-8 items-center gap-1 rounded-xl bg-rose-600/90 px-2.5 text-[11px] font-bold text-white hover:bg-rose-500"
          >
            <X className="h-3.5 w-3.5" />
            <span>Cerrar PDF</span>
          </button>
        </div>
      </header>

      {/* Interactive Sheet Viewport */}
      <div
        className="relative flex-1 overflow-hidden touch-none"
        onWheel={(e) => {
          if (touchLocked) return;
          const factor = e.deltaY < 0 ? 1.12 : 0.89;
          setZoom((z) => Math.max(0.4, Math.min(4, Number((z * factor).toFixed(2)))));
        }}
        onPointerDown={(e) => {
          if (touchLocked) return;
          dragRef.current = {
            active: true,
            sx: e.clientX,
            sy: e.clientY,
            px: pan.x,
            py: pan.y,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active || touchLocked) return;
          setPan({
            x: dragRef.current.px + (e.clientX - dragRef.current.sx),
            y: dragRef.current.py + (e.clientY - dragRef.current.sy),
          });
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerCancel={() => {
          dragRef.current.active = false;
        }}
      >
        {loading ? (
          <div className="flex h-full items-center justify-center text-sm font-semibold opacity-75">
            Renderizando PDF…
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-rose-400">
            {error}
          </div>
        ) : activePage ? (
          <div className="flex h-full w-full items-center justify-center p-4">
            <img
              src={activePage.dataUrl}
              alt={`${file.name} - Página ${activePage.pageNumber}`}
              draggable={false}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                filter: calcoLightMode
                  ? `contrast(${contrastBoost}) brightness(1.06)`
                  : undefined,
              }}
              className="max-h-full max-w-full rounded-lg bg-white object-contain shadow-2xl transition-transform duration-75"
            />
          </div>
        ) : null}
      </div>

      {/* Bottom Thumbnail Strip for Multi-Page PDFs */}
      {pages.length > 1 && !touchLocked && (
        <div
          className={`no-scrollbar flex items-center gap-2 overflow-x-auto border-t px-3 py-2 ${surfaceCls}`}
        >
          {pages.map((p) => {
            const active = p.pageNumber === currentPage;
            return (
              <button
                key={p.pageNumber}
                type="button"
                onClick={() => {
                  setCurrentPage(p.pageNumber);
                  resetView();
                }}
                className={`flex shrink-0 items-center gap-2 rounded-xl border p-1 pr-2.5 text-left transition ${
                  active
                    ? 'border-blue-500 bg-blue-600/15 ring-2 ring-blue-500/40'
                    : 'border-current/15 opacity-75 hover:opacity-100'
                }`}
              >
                <img
                  src={p.dataUrl}
                  alt={`Pág ${p.pageNumber}`}
                  className="h-10 w-14 rounded-lg bg-white object-contain"
                />
                <span className="font-mono text-[11px] font-bold">
                  Pág {p.pageNumber}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
