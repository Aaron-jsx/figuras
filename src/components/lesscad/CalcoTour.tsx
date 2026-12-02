import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, Lock, Ruler, Sparkles, X } from 'lucide-react';
import { AnimatedHand } from './AnimatedHand';

interface CalcoStep {
  id: string;
  title: string;
  message: string;
  targetSelector?: string;
  icon: typeof Sparkles;
}

const CALCO_STEPS: CalcoStep[] = [
  {
    id: 'pick',
    title: 'Tu mesa de luz',
    message: 'Tiquita, toca aquí para elegir el ejercicio que vas a calcar con su vista previa.',
    targetSelector: '[data-calco-tour="exercises"]',
    icon: Sparkles,
  },
  {
    id: 'scale',
    title: 'Escala y calibración',
    message: 'Enana, acá puedes calibrar tu pantalla con una regla y ajustar el tamaño para que te quepa en la hoja.',
    targetSelector: '[data-calco-tour="scale"]',
    icon: Ruler,
  },
  {
    id: 'care',
    title: 'Cuida la pantalla',
    message: 'Apoya el papel suavemente sobre la pantalla de tu portátil y evita presionar fuerte con el lápiz, ¿ok?',
    icon: Sparkles,
  },
  {
    id: 'lock',
    title: 'Mesa de luz limpia',
    message: 'Bot, cuando ya tengas todo acomodado, toca Bloquear para ocultar los botones. Para salir del bloqueo, pulsa Esc o mantén presionada la pantalla un segundo.',
    targetSelector: '[data-calco-tour="lock"]',
    icon: Lock,
  },
  {
    id: 'ready',
    title: '¡A calcar!',
    message: 'Listooo, ya puedes calcar tranquila.',
    icon: Sparkles,
  },
];

const CALCO_TOUR_KEY = 'lesscad:calco-tour-done';

export function isCalcoTourDone(): boolean {
  try {
    return localStorage.getItem(CALCO_TOUR_KEY) === '1';
  } catch {
    return false;
  }
}

interface CalcoTourProps {
  open: boolean;
  onClose: () => void;
}

export function CalcoTour({ open, onClose }: CalcoTourProps) {
  const [idx, setIdx] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const step = CALCO_STEPS[idx] ?? CALCO_STEPS[0];

  useEffect(() => {
    if (!open) return;
    if (!step.targetSelector) {
      setRect(null);
      return;
    }
    const update = () => {
      const el = document.querySelector(step.targetSelector!);
      if (el) {
        const r = el.getBoundingClientRect();
        setRect(r.width > 0 ? r : null);
      } else {
        setRect(null);
      }
    };
    update();
    const t = window.setTimeout(update, 160);
    window.addEventListener('resize', update);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', update);
    };
  }, [open, step.targetSelector]);

  const finish = () => {
    try {
      localStorage.setItem(CALCO_TOUR_KEY, '1');
    } catch {
      // Ignore
    }
    setIdx(0);
    onClose();
  };

  if (!open) return null;

  const Icon = step.icon;
  const isTouch =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768);

  return (
    <div className="pointer-events-none fixed inset-0 z-50">
      {rect && (
        <motion.div
          key={`calco-spot-${step.id}`}
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          className="pointer-events-none fixed rounded-2xl ring-2 ring-blue-600 shadow-[0_0_0_9999px_rgba(15,23,42,0.28)]"
          style={{
            left: rect.left - 4,
            top: rect.top - 4,
            width: rect.width + 8,
            height: rect.height + 8,
          }}
        />
      )}

      {rect && (
        <div
          className="pointer-events-none fixed z-50"
          style={{
            left: Math.max(36, Math.min(window.innerWidth - 36, rect.left + rect.width / 2)),
            top: rect.top > window.innerHeight * 0.5 ? rect.top - 48 : rect.bottom + 12,
            transform: 'translateX(-50%)',
          }}
        >
          <AnimatedHand gesture="point" isTouchDevice={isTouch} />
        </div>
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={step.id}
          initial={{ opacity: 0, transform: 'translate3d(0, 10px, 0) scale(0.97)' }}
          animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0) scale(1)' }}
          exit={{ opacity: 0, transform: 'translate3d(0, -6px, 0) scale(0.97)' }}
          transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
          className="pointer-events-auto fixed top-1/2 left-1/2 z-50 w-[min(90vw,360px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-900/15 bg-white p-4 text-[#0B0F19] shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600/10 text-blue-600">
                <Icon className="h-4 w-4" />
              </span>
              <span className="font-mono-tabular text-[11px] font-bold uppercase opacity-70">
                {step.title} · {idx + 1}/{CALCO_STEPS.length}
              </span>
            </div>
            <button
              type="button"
              onClick={finish}
              aria-label="Saltar tutorial de calco"
              className="rounded-lg p-1.5 opacity-60 hover:bg-slate-100 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mt-3 text-[13.5px] leading-relaxed font-medium">
            {step.message}
          </p>

          <div className="mt-4 flex items-center justify-between">
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => setIdx((i) => Math.max(0, i - 1))}
              className="min-h-[36px] rounded-xl border border-slate-900/12 px-3 text-xs font-semibold disabled:opacity-35"
            >
              Atrás
            </button>

            {idx === CALCO_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={finish}
                className="min-h-[36px] rounded-xl bg-blue-600 px-4 text-xs font-bold text-white"
              >
                Empezar a calcar
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIdx((i) => i + 1)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white"
              >
                <span>Siguiente</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
