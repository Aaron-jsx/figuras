import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Camera, Check, FileDown, Focus, Search, SunMedium, X } from 'lucide-react';
import type { CadTheme, ExerciseSheet } from '../../lesscad/types';

interface ExercisesSheetProps {
  open: boolean;
  theme: CadTheme;
  exercises: ExerciseSheet[];
  activeExerciseId: string | null;
  externalFilterQuery?: string | null;
  onClose: () => void;
  onSelectExercise: (exercise: ExerciseSheet) => void;
  onExportExercises: (ids: string[]) => void;
  onOpenInCalco?: (exercise: ExerciseSheet) => void;
  onOpenVision?: () => void;
}

export function ExercisesSheet({
  open,
  theme,
  exercises,
  activeExerciseId,
  externalFilterQuery,
  onClose,
  onSelectExercise,
  onExportExercises,
  onOpenInCalco,
  onOpenVision,
}: ExercisesSheetProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (externalFilterQuery) {
      setQuery(externalFilterQuery);
    }
  }, [externalFilterQuery]);
  const [activeTag, setActiveTag] = useState<string>('ALL');
  const [showTemplates, setShowTemplates] = useState(false);
  const [multiMode, setMultiMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const templateCount = useMemo(
    () => exercises.filter((ex) => ex.isEmptyTemplate).length,
    [exercises]
  );

  const scopedExercises = useMemo(
    () =>
      exercises.filter((ex) =>
        showTemplates ? Boolean(ex.isEmptyTemplate) : !ex.isEmptyTemplate
      ),
    [exercises, showTemplates]
  );

  const quickTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ex of scopedExercises) {
      const m = ex.code.match(/^(LAMINA|LÁMINA)\s*\d+/i);
      const tag = m ? m[0].toUpperCase().replace('LÁMINA', 'LAMINA') : null;
      if (tag) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0], 'es', { numeric: true }))
      .slice(0, 8)
      .map(([tag]) => tag);
  }, [scopedExercises]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedExercises.filter((ex) => {
      if (activeTag !== 'ALL') {
        const normalizedCode = ex.code.toUpperCase().replace('LÁMINA', 'LAMINA');
        if (!normalizedCode.includes(activeTag)) return false;
      }
      if (!q) return true;
      return (
        ex.code.toLowerCase().includes(q) ||
        ex.title.toLowerCase().includes(q) ||
        (ex.subtitle?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [scopedExercises, query, activeTag]);

  const isDark = theme === 'dark';
  const surface = isDark
    ? 'bg-[#141820]/98 text-slate-100 border-white/10'
    : 'bg-[#FFFFFF]/98 text-[#0B0F19] border-slate-900/12';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const inputBg = isDark
    ? 'bg-white/5 border-white/10 text-slate-100 placeholder:text-slate-500'
    : 'bg-slate-100/80 border-slate-900/10 text-slate-900 placeholder:text-slate-400';

  const toggleSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 sm:items-center sm:justify-end sm:p-4"
          onClick={onClose}
        >
          <motion.aside
            role="dialog"
            aria-label="Ejercicios y láminas del plano"
            initial={{ opacity: 0, transform: 'translate3d(0, 24px, 0)' }}
            animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)' }}
            exit={{ opacity: 0, transform: 'translate3d(0, 16px, 0)' }}
            transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[84dvh] w-full flex-col rounded-t-3xl border shadow-2xl sm:h-[calc(100dvh-2rem)] sm:max-h-none sm:w-[390px] sm:rounded-2xl ${surface}`}
          >
        <div className="flex items-center justify-between border-b border-current/10 px-4 py-3.5">
          <div>
            <h2 className="text-sm font-bold tracking-tight">
              Ejercicios y láminas
            </h2>
            <p className={`font-mono-tabular text-[11px] ${muted}`}>
              {exercises.length} láminas detectadas en Model
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setMultiMode((v) => !v);
                setSelectedIds([]);
              }}
              className={`tactile-btn min-h-[38px] rounded-xl border px-2.5 text-[11px] font-semibold ${
                multiMode
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-current/12 hover:bg-current/5'
              }`}
            >
              {multiMode ? 'Cancelar lote' : 'Lote PDF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel de ejercicios"
              className="tactile-btn flex h-10 w-10 items-center justify-center rounded-xl hover:bg-current/5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-2 border-b border-current/10 px-4 py-2.5">
          <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search
                  className={`pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 ${muted}`}
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar lámina o tema…"
                  className={`w-full rounded-xl border py-2.5 pr-3 pl-9 text-sm outline-none focus:ring-2 focus:ring-blue-500/40 ${inputBg}`}
                />
              </div>
              {onOpenVision && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenVision();
                  }}
                  title="Buscar con cámara (LessCAD Vision)"
                  className="tactile-btn flex h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white shadow-sm hover:bg-slate-800 dark:bg-amber-500 dark:text-black"
                >
                  <Camera className="h-4 w-4" />
                  <span className="hidden sm:inline">Buscar con cámara</span>
                </button>
              )}
            </div>

          {templateCount > 0 && (
            <div className="flex items-center gap-1.5 rounded-xl bg-current/5 p-1">
              <button
                type="button"
                onClick={() => {
                  setShowTemplates(false);
                  setActiveTag('ALL');
                }}
                className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold transition ${
                  !showTemplates ? 'bg-blue-600 text-white shadow-sm' : 'opacity-70 hover:opacity-100'
                }`}
              >
                Ejercicios completos ({exercises.length - templateCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowTemplates(true);
                  setActiveTag('ALL');
                }}
                className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold transition ${
                  showTemplates ? 'bg-slate-800 text-white shadow-sm' : 'opacity-70 hover:opacity-100'
                }`}
              >
                Plantillas originales ({templateCount})
              </button>
            </div>
          )}

          {quickTags.length > 0 && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setActiveTag('ALL')}
                className={`tactile-btn shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                  activeTag === 'ALL'
                    ? 'bg-blue-600 text-white'
                    : 'bg-current/6 opacity-75 hover:opacity-100'
                }`}
              >
                Todas
              </button>
              {quickTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setActiveTag(tag)}
                  className={`tactile-btn font-mono-tabular shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    activeTag === tag
                      ? 'bg-blue-600 text-white'
                      : 'bg-current/6 opacity-75 hover:opacity-100'
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="cad-scroll flex-1 space-y-1.5 overflow-y-auto p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-2.5 py-12 text-center">
              <Search className={`h-6 w-6 opacity-40 ${muted}`} />
              <p className={`text-xs font-medium ${muted}`}>
                No se encontraron láminas para «{query}».
              </p>
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="tactile-btn rounded-xl border border-current/15 px-3 py-1.5 text-[11px] font-semibold hover:bg-current/5"
                >
                  Limpiar búsqueda
                </button>
              )}
            </div>
          ) : (
            filtered.map((ex) => {
              const isActive = activeExerciseId === ex.id;
              const isChecked = selectedIds.includes(ex.id);
              return (
                <div
                  key={ex.id}
                  className={`flex items-center gap-2 rounded-xl border p-2.5 transition-colors ${
                    isActive && !multiMode
                      ? isDark
                        ? 'border-blue-500/50 bg-blue-500/15'
                        : 'border-blue-700/35 bg-blue-50'
                      : isDark
                        ? 'border-white/8 bg-white/[0.03] hover:bg-white/[0.06]'
                        : 'border-slate-900/8 bg-slate-50/70 hover:bg-slate-100/80'
                  }`}
                >
                  {multiMode && (
                    <button
                      type="button"
                      onClick={() => toggleSelection(ex.id)}
                      aria-label={`Seleccionar ${ex.code}`}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                        isChecked
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-current/20'
                      }`}
                    >
                      {isChecked && <Check className="h-4 w-4" />}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (multiMode) {
                        toggleSelection(ex.id);
                      } else {
                        onSelectExercise(ex);
                        onClose();
                      }
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular rounded-md bg-current/8 px-1.5 py-0.5 text-[10px] font-bold tracking-wide">
                        #{String(ex.index).padStart(2, '0')} · {ex.code}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs font-semibold leading-snug">
                      {ex.title}
                    </p>
                    {ex.subtitle && (
                      <p className={`mt-0.5 truncate text-[11px] ${muted}`}>
                        {ex.subtitle}
                      </p>
                    )}
                  </button>

                  {!multiMode && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectExercise(ex);
                          onClose();
                        }}
                        title="Ver ejercicio en el plano"
                        aria-label={`Ver ${ex.code}`}
                        className="tactile-btn inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-blue-600/12 px-2.5 text-[11px] font-bold text-blue-600 hover:bg-blue-600/20"
                      >
                        <Focus className="h-3.5 w-3.5 shrink-0" />
                        <span>Ver</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onExportExercises([ex.id])}
                        title="Exportar a PDF"
                        aria-label={`Exportar ${ex.code} a PDF`}
                        className="tactile-btn inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-current/12 px-2.5 text-[11px] font-semibold hover:bg-current/8"
                      >
                        <FileDown className="h-3.5 w-3.5 shrink-0" />
                        <span>PDF</span>
                      </button>
                      {onOpenInCalco && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenInCalco(ex);
                            onClose();
                          }}
                          title="Abrir en Modo Calco (mesa de luz)"
                          aria-label={`Calcar ${ex.code}`}
                          className="tactile-btn inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/12 px-2.5 text-[11px] font-bold text-amber-700 hover:bg-amber-500/20"
                        >
                          <SunMedium className="h-3.5 w-3.5 shrink-0" />
                          <span>Calco</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {multiMode && (
          <div className="border-t border-current/10 p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={() => onExportExercises(selectedIds)}
              className="tactile-btn flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white disabled:opacity-40"
            >
              <FileDown className="h-4 w-4" />
              Exportar {selectedIds.length} {selectedIds.length === 1 ? 'lámina' : 'láminas'} a PDF
            </button>
          </div>
        )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
