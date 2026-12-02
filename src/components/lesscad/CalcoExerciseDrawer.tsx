import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { renderCalcoThumbnail } from '../../lesscad/calcoModel';
import { lessCadEngine } from '../../lesscad/engine';
import type { ExerciseSheet } from '../../lesscad/types';

interface CalcoExerciseDrawerProps {
  open: boolean;
  exercises: ExerciseSheet[];
  activeTitle: string;
  onSelect: (ex: ExerciseSheet) => void;
  onClose: () => void;
}

export function CalcoExerciseDrawer({
  open,
  exercises,
  activeTitle,
  onSelect,
  onClose,
}: CalcoExerciseDrawerProps) {
  const [query, setQuery] = useState('');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return exercises;
    return exercises.filter(
      (ex) =>
        ex.code.toLowerCase().includes(q) ||
        ex.title.toLowerCase().includes(q) ||
        (ex.subtitle && ex.subtitle.toLowerCase().includes(q))
    );
  }, [exercises, query]);

  // Lazily render real DWG thumbnails in small batches so UI stays 60fps
  useEffect(() => {
    if (!open) return;
    const db = lessCadEngine.getDatabase();
    if (!db) return;

    let cancelled = false;
    let idx = 0;

    const batch = () => {
      if (cancelled || idx >= filtered.length) return;
      const nextThumbs: Record<string, string> = {};
      const end = Math.min(filtered.length, idx + 4);
      for (; idx < end; idx++) {
        const ex = filtered[idx];
        if (!thumbs[ex.id]) {
          const url = renderCalcoThumbnail(db, ex.id, `${ex.code} · ${ex.title}`, ex.bounds, 220, 140);
          if (url) nextThumbs[ex.id] = url;
        }
      }
      if (Object.keys(nextThumbs).length > 0) {
        setThumbs((prev) => ({ ...prev, ...nextThumbs }));
      }
      if (idx < filtered.length) {
        requestAnimationFrame(batch);
      }
    };

    const raf = requestAnimationFrame(batch);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [open, filtered, thumbs]);

  if (!open) return null;

  const currentIdx = exercises.findIndex((ex) => activeTitle.includes(ex.code));

  return (
    <div
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/35 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Selector visual de láminas"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full flex-col rounded-t-3xl border border-black/10 bg-white text-[#0B0F19] shadow-2xl sm:max-w-3xl sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-black/10 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold tracking-tight">
              Láminas y ejercicios ({filtered.length})
            </h2>
            <p className="text-[11px] text-black/55">
              Vista previa real del plano DWG · Se guarda tu posición en cada lámina
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {currentIdx >= 0 && (
              <>
                <button
                  type="button"
                  disabled={currentIdx <= 0}
                  onClick={() => {
                    if (currentIdx > 0) {
                      onSelect(exercises[currentIdx - 1]);
                      onClose();
                    }
                  }}
                  className="flex h-9 items-center gap-1 rounded-xl border border-black/10 px-2.5 text-xs font-semibold hover:bg-black/5 disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={currentIdx >= exercises.length - 1}
                  onClick={() => {
                    if (currentIdx < exercises.length - 1) {
                      onSelect(exercises[currentIdx + 1]);
                      onClose();
                    }
                  }}
                  className="flex h-9 items-center gap-1 rounded-xl border border-black/10 px-2.5 text-xs font-semibold hover:bg-black/5 disabled:opacity-35"
                >
                  Siguiente
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar selector"
              className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-black/5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="border-b border-black/10 px-4 py-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-black/10 bg-black/[0.03] px-3 py-2">
            <Search className="h-4 w-4 text-black/45" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por número de lámina o título…"
              className="w-full bg-transparent text-xs outline-none placeholder:text-black/40"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-[11px] font-semibold text-black/50 hover:text-black"
              >
                Limpiar
              </button>
            )}
          </div>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2 md:grid-cols-3">
          {filtered.map((ex) => {
            const isActive = activeTitle.includes(ex.code);
            const thumb = thumbs[ex.id];
            return (
              <button
                key={ex.id}
                type="button"
                onClick={() => {
                  onSelect(ex);
                  onClose();
                }}
                className={`group flex flex-col overflow-hidden rounded-2xl border text-left transition ${
                  isActive
                    ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-600/20'
                    : 'border-black/10 bg-white hover:border-black/25 hover:shadow-md'
                }`}
              >
                <div className="relative flex h-28 w-full items-center justify-center overflow-hidden border-b border-black/8 bg-white">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={ex.code}
                      className="h-full w-full object-contain p-1.5 transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="text-[11px] text-black/40">Generando vista…</div>
                  )}
                  <span className="absolute top-2 left-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {ex.code}
                  </span>
                </div>
                <div className="p-2.5">
                  <p className="line-clamp-2 text-xs font-bold leading-snug text-[#0B0F19]">
                    {ex.title}
                  </p>
                  <p className="mt-1 text-[10px] font-medium text-black/50">
                    {ex.entityCount} entidades
                  </p>
                </div>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="col-span-full py-10 text-center text-xs text-black/50">
              No se encontraron láminas que coincidan con «{query}».
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
