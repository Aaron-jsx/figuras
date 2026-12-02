import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ChevronRight, RotateCcw, Sparkles, X } from 'lucide-react';
import type { CadTheme } from '../../lesscad/types';
import { AnimatedHand, type HandGesture } from './AnimatedHand';

export type TourStepId =
  | 'welcome'
  | 'zoom'
  | 'pan'
  | 'project'
  | 'layouts'
  | 'exercises'
  | 'measure'
  | 'back-to-pan'
  | 'reset'
  | 'export'
  | 'install'
  | 'done';

interface TourStepConfig {
  id: TourStepId;
  title: string;
  messageMobile: string;
  messageDesktop: string;
  targetSelector?: string;
  gesture: HandGesture;
  interactive: boolean;
  praise?: string;
}

const TOUR_STEPS: TourStepConfig[] = [
  {
    id: 'welcome',
    title: 'Bienvenida',
    messageMobile: 'Holaaa, tiquita. Bienvenida a LessCAD, tu propio espacio de arquitectura.',
    messageDesktop: 'Holaaa, tiquita. Bienvenida a LessCAD, tu propio espacio de arquitectura.',
    gesture: 'point',
    interactive: false,
  },
  {
    id: 'zoom',
    title: 'Zoom',
    messageMobile: 'A ver, bot, separa los deditos para hacer zoom y ver mejor tus planos.',
    messageDesktop: 'A ver, bot, gira la rueda del ratón sobre el plano para hacer zoom y ver cada detalle.',
    gesture: 'pinch',
    interactive: true,
    praise: 'Esoo, tiquita.',
  },
  {
    id: 'pan',
    title: 'Mover el plano',
    messageMobile: 'Enana, puedes mover el plano con un dedito. No es tan complicado JAJAJA.',
    messageDesktop: 'Enana, arrastra el plano con el ratón para moverte por todas las láminas. No es tan complicado JAJAJA.',
    gesture: 'drag',
    interactive: true,
    praise: 'JAJAJA, tampoco era tan difícil.',
  },
  {
    id: 'project',
    title: 'Cambiar de proyecto',
    messageMobile: 'Tiquita, acá puedes cambiar de proyecto cuando tengas otros trabajos.',
    messageDesktop: 'Tiquita, acá arriba puedes cambiar de proyecto cuando tengas otros trabajos.',
    targetSelector: '[data-tour="project-selector"]',
    gesture: 'point',
    interactive: true,
    praise: 'Muy bien, arquitecta.',
  },
  {
    id: 'layouts',
    title: 'Vistas y presentaciones',
    messageMobile: 'Y acá cambias entre el plano completo (Model) y las presentaciones armadas como hojas de entrega, tiquita.',
    messageDesktop: 'Y acá cambias entre el plano completo (Model) y las presentaciones armadas como hojas de entrega, tiquita.',
    targetSelector: '[data-tour="layout-selector"]',
    gesture: 'point',
    interactive: true,
    praise: 'Esoo, tiquita.',
  },
  {
    id: 'exercises',
    title: 'Filtrar ejercicios',
    messageMobile: 'Bot, en esta parte puedes filtrar los ejercicios para encontrar el que necesitas.',
    messageDesktop: 'Bot, en esta parte puedes filtrar los ejercicios para encontrar rápido la lámina que necesitas.',
    targetSelector: '[data-tour="exercises-btn"]',
    gesture: 'point',
    interactive: true,
    praise: 'Viste que sí podías, bot.',
  },
  {
    id: 'measure',
    title: 'Mediciones reales',
    messageMobile: 'Acá puedes medir distancias, áreas y ángulos. Hasta hice que funcione de verdad para que después no te quejes.',
    messageDesktop: 'Acá puedes medir distancias, áreas y ángulos. Hasta hice que funcione de verdad para que después no te quejes.',
    targetSelector: '[data-tour="measure-btn"]',
    gesture: 'point',
    interactive: true,
    praise: 'Esoo, tiquita.',
  },
  {
    id: 'back-to-pan',
    title: 'Volver a mover',
    messageMobile: 'Si quieres dejar de medir y volver a mover el plano, toca acá, enana.',
    messageDesktop: 'Si quieres dejar de medir y volver a mover el plano, toca acá o presiona Esc, enana.',
    targetSelector: '[data-tour="back-to-pan-btn"], [data-tour="measure-btn"]',
    gesture: 'point',
    interactive: false,
  },
  {
    id: 'reset',
    title: 'Restaurar vista',
    messageMobile: 'Si te pierdes en el plano, toca este botoncito y regresas a la vista inicial.',
    messageDesktop: 'Si te pierdes en el plano, toca este botoncito y regresas a la vista inicial.',
    targetSelector: '[data-tour="reset-btn"]',
    gesture: 'point',
    interactive: true,
    praise: 'Muy bien, arquitecta.',
  },
  {
    id: 'export',
    title: 'Exportar a PDF',
    messageMobile: 'Desde acá puedes descargar tus trabajos en PDF, arquitecta.',
    messageDesktop: 'Desde acá puedes descargar tus trabajos en PDF vectorial o imagen, arquitecta.',
    targetSelector: '[data-tour="export-btn"]',
    gesture: 'point',
    interactive: false,
  },
  {
    id: 'install',
    title: 'Instalar como app',
    messageMobile: 'Y si quieres tener LessCAD directo en tu celular como una app, entra acá y toca «Instalar aplicación».',
    messageDesktop: 'Y si quieres instalar LessCAD en tu compu como aplicación, entra acá y toca «Instalar aplicación».',
    targetSelector: '[data-tour="more-btn"]',
    gesture: 'point',
    interactive: false,
  },
  {
    id: 'done',
    title: '¡Lista!',
    messageMobile: 'Listooo, ya sabes utilizar LessCAD. Ahora sí, a hacer esos trabajitos.',
    messageDesktop: 'Listooo, ya sabes utilizar LessCAD. Ahora sí, a hacer esos trabajitos.',
    gesture: 'point',
    interactive: false,
  },
];

