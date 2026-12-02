import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Layers, Search, X } from 'lucide-react';
import type { CalcoExerciseGroup } from '../../lesscad/calcoHierarchy';
import { renderCalcoThumbnail } from '../../lesscad/calcoModel';
import { lessCadEngine } from '../../lesscad/engine';

interface CalcoExerciseDrawerProps {
  open: boolean;
  groups: CalcoExerciseGroup[];
  activeGroupIdx: number;
  activeSheetIdx: number;
  onSelectGroupAndSheet: (groupIdx: number, sheetIdx: number) => void;
  onClose: () => void;
}

export function CalcoExerciseDrawer({
  open,
  groups,
  activeGroupIdx,
  activeSheetIdx,
  onSelectGroupAndSheet,
  onClose,
}: CalcoExerciseDrawerProps) {
  const [query, setQuery] = useState('');
  const [showTemplates, setShowTemplates] = useState(false);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  const templateGroupCount = useMemo(
    () => groups.filter((g) => g.isEmptyTemplate).length,
    [groups]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groups
      .map((g, idx) => ({ group: g, idx }))
      .filter(({ group }) =>
        showTemplates ? group.isEmptyTemplate : !group.isEmptyTemplate
      )
      .filter(({ group }) => {
        if (!q) return true;
        return (
          group.title.toLowerCase().includes(q) ||
          group.sheets.some(
            (s) =>
              s.code.toLowerCase().includes(q) || s.title.toLowerCase().includes(q)
          )
        );
      });
  }, [groups, query, showTemplates]);

  // Lazily render real DWG thumbnails in small batches
  useEffect(() => {
    if (!open) return;
    const db = lessCadEngine.getDatabase();
    if (!db) return;

    const flatSheets = filtered.flatMap((x) => x.group.sheets);
    let cancelled = false;
    let idx = 0;

    const batch = () => {
      if (cancelled || idx >= flatSheets.length) return;
      const nextThumbs: Record<string, string> = {};
      const end = Math.min(flatSheets.length, idx + 4);
      for (; idx < end; idx++) {
        const s = flatSheets[idx];
        if (!thumbs[s.id]) {
          const url = renderCalcoThumbnail(db, s.id, `${s.code} · ${s.title}`, s.bounds, 220, 140);
          if (url) nextThumbs[s.id] = url;
        }
      }
      if (Object.keys(nextThumbs).length > 0) {
        setThumbs((prev) => ({ ...prev, ...nextThumbs }));
      }
      if (idx < flatSheets.length) {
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

  return (
    <div
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Selector de ejercicios y láminas"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86vh] w-full flex-col rounded-t-3xl border border-black/10 bg-white text-[#0B0F19] shadow-2xl sm:max-w-4xl sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-black/10 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold tracking-tight">
              Ejercicios del proyecto ({filtered.length})
            </h2>
            <p className="text-[11px] text-black/55">
              Jerarquía Proyecto → Ejercicio → Láminas · Miniaturas reales del DWG
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={activeGroupIdx <= 0}
              onClick={() => {
                if (activeGroupIdx > 0) {
                  onSelectGroupAndSheet(activeGroupIdx - 1, 0);
                  onClose();
                }
              }}
              className="flex h-9 items-center gap-1 rounded-xl border border-black/10 px-2.5 text-xs font-semibold hover:bg-black/5 disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ejercicio ant.</span>
            </button>
            <button
              type="button"
              disabled={activeGroupIdx >= groups.length - 1}
              onClick={() => {
                if (activeGroupIdx < groups.length - 1) {
                  onSelectGroupAndSheet(activeGroupIdx + 1, 0);
                  onClose();
                }
              }}
              className="flex h-9 items-center gap-1 rounded-xl border border-black/10 px-2.5 text-xs font-semibold hover:bg-black/5 disabled:opacity-35"
            >
              <span className="hidden sm:inline">Ejercicio sig.</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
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

        <div className="space-y-2 border-b border-black/10 px-4 py-2.5">
          {templateGroupCount > 0 && (
            <div className="flex items-center gap-1.5 rounded-xl bg-black/[0.04] p-1">
              <button
                type="button"
                onClick={() => setShowTemplates(false)}
                className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold transition ${
                  !showTemplates
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-black/65 hover:text-black'
                }`}
              >
                Ejercicios completos ({groups.length - templateGroupCount})
              </button>
              <button
                type="button"
                onClick={() => setShowTemplates(true)}
                className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold transition ${
                  showTemplates
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-black/65 hover:text-black'
                }`}
              >
                Plantillas originales ({templateGroupCount})
              </button>
            </div>
          )}
          <div className="flex items-center gap-2 rounded-xl border border-black/10 bg-black/[0.03] px-3 py-2">
            <Search className="h-4 w-4 text-black/45" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar ejercicio o número de lámina…"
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

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {filtered.map(({ group, idx }) => {
            const isCurrentGroup = idx === activeGroupIdx;
            return (
              <div
                key={group.id}
                className={`rounded-2xl border p-3 transition ${
                  isCurrentGroup
                    ? 'border-blue-600/50 bg-blue-50/40'
                    : 'border-black/10 bg-black/[0.015]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 min-w-[24px] items-center justify-center rounded-lg bg-slate-900 px-1.5 font-mono text-[11px] font-bold text-white">
                      {group.index}
                    </span>
                    <h3 className="text-xs font-bold text-[#0B0F19] sm:text-sm">
                      {group.title}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-black/55">
                    <span className="flex items-center gap-1">
                      <Layers className="h-3.5 w-3.5" />
                      {group.sheets.length} {group.sheets.length === 1 ? 'lámina' : 'láminas'}
                    </span>
                    <span>·</span>
                    <span>{group.totalEntities} ent.</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                  {group.sheets.map((sheet, sIdx) => {
                    const isCurrentSheet = isCurrentGroup && sIdx === activeSheetIdx;
                    const thumb = thumbs[sheet.id];
                    return (
                      <button
                        key={sheet.id}
                        type="button"
                        onClick={() => {
                          onSelectGroupAndSheet(idx, sIdx);
                          onClose();
                        }}
                        className={`group flex flex-col overflow-hidden rounded-xl border bg-white text-left transition ${
                          isCurrentSheet
                            ? 'border-blue-600 ring-2 ring-blue-600/25'
                            : 'border-black/10 hover:border-black/30 hover:shadow-sm'
                        }`}
                      >
                        <div className="relative flex h-24 w-full items-center justify-center overflow-hidden bg-white">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={sheet.code}
                              className="h-full w-full object-contain p-1 transition-transform duration-200 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="text-[10px] text-black/40">Cargando…</div>
                          )}
                          <span className="absolute top-1.5 left-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[9px] font-bold text-white">
                            {sheet.code}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {filtered.length === 0 && (
            <div className="py-10 text-center text-xs text-black/50">
              No se encontraron ejercicios que coincidan con «{query}».
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
