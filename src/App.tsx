import { useCallback, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { Box, Compass, Layers } from 'lucide-react';
import { LessCadWorkspace } from './components/LessCadWorkspace';
import { MaquetasWorkspace } from './components/MaquetasWorkspace';
import { PlatonicWorkspace } from './components/PlatonicWorkspace';

type WorkspaceSection = 'platonic' | 'maquetas' | 'cad';

const SECTIONS: Array<{
  id: WorkspaceSection;
  label: string;
  mobileLabel: string;
  tag: string;
  icon: typeof Compass;
}> = [
  {
    id: 'platonic',
    label: 'Sólidos platónicos',
    mobileLabel: 'Sólidos',
    tag: 'Taller Platónico',
    icon: Compass,
  },
  {
    id: 'maquetas',
    label: 'Maquetas',
    mobileLabel: 'Maquetas',
    tag: 'Archivo Tensado',
    icon: Layers,
  },
  {
    id: 'cad',
    label: 'LessCAD Studio',
    mobileLabel: 'Studio',
    tag: 'Núcleo CAD 2D/3D',
    icon: Box,
  },
];

function LessCadMark() {
  return (
    <svg
      viewBox="0 0 28 28"
      className="h-7 w-7 shrink-0"
      aria-hidden="true"
    >
      <rect x="1.5" y="1.5" width="25" height="25" rx="7" fill="#0B0F19" />
      <path
        d="M14 5.5L21 9.5V18.5L14 22.5L7 18.5V9.5L14 5.5Z"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <path
        d="M14 5.5V14M14 14L21 9.5M14 14L7 9.5M14 14V22.5"
        fill="none"
        stroke="#60A5FA"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="14" r="1.7" fill="#2DD4BF" />
    </svg>
  );
}

export default function App() {
  const [section, setSection] = useState<WorkspaceSection>('cad');
  const [chromeHidden, setChromeHidden] = useState<boolean>(false);

  const handleSelectSection = useCallback((next: WorkspaceSection) => {
    setChromeHidden(false);
    setSection(next);
  }, []);

  const activeMeta =
    SECTIONS.find((item) => item.id === section) ?? SECTIONS[0];

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative h-[100dvh] w-full overflow-hidden bg-[#F1F4F8] text-[#0B0F19]">
        {/* Detached Floating Architectural Header */}
        {!chromeHidden && (
          <header
            aria-label="Navegación principal de LessCAD"
            className="pointer-events-none fixed inset-x-0 top-[max(8px,env(safe-area-inset-top))] z-40 flex justify-center px-2.5 sm:top-3 sm:px-5"
          >
            <div className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-2xl border border-slate-900/12 bg-white/95 px-2 py-1 shadow-[0_10px_30px_rgba(15,23,42,0.10)] sm:gap-2.5 sm:px-2.5">
              <div className="flex shrink-0 items-center gap-2 pl-0.5 pr-1">
                <LessCadMark />
                <div className="hidden leading-none sm:block">
                  <span className="block text-[13px] font-extrabold tracking-tight text-[#0B0F19]">
                    LessCAD
                  </span>
                  <span className="mt-0.5 block font-mono-tabular text-[9px] font-medium tracking-wide text-slate-500">
                    GEOMETRÍA · 3D
                  </span>
                </div>
              </div>

              <div className="h-5 w-px shrink-0 bg-slate-900/10" aria-hidden="true" />

              <nav
                aria-label="Espacios de trabajo de LessCAD"
                className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-xl bg-slate-100/90 p-0.5 sm:gap-1"
              >
                {SECTIONS.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`nav-${item.id}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => handleSelectSection(item.id)}
                      className={`tactile-btn relative inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-[11px] font-semibold whitespace-nowrap sm:min-h-[34px] sm:px-3.5 sm:text-xs ${
                        active
                          ? 'text-white'
                          : 'text-slate-700 hover:bg-white/80'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="nav-active-pill"
                          transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                          className="absolute inset-0 rounded-[10px] bg-[#0B0F19] shadow-sm"
                          aria-hidden="true"
                        />
                      )}
                      <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
                      <span className="relative z-10 hidden sm:inline">{item.label}</span>
                      <span className="relative z-10 sm:hidden">{item.mobileLabel}</span>
                    </button>
                  );
                })}
              </nav>

              <span className="hidden shrink-0 rounded-lg border border-slate-900/10 bg-[#F8FAFC] px-2 py-1 font-mono-tabular text-[10px] font-semibold text-slate-600 lg:inline-flex">
                {activeMeta.tag}
              </span>
            </div>
          </header>
        )}

        {/* Active Workspace */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={section}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            className="h-full w-full"
          >
            {section === 'platonic' && (
              <PlatonicWorkspace onFullscreenChange={setChromeHidden} />
            )}
            {section === 'maquetas' && <MaquetasWorkspace />}
            {section === 'cad' && (
              <LessCadWorkspace onFullscreenChange={setChromeHidden} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
