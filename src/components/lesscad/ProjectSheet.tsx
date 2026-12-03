import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  CheckCircle2,
  FileCode2,
  FileText,
  FolderOpen,
  Layers,
  X,
} from 'lucide-react';
import type { CadEngineStats, CadTheme } from '../../lesscad/types';

export interface WorkspaceProjectItem {
  id: string;
  name: string;
  kind: 'dwg' | 'pdf';
  file?: File;
  url?: string;
}

interface ProjectSheetProps {
  open: boolean;
  theme: CadTheme;
  stats: CadEngineStats | null;
  projects: WorkspaceProjectItem[];
  activeProjectId: string;
  onSelectProject: (projectId: string) => void;
  onClose: () => void;
  onImportNewFile: () => void;
}

export function ProjectSheet({
  open,
  theme,
  stats,
  projects,
  activeProjectId,
  onSelectProject,
  onClose,
  onImportNewFile,
}: ProjectSheetProps) {
  const isDark = theme === 'dark';
  const surface = isDark
    ? 'bg-[#141820]/98 text-slate-100 border-white/10'
    : 'bg-[#FFFFFF]/98 text-[#0B0F19] border-slate-900/12';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const activeCardBg = isDark
    ? 'border-blue-500/45 bg-blue-500/12'
    : 'border-blue-700/30 bg-blue-50/80';
  const idleCardBg = isDark
    ? 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
    : 'border-slate-900/10 bg-slate-50/70 hover:bg-slate-100/80';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
          onClick={onClose}
        >
          <motion.aside
            role="dialog"
            aria-label="Proyectos de LessCAD"
            initial={{ opacity: 0, transform: 'translate3d(0, 24px, 0)' }}
            animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)' }}
            exit={{ opacity: 0, transform: 'translate3d(0, 16px, 0)' }}
            transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[82dvh] w-full flex-col rounded-t-3xl border shadow-2xl sm:max-w-md sm:rounded-2xl ${surface}`}
          >
            <div className="flex items-center justify-between border-b border-current/10 px-4 py-3.5">
              <div>
                <h2 className="text-sm font-bold tracking-tight">
                  Proyectos ({projects.length})
                </h2>
                <p className={`text-[11px] ${muted}`}>
                  Cambia entre planos DWG / DXF y proyectos PDF
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar selector de proyecto"
                className="tactile-btn flex h-10 w-10 items-center justify-center rounded-xl hover:bg-current/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5 overflow-y-auto p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
              {projects.map((proj) => {
                const isActive = proj.id === activeProjectId;
                const isPdf = proj.kind === 'pdf';
                return (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => {
                      onSelectProject(proj.id);
                      onClose();
                    }}
                    className={`w-full rounded-2xl border p-3.5 text-left transition ${
                      isActive ? activeCardBg : idleCardBg
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white ${
                            isPdf ? 'bg-amber-600' : 'bg-blue-600'
                          }`}
                        >
                          {isPdf ? (
                            <FileText className="h-5 w-5" />
                          ) : (
                            <FileCode2 className="h-5 w-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold">{proj.name}</p>
                          <p className={`font-mono-tabular mt-0.5 text-[11px] ${muted}`}>
                            {isPdf
                              ? `Proyecto PDF${
                                  proj.file
                                    ? ` · ${(proj.file.size / (1024 * 1024)).toFixed(2)} MB`
                                    : ''
                                }`
                              : stats
                              ? `${(stats.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB · ${
                                  stats.fromCache ? 'Caché local' : 'Cargado'
                                }`
                              : 'Archivo DWG real'}
                          </p>
                        </div>
                      </div>
                      {isActive && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-600" />
                      )}
                    </div>

                    {!isPdf && stats && (
                      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-current/10 pt-2.5 font-mono-tabular text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold">
                            {stats.modelEntityCount.toLocaleString('es-ES')}
                          </span>
                          <span className={muted}>ent.</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Layers className="h-3.5 w-3.5 opacity-65" />
                          <span className="font-bold">{stats.layerCount}</span>
                          <span className={muted}>capas</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <BookOpen className="h-3.5 w-3.5 opacity-65" />
                          <span className="font-bold">{stats.exerciseCount}</span>
                          <span className={muted}>lám.</span>
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}

              {/* Import New DWG / DXF / PDF */}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onImportNewFile();
                }}
                className="tactile-btn mt-1 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
              >
                <FolderOpen className="h-4 w-4" />
                <span>Abrir otro archivo DWG, DXF o PDF</span>
              </button>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
