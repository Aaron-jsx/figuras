import { useState } from 'react';
import {
  Circle,
  Copy,
  CornerDownLeft,
  Eraser,
  Minus,
  Move,
  PenTool,
  Redo2,
  RotateCw,
  Scaling,
  Scissors,
  Square,
  Terminal,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type { ActiveCommandPrompt, CadTheme } from '../../lesscad/types';

interface EditPaletteProps {
  theme: CadTheme;
  activePrompt: ActiveCommandPrompt | null;
  onRunCommand: (cmd: string) => void;
  onCancelCommand: () => void;
}

const DRAW_TOOLS = [
  { id: 'LINE', label: 'Línea', icon: Minus },
  { id: 'PLINE', label: 'Polilínea', icon: PenTool },
  { id: 'RECTANG', label: 'Rectángulo', icon: Square },
  { id: 'CIRCLE', label: 'Círculo', icon: Circle },
  { id: 'MTEXT', label: 'Texto', icon: Type },
] as const;

const MODIFY_TOOLS = [
  { id: 'MOVE', label: 'Mover', icon: Move },
  { id: 'COPY', label: 'Copiar', icon: Copy },
  { id: 'ROTATE', label: 'Rotar', icon: RotateCw },
  { id: 'SCALE', label: 'Escalar', icon: Scaling },
  { id: 'TRIM', label: 'Recortar', icon: Scissors },
  { id: 'ERASE', label: 'Borrar', icon: Eraser },
  { id: 'UNDO', label: 'Deshacer', icon: Undo2 },
  { id: 'REDO', label: 'Rehacer', icon: Redo2 },
] as const;

export function EditPalette({
  theme,
  activePrompt,
  onRunCommand,
  onCancelCommand,
}: EditPaletteProps) {
  const [cmdText, setCmdText] = useState('');
  const [showCli, setShowCli] = useState(false);

  const isDark = theme === 'dark';
  const surface = isDark
    ? 'bg-[#141820]/94 text-slate-100 border-white/12'
    : 'bg-white/94 text-[#0B0F19] border-slate-900/12';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = cmdText.trim();
    if (!trimmed) return;
    onRunCommand(trimmed);
    setCmdText('');
  };

  return (
    <>
      {/* Active CAD Command Prompt Banner */}
      {activePrompt && (
        <div className="pointer-events-auto fixed top-[calc(env(safe-area-inset-top)+116px)] left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-blue-600/30 bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg sm:top-[116px]">
          <span className="font-mono-tabular font-bold uppercase">
            {activePrompt.commandName}
          </span>
          <span className="hidden text-blue-100 sm:inline">·</span>
          <span className="max-w-[210px] truncate sm:max-w-none">
            {activePrompt.message}
          </span>
          <button
            type="button"
            onClick={onCancelCommand}
            aria-label="Cancelar comando"
            className="ml-1 flex h-6 w-6 items-center justify-center rounded-md bg-white/15 hover:bg-white/25"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Floating Edit Tools Bar */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+72px)] z-30 flex flex-col items-center gap-2 px-3 sm:bottom-[76px]">
        {showCli && (
          <form
            onSubmit={handleSubmit}
            className={`pointer-events-auto flex w-full max-w-md items-center gap-1.5 rounded-xl border px-2.5 py-1.5 shadow-lg ${surface}`}
          >
            <Terminal className="h-4 w-4 shrink-0 opacity-60" />
            <input
              type="text"
              value={cmdText}
              onChange={(e) => setCmdText(e.target.value)}
              placeholder="Comando CAD (ej. LINE, CIRCLE, DI, Z)…"
              className="font-mono-tabular min-w-0 flex-1 bg-transparent text-xs outline-none"
              autoCapitalize="characters"
              autoCorrect="off"
            />
            <button
              type="submit"
              aria-label="Ejecutar comando"
              className="tactile-btn flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white"
            >
              <CornerDownLeft className="h-3.5 w-3.5" />
            </button>
          </form>
        )}

        <div
          className={`pointer-events-auto no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border p-1 shadow-xl ${surface}`}
        >
          {DRAW_TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onRunCommand(tool.id)}
                title={tool.label}
                className="tactile-btn flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-semibold hover:bg-current/8"
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                <span className="hidden md:inline">{tool.label}</span>
              </button>
            );
          })}

          <div className="mx-0.5 h-5 w-px shrink-0 bg-current/15" aria-hidden="true" />

          {MODIFY_TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onRunCommand(tool.id)}
                title={tool.label}
                className="tactile-btn flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-semibold hover:bg-current/8"
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                <span className="hidden lg:inline">{tool.label}</span>
              </button>
            );
          })}

          <div className="mx-0.5 h-5 w-px shrink-0 bg-current/15" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setShowCli((v) => !v)}
            title="Línea de comandos"
            className={`tactile-btn flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl px-2.5 text-[11px] font-semibold ${
              showCli ? 'bg-blue-600 text-white' : 'hover:bg-current/8'
            }`}
          >
            <Terminal className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">CLI</span>
          </button>
        </div>
      </div>
    </>
  );
}
