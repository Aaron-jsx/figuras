import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Command,
  Compass,
  FolderKanban,
  Layers,
  Maximize2,
  MousePointer2,
  PenTool,
  Scissors,
  Search,
  Sliders,
  X,
} from 'lucide-react';

export interface CadCommandAction {
  id: string;
  label: string;
  category: 'Dibujo 2D' | 'Modificar' | 'Modelado 3D' | 'Vista & Precisión' | 'Archivo';
  shortcut?: string;
  keywords?: string;
  onRun: () => void;
}

export interface CadCommandPaletteProps {
  open: boolean;
  actions: CadCommandAction[];
  onClose: () => void;
}

function categoryIcon(cat: CadCommandAction['category']) {
  switch (cat) {
    case 'Dibujo 2D':
      return PenTool;
    case 'Modificar':
      return Sliders;
    case 'Modelado 3D':
      return Box;
    case 'Vista & Precisión':
      return Compass;
    case 'Archivo':
      return FolderKanban;
    default:
      return Layers;
  }
}

export function CadCommandPalette({
  open,
  actions,
  onClose,
}: CadCommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => {
      const hay = `${a.label} ${a.category} ${a.keywords ?? ''} ${a.shortcut ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [actions, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [filtered.length]);

  if (!open) return null;

  const runAction = (action: CadCommandAction | undefined) => {
    if (!action) return;
    onClose();
    action.onRun();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos LessCAD"
      data-testid="cad-command-palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/45 px-3 pt-[max(12vh,64px)] pb-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] overflow-hidden rounded-2xl border border-slate-900/15 bg-white shadow-[0_24px_60px_rgba(15,23,42,0.28)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-[#1E40AF]" />
          <input
            ref={inputRef}
            type="text"
            aria-label="Buscar comando CAD"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((i) =>
                  filtered.length === 0 ? 0 : (i + 1) % filtered.length,
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) =>
                  filtered.length === 0
                    ? 0
                    : (i - 1 + filtered.length) % filtered.length,
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runAction(filtered[selectedIndex]);
              }
            }}
            placeholder="Buscar herramienta, operación 3D, vista o archivo…"
            className="min-w-0 flex-1 bg-transparent text-sm font-medium text-[#0B0F19] outline-none placeholder:text-slate-400"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar paleta de comandos"
            className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="cad-scroll max-h-[min(56vh,380px)] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs font-medium text-slate-500">
              No hay comandos que coincidan con “{query}”.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = categoryIcon(item.category);
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => runAction(item)}
                  className={`flex min-h-[42px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                    active
                      ? 'bg-[#0B0F19] text-white'
                      : 'text-[#0B0F19] hover:bg-slate-100'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-sky-300' : 'text-slate-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <span className="block truncate text-xs font-semibold">
                        {item.label}
                      </span>
                      <span
                        className={`block text-[10px] font-medium ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {item.category}
                      </span>
                    </div>
                  </div>
                  {item.shortcut && (
                    <span
                      className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                        active
                          ? 'bg-white/15 text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      {item.shortcut}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3.5 py-2 text-[10px] font-medium text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Command className="h-3 w-3" />
            <span>↑↓ navegar · Enter ejecutar · Esc cerrar</span>
          </span>
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <MousePointer2 className="h-3 w-3" />
            <Scissors className="h-3 w-3" />
            <Maximize2 className="h-3 w-3" />
            <span>{filtered.length} acciones</span>
          </span>
        </div>
      </div>
    </div>
  );
}
