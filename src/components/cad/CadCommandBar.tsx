import { useMemo, useState } from 'react';
import { Terminal } from 'lucide-react';
import { CAD_COMMAND_CATALOG } from '../../cad/commandParser';

interface CadCommandBarProps {
  statusMessage: string;
  onExecuteCommand: (raw: string) => void;
}

export function CadCommandBar({
  statusMessage,
  onExecuteCommand,
}: CadCommandBarProps) {
  const [input, setInput] = useState('');
  const [focused, setFocused] = useState(false);

  const suggestions = useMemo(() => {
    const q = input.trim().toUpperCase().split(/\s+/)[0] ?? '';
    if (!q || input.includes(' ')) return [];
    return CAD_COMMAND_CATALOG.filter(
      (c) =>
        c.cmd.startsWith(q) || c.aliases.some((a) => a.startsWith(q)),
    ).slice(0, 5);
  }, [input]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    onExecuteCommand(input);
    setInput('');
  };

  return (
    <div className="relative border-t border-slate-200 bg-white px-3 py-1.5">
      {focused && suggestions.length > 0 && (
        <div className="absolute bottom-full left-3 z-30 mb-1 w-[min(420px,calc(100vw-24px))] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
          {suggestions.map((entry) => (
            <button
              key={entry.cmd}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setInput(`${entry.cmd} `);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-slate-100"
            >
              <span>
                <strong className="font-mono-tabular text-[#1E40AF]">
                  {entry.cmd}
                </strong>{' '}
                <span className="text-slate-600">· {entry.description}</span>
              </span>
              <span className="font-mono-tabular hidden text-[10px] text-slate-400 sm:inline">
                {entry.usage}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <form onSubmit={handleSubmit} className="flex min-w-0 flex-1 items-center gap-2">
          <Terminal className="h-3.5 w-3.5 shrink-0 text-[#1E40AF]" />
          <label htmlFor="cad-cli-input" className="sr-only">
            Línea de comandos CAD
          </label>
          <input
            id="cad-cli-input"
            type="text"
            value={input}
            onFocus={() => setFocused(true)}
            onBlur={() => setTimeout(() => setFocused(false), 120)}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Comando o coords (ej. LINE 0,0 80,40 · CIRCLE 0,0 20 · EXTRUDE · UNION)"
            className="font-mono-tabular min-w-0 flex-1 bg-transparent text-xs text-[#0B0F19] outline-none placeholder:text-slate-400"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#0B0F19] px-2.5 py-1 text-[11px] font-semibold text-white"
          >
            Ejecutar
          </button>
        </form>

        <p
          data-testid="cad-status-msg"
          className="truncate border-t border-slate-100 pt-1 text-[11px] font-medium text-slate-600 sm:max-w-[380px] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-3"
        >
          {statusMessage}
        </p>
      </div>
    </div>
  );
}
