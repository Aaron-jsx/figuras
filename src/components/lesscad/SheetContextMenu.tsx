import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  FileDown,
  Focus,
  Info,
  Layers,
  Maximize2,
  Ruler,
  SunMedium,
  X,
} from 'lucide-react';
import type { CalcoExerciseGroup } from '../../lesscad/calcoHierarchy';
import type { CadTheme, ExerciseSheet } from '../../lesscad/types';

interface SheetContextMenuProps {
  sheet: ExerciseSheet | null;
  anchor: { x: number; y: number } | null;
  theme: CadTheme;
  exerciseGroup: CalcoExerciseGroup | null;
  totalGroups: number;
  onClose: () => void;
  onOpenSheet: (sheet: ExerciseSheet) => void;
  onZoomToSheet: (sheet: ExerciseSheet) => void;
  onCalcar: (sheet: ExerciseSheet) => void;
  onExportPdf: (sheet: ExerciseSheet) => void;
  onOpenExerciseDrawer: () => void;
  onSelectSiblingSheet: (sheet: ExerciseSheet) => void;
}

export function SheetContextMenu({
  sheet,
  anchor,
  theme,
  exerciseGroup,
  totalGroups,
  onClose,
  onOpenSheet,
  onZoomToSheet,
  onCalcar,
  onExportPdf,
  onOpenExerciseDrawer,
  onSelectSiblingSheet,
}: SheetContextMenuProps) {
  const [showDetails, setShowDetails] = useState(false);

  if (!sheet || !anchor) return null;

  const isDark = theme === 'dark';
  const surface = isDark
    ? 'bg-[#141820]/96 text-slate-100 border-white/12'
    : 'bg-white/96 text-[#0B0F19] border-slate-900/12';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const wMm = Math.round((sheet.bounds.maxX - sheet.bounds.minX) * 10) / 10;
  const hMm = Math.round((sheet.bounds.maxY - sheet.bounds.minY) * 10) / 10;
  const siblingIdx = exerciseGroup
    ? exerciseGroup.sheets.findIndex((s) => s.id === sheet.id)
    : -1;

  // Clamp desktop popover position safely inside viewport
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const winH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const isMobile = winW < 640;
  const left = Math.max(12, Math.min(winW - 332, anchor.x + 12));
  const top = Math.max(12, Math.min(winH - 360, anchor.y - 24));

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-40"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      >
        <motion.div
          role="dialog"
          aria-label={`Opciones de ${sheet.code}`}
          initial={
            isMobile
              ? { opacity: 0, transform: 'translate3d(0, 24px, 0)' }
              : { opacity: 0, scale: 0.96 }
          }
          animate={
            isMobile
              ? { opacity: 1, transform: 'translate3d(0, 0px, 0)' }
              : { opacity: 1, scale: 1 }
          }
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => e.stopPropagation()}
          style={
            isMobile
              ? undefined
              : { position: 'fixed', left: `${left}px`, top: `${top}px`, width: '320px' }
          }
          className={`${
            isMobile
              ? 'fixed inset-x-0 bottom-0 rounded-t-3xl border-t p-4 pb-[max(18px,env(safe-area-inset-bottom))]'
              : 'rounded-2xl border p-3.5'
          } shadow-2xl backdrop-blur-md ${surface}`}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-blue-600 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                  {sheet.code}
                </span>
                {exerciseGroup && (
                  <span className={`font-mono text-[10px] font-semibold ${muted}`}>
                    Ej. {exerciseGroup.index}/{totalGroups}
                    {siblingIdx >= 0 && ` · Lám. ${siblingIdx + 1}/${exerciseGroup.sheets.length}`}
                  </span>
                )}
                {sheet.isEmptyTemplate && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-600">
                    Plantilla
                  </span>
                )}
              </div>
              <h3 className="mt-1 line-clamp-2 text-xs font-bold leading-snug">
                {sheet.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar menú de lámina"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl hover:bg-current/8"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Primary Prominent Action: CALCAR */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onCalcar(sheet);
            }}
            className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-amber-600 active:scale-[0.99]"
          >
            <SunMedium className="h-4 w-4" />
            <span>Calcar esta lámina</span>
          </button>

          {/* Secondary Actions Grid */}
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSheet(sheet);
              }}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-current/12 px-2.5 text-[11px] font-semibold hover:bg-current/6"
            >
              <Focus className="h-3.5 w-3.5 text-blue-600" />
              <span>Abrir lámina</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onZoomToSheet(sheet);
              }}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-current/12 px-2.5 text-[11px] font-semibold hover:bg-current/6"
            >
              <Maximize2 className="h-3.5 w-3.5 text-blue-600" />
              <span>Ampliar</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onExportPdf(sheet);
              }}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-current/12 px-2.5 text-[11px] font-semibold hover:bg-current/6"
            >
              <FileDown className="h-3.5 w-3.5 text-blue-600" />
              <span>Exportar a PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenExerciseDrawer();
              }}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-current/12 px-2.5 text-[11px] font-semibold hover:bg-current/6"
            >
              <BookOpen className="h-3.5 w-3.5 text-blue-600" />
              <span>Ver ejercicio</span>
            </button>
          </div>

          {/* Dimensions & Info Toggle */}
          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold hover:bg-current/6 ${muted}`}
            >
              <Ruler className="h-3.5 w-3.5" />
              <span>
                {wMm} × {hMm} mm
              </span>
              <Info className="ml-1 h-3 w-3 opacity-70" />
            </button>
            <span className={`font-mono text-[10px] ${muted}`}>
              {sheet.geometryCount ?? sheet.entityCount} ent.
            </span>
          </div>

          {showDetails && (
            <div className="mt-2 rounded-xl border border-current/10 bg-current/[0.03] p-2.5 text-[11px] space-y-1">
              <div className="flex justify-between">
                <span className={muted}>ID único:</span>
                <span className="font-mono font-semibold">{sheet.id}</span>
              </div>
              <div className="flex justify-between">
                <span className={muted}>Dimensiones:</span>
                <span className="font-mono font-semibold">
                  {wMm} × {hMm} mm
                </span>
              </div>
              <div className="flex justify-between">
                <span className={muted}>Geometría útil:</span>
                <span className="font-mono font-semibold">
                  {sheet.geometryCount ?? sheet.entityCount} entidades
                </span>
              </div>
            </div>
          )}

          {/* Sibling Sheets in Same Exercise */}
          {exerciseGroup && exerciseGroup.sheets.length > 1 && (
            <div className="mt-2.5 border-t border-current/10 pt-2">
              <p className={`mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider ${muted}`}>
                <Layers className="h-3 w-3" />
                Otras láminas de este ejercicio
              </p>
              <div className="flex flex-wrap gap-1">
                {exerciseGroup.sheets.map((sib) => {
                  const isCurrent = sib.id === sheet.id;
                  return (
                    <button
                      key={sib.id}
                      type="button"
                      onClick={() => onSelectSiblingSheet(sib)}
                      className={`rounded-lg px-2 py-1 text-[10px] font-bold transition ${
                        isCurrent
                          ? 'bg-blue-600 text-white'
                          : 'bg-current/6 hover:bg-current/12'
                      }`}
                    >
                      {sib.code}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
