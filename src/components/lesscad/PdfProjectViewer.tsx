import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Lock,
  Maximize2,
  ScanSearch,
  Sun,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CadTheme } from '../../lesscad/types';
import {
  loadPdfDocumentFromFile,
  type RenderedPdfPage,
  renderPdfPageToImage,
} from '../../lesscad/pdfPageLoader';

interface PdfProjectViewerProps {
  file: File;
  theme: CadTheme;
  onSearchInDwg?: (page: RenderedPdfPage) => void;
  onStatus?: (msg: string) => void;
}

export function PdfProjectViewer({
  file,
  theme,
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
    setCalcoLightMode(false);
    setTouchLocked(false);

    (async () => {
      try {
        const doc = await loadPdfDocumentFromFile(file);
        const total = doc.numPages;
        const first = await renderPdfPageToImage(doc, 1, 1440);
        if (cancelled) return;
        setPages([first]);
        setLoading(false);
        onStatus?.(`PDF cargado: ${file.name} (${total} pág${total > 1 ? 's' : ''})`);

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
      ? 'border-slate-900/10 bg-white/95 text-slate-900 shadow-[0_8px_24px_rgba(15,23,42,0.10)]'
      : 'border-white/12 bg-[#141820]/92 text-slate-100 shadow-[0_12px_32px_rgba(0,0,0,0.45)]';

  return (
    <div
      className={`absolute inset-0 z-10 flex flex-col select-none ${
        calcoLightMode
          ? 'bg-white text-slate-900'
          : theme === 'light'
          ? 'bg-[#EEF2F6] text-slate-900'
          : 'bg-[#0E1116] text-slate-100'
      }`}
    >
      {/* Interactive Sheet Viewport (leaves top bar area clear) */}
      <div
        className="relative flex-1 overflow-hidden pt-16 touch-none"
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
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-rose-500">
            {error}
          </div>
        ) : activePage ? (
          <div className="flex h-full w-full items-center justify-center p-4 pb-6">
            <img
              src={activePage.dataUrl}
              alt={`${file.name} - Página ${activePage.pageNumber}`}
              draggable={false}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                filter: calcoLightMode ? 'contrast(1.15) brightness(1.06)' : undefined,
              }}
              className="max-h-full max-w-full rounded-sm bg-white object-contain shadow-[0_14px_40px_rgba(15,23,42,0.18)] transition-transform duration-75"
            />
          </div>
        ) : null}

        {/* Compact Floating Controls above bottom strip */}
        {activePage && (
          <div
            className={`absolute right-3 bottom-3 z-20 flex items-center gap-1 rounded-2xl border px-1.5 py-1 backdrop-blur-md ${surfaceCls}`}
          >
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.25).toFixed(2))))}
              title="Alejar"
              className="flex h-8 w-8 items-center justify-center rounded-xl hover:bg-current/10"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="min-w-[38px] text-center font-mono text-[11px] font-bold">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
              title="Acercar"
              className="flex h-8 w-8 items-center justify-center rounded-xl hover:bg-current/10"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={resetView}
              title="Ajustar hoja"
              className="flex h-8 w-8 items-center justify-center rounded-xl hover:bg-current/10"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCalcoLightMode((v) => !v);
                if (calcoLightMode) setTouchLocked(false);
              }}
              title="Modo Calco (Mesa de Luz)"
              className={`flex h-8 items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold transition ${
                calcoLightMode ? 'bg-amber-500 text-black' : 'hover:bg-current/10'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              <span>Calcar</span>
            </button>
            {calcoLightMode && (
              <button
                type="button"
                onClick={() => setTouchLocked((v) => !v)}
                title={touchLocked ? 'Desbloquear hoja' : 'Bloquear hoja'}
                className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                  touchLocked ? 'bg-rose-600 text-white' : 'hover:bg-current/10'
                }`}
              >
                {touchLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              </button>
            )}
            {onSearchInDwg && (
              <button
                type="button"
                onClick={() => onSearchInDwg(activePage)}
                title="Buscar esta lámina en el DWG"
                className="flex h-8 items-center gap-1 rounded-xl bg-blue-600 px-2.5 text-[11px] font-bold text-white hover:bg-blue-500"
              >
                <ScanSearch className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Ir al DWG</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom Page Thumbnail Strip */}
      {pages.length > 1 && !touchLocked && (
        <div
          className={`no-scrollbar flex items-center gap-2 overflow-x-auto border-t px-3 py-2 backdrop-blur-md ${surfaceCls}`}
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
                className={`flex shrink-0 items-center gap-2 rounded-xl border p-1 pr-3 text-left transition ${
                  active
                    ? 'border-blue-500 bg-blue-600/12 ring-2 ring-blue-500/35'
                    : 'border-current/12 opacity-75 hover:opacity-100'
                }`}
              >
                <img
                  src={p.dataUrl}
                  alt={`Pág ${p.pageNumber}`}
                  className="h-9 w-12 rounded-md bg-white object-contain"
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