const STORAGE_COMPLETED_KEY = 'lesscad:tour-completed';
const STORAGE_STEP_KEY = 'lesscad:tour-step';

export function getSavedTourStep(): number {
  try {
    const raw = localStorage.getItem(STORAGE_STEP_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) && num >= 0 && num < TOUR_STEPS.length ? num : 0;
  } catch {
    return 0;
  }
}

export function isTourCompleted(): boolean {
  try {
    return localStorage.getItem(STORAGE_COMPLETED_KEY) === '1';
  } catch {
    return false;
  }
}

interface InteractiveTourProps {
  open: boolean;
  theme: CadTheme;
  completedActionSignal: { stepId: TourStepId; seq: number } | null;
  onClose: (completed: boolean) => void;
  onStepChange?: (stepId: TourStepId) => void;
}

export function InteractiveTour({
  open,
  theme,
  completedActionSignal,
  onClose,
  onStepChange,
}: InteractiveTourProps) {
  const [stepIdx, setStepIdx] = useState<number>(() => getSavedTourStep());
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const [praiseMsg, setPraiseMsg] = useState<string | null>(null);
  const [replayKey, setReplayKey] = useState(0);

  const isTouchDevice = useMemo(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768;
  }, []);

  const step = TOUR_STEPS[stepIdx] ?? TOUR_STEPS[0];

  const updateRect = useCallback(() => {
    if (!open || !step.targetSelector) {
      setTargetRect(null);
      return;
    }
    const selectors = step.targetSelector.split(',').map((s) => s.trim());
    let found: Element | null = null;
    for (const sel of selectors) {
      const candidates = document.querySelectorAll(sel);
      for (const el of candidates) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          found = el;
          break;
        }
      }
      if (found) break;
    }
    setTargetRect(found ? found.getBoundingClientRect() : null);
  }, [open, step.targetSelector]);

  useEffect(() => {
    if (!open) return;
    onStepChange?.(step.id);
    try {
      localStorage.setItem(STORAGE_STEP_KEY, String(stepIdx));
    } catch {
      // Ignore
    }
    updateRect();
    const t1 = window.setTimeout(updateRect, 120);
    const t2 = window.setTimeout(updateRect, 380);
    window.addEventListener('resize', updateRect);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', updateRect);
    };
  }, [open, step.id, stepIdx, updateRect, onStepChange]);

  // Listen to real user action completions from LessCadWorkspace
  useEffect(() => {
    if (!open || !completedActionSignal) return;
    if (completedActionSignal.stepId !== step.id) return;

    if (step.praise) {
      setPraiseMsg(step.praise);
    }
    const timer = window.setTimeout(() => {
      setPraiseMsg(null);
      if (stepIdx < TOUR_STEPS.length - 1) {
        setStepIdx((i) => i + 1);
      } else {
        finishTour(true);
      }
    }, 950);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedActionSignal?.seq]);

  const finishTour = (completed: boolean) => {
    try {
      if (completed) {
        localStorage.setItem(STORAGE_COMPLETED_KEY, '1');
        localStorage.removeItem(STORAGE_STEP_KEY);
      }
    } catch {
      // Ignore
    }
    onClose(completed);
  };

  if (!open) return null;

  const isDark = theme === 'dark';
  const cardBg = isDark
    ? 'bg-[#141820]/96 text-slate-100 border-white/14'
    : 'bg-white/96 text-[#0B0F19] border-slate-900/12';

  // Position the dialog bubble away from the highlighted element so it never blocks interaction
  const isTargetInBottomHalf = targetRect
    ? targetRect.top > window.innerHeight * 0.5
    : false;
  const isTargetInCenter = !targetRect;

  const bubblePositionClass = isTargetInCenter
    ? 'top-[calc(max(12px,env(safe-area-inset-top))+106px)] lg:top-[128px]'
    : isTargetInBottomHalf
      ? 'top-[calc(max(12px,env(safe-area-inset-top))+106px)] lg:top-[128px]'
      : 'bottom-[calc(max(16px,env(safe-area-inset-bottom))+76px)] sm:bottom-[86px]';

  // Calculate hand overlay coordinates
  const handStyle: React.CSSProperties = targetRect
    ? {
        left: Math.max(
          36,
          Math.min(window.innerWidth - 36, targetRect.left + targetRect.width / 2)
        ),
        top:
          targetRect.top > window.innerHeight * 0.55
            ? targetRect.top - 48
            : targetRect.bottom + 14,
        transform: 'translateX(-50%)',
      }
    : {
        left: '50%',
        top: '56%',
        transform: 'translate(-50%, -50%)',
      };

  const progressPct = Math.round(((stepIdx + 1) / TOUR_STEPS.length) * 100);

  return (
    <div className="pointer-events-none fixed inset-0 z-40">
      {/* Subtle Spotlight Ring around real target without blocking pointer events */}
      {targetRect && (
        <motion.div
          key={`spot-${step.id}`}
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
          className="pointer-events-none fixed rounded-2xl ring-2 ring-blue-500 shadow-[0_0_0_9999px_rgba(7,9,13,0.34)]"
          style={{
            left: targetRect.left - 5,
            top: targetRect.top - 5,
            width: targetRect.width + 10,
            height: targetRect.height + 10,
          }}
        />
      )}

      {/* Animated White Hand / Cursor */}
      <div className="pointer-events-none fixed z-40" style={handStyle}>
        <AnimatedHand
          gesture={step.gesture}
          isTouchDevice={isTouchDevice}
          replayKey={replayKey}
        />
      </div>

      {/* Expressive Coach Bubble */}
      <AnimatePresence mode="wait">
        <motion.div
          key={step.id}
          initial={{ opacity: 0, transform: 'translate3d(0, 10px, 0) scale(0.97)' }}
          animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0) scale(1)' }}
          exit={{ opacity: 0, transform: 'translate3d(0, -6px, 0) scale(0.97)' }}
          transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
          className={`pointer-events-auto fixed left-1/2 z-40 w-[min(92vw,390px)] -translate-x-1/2 rounded-2xl border p-4 shadow-2xl backdrop-blur-md ${bubblePositionClass} ${cardBg}`}
        >
          {/* Top bar */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-blue-600/12 text-blue-600">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <span className="font-mono-tabular text-[11px] font-bold tracking-wide uppercase opacity-70">
                {step.title} · {stepIdx + 1}/{TOUR_STEPS.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => finishTour(false)}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-[11px] font-semibold opacity-65 hover:bg-current/8 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
              <span>Saltar</span>
            </button>
          </div>

          {/* Progress hairline */}
          <div className="mt-2 h-0.5 w-full overflow-hidden rounded-full bg-current/10">
            <div
              className="h-full rounded-full bg-blue-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Personalized Message or Praise */}
          <p className="mt-3 text-[13.5px] leading-relaxed font-medium">
            {praiseMsg ? (
              <span className="font-bold text-emerald-500">{praiseMsg}</span>
            ) : isTouchDevice ? (
              step.messageMobile
            ) : (
              step.messageDesktop
            )}
          </p>

          {step.interactive && !praiseMsg && (
            <p className="mt-1.5 font-mono-tabular text-[10.5px] font-semibold text-blue-600">
              Pruébalo ahora sobre el plano para avanzar
            </p>
          )}

          {/* Controls */}
          <div className="mt-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={stepIdx === 0}
                onClick={() => {
                  setPraiseMsg(null);
                  setStepIdx((i) => Math.max(0, i - 1));
                }}
                aria-label="Paso anterior"
                className="tactile-btn inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-current/12 px-2.5 text-xs font-semibold disabled:opacity-35"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Atrás</span>
              </button>

              <button
                type="button"
                onClick={() => setReplayKey((k) => k + 1)}
                title="Repetir demostración"
                aria-label="Repetir demostración"
                className="tactile-btn inline-flex min-h-[38px] items-center justify-center rounded-xl border border-current/12 px-2.5 text-xs font-semibold hover:bg-current/6"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            {stepIdx === TOUR_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => finishTour(true)}
                className="tactile-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
              >
                <span>Listo, empezar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setPraiseMsg(null);
                  setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
                }}
                className={`tactile-btn inline-flex min-h-[38px] items-center gap-1 rounded-xl px-3.5 text-xs font-bold ${
                  step.interactive
                    ? 'border border-current/15 hover:bg-current/6'
                    : 'bg-blue-600 text-white shadow-sm hover:bg-blue-700'
                }`}
              >
                <span>{step.id === 'welcome' ? 'Empezar' : 'Siguiente'}</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
