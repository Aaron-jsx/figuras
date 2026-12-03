import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { Box, Check, Compass, Layers, Menu, X } from 'lucide-react';
import {
  applyPerfProfileAttribute,
  getSavedRenderProfile,
  installGlobalErrorCapture,
  probeDeviceGraphics,
  resolveEffectiveProfile,
} from './lesscad/adaptiveGraphics';

const LessCadWorkspace = lazy(() =>
  import('./components/LessCadWorkspace').then((m) => ({ default: m.LessCadWorkspace }))
);
const LessCadLiteWorkspace = lazy(() =>
  import('./components/lesscad/LessCadLiteWorkspace').then((m) => ({
    default: m.LessCadLiteWorkspace,
  }))
);
const MaquetasWorkspace = lazy(() =>
  import('./components/MaquetasWorkspace').then((m) => ({ default: m.MaquetasWorkspace }))
);
const PlatonicWorkspace = lazy(() =>
  import('./components/PlatonicWorkspace').then((m) => ({ default: m.PlatonicWorkspace }))
);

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
    label: 'LessCAD',
    mobileLabel: 'LessCAD',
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [forceFullMode, setForceFullMode] = useState<boolean>(false);

  const effectiveProfile = useMemo(() => {
    installGlobalErrorCapture();
    const report = probeDeviceGraphics();
    return resolveEffectiveProfile(getSavedRenderProfile(), report);
  }, []);

  useEffect(() => {
    applyPerfProfileAttribute(forceFullMode ? 'optimized' : effectiveProfile);
  }, [effectiveProfile, forceFullMode]);

  const useLiteCad = effectiveProfile === 'compatibility' && !forceFullMode;

  const handleSelectSection = useCallback((next: WorkspaceSection) => {
    setChromeHidden(false);
    setMobileMenuOpen(false);
    setSection(next);
  }, []);

  const activeMeta =
    SECTIONS.find((item) => item.id === section) ?? SECTIONS[0];

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative h-[100dvh] w-full overflow-hidden bg-[#F1F4F8] text-[#0B0F19]">
        {/* Detached Floating Architectural Header (Compact Hamburger on Mobile, Full Pill on Desktop) */}
        {!chromeHidden && (
          <>
            {/* Mobile Compact Hamburger Trigger (exact 44px height aligned with top bar) */}
            <div className="fixed top-[max(8px,env(safe-area-inset-top))] left-2.5 z-40 md:hidden">
              <button
                type="button"
                aria-label={mobileMenuOpen ? 'Cerrar menú principal' : 'Abrir menú principal'}
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="tactile-btn flex h-[44px] items-center gap-1.5 rounded-2xl border border-slate-900/12 bg-white/95 px-2.5 shadow-[0_6px_20px_rgba(15,23,42,0.09)] backdrop-blur-md"
              >
                <LessCadMark />
                {mobileMenuOpen ? (
                  <X className="h-4 w-4 text-[#0B0F19]" />
                ) : (
                  <Menu className="h-4 w-4 text-[#0B0F19]" />
                )}
              </button>

              <AnimatePresence>
                {mobileMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, transform: 'translate3d(0, -6px, 0) scale(0.97)' }}
                    animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0) scale(1)' }}
                    exit={{ opacity: 0, transform: 'translate3d(0, -6px, 0) scale(0.97)' }}
                    transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                    className="mt-2 w-[240px] rounded-2xl border border-slate-900/12 bg-white/98 p-1.5 shadow-2xl backdrop-blur-md"
                  >
                    <div className="px-2.5 py-1.5">
                      <p className="text-xs font-extrabold tracking-tight text-[#0B0F19]">
                        LessCAD
                      </p>
                      <p className="font-mono-tabular text-[10px] text-slate-500">
                        Espacios de trabajo
                      </p>
                    </div>
                    <div className="space-y-1 pt-1">
                      {SECTIONS.map((item) => {
                        const Icon = item.icon;
                        const active = section === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectSection(item.id)}
                            className={`tactile-btn flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-xs font-semibold ${
                              active
                                ? 'bg-[#0B0F19] text-white'
                                : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                              <span>{item.label}</span>
                            </span>
                            {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Desktop Centered Navigation Pill */}
            <header
              aria-label="Navegación principal de LessCAD"
              className="pointer-events-none fixed inset-x-0 top-3 z-40 hidden justify-center px-5 md:flex"
            >
              <div className="pointer-events-auto flex max-w-full items-center gap-2.5 rounded-2xl border border-slate-900/12 bg-white/95 px-2.5 py-1 shadow-[0_10px_30px_rgba(15,23,42,0.10)]">
                <div className="flex shrink-0 items-center gap-2 pl-0.5 pr-1">
                  <LessCadMark />
                  <div className="leading-none">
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
                  className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto rounded-xl bg-slate-100/90 p-0.5"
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
                        className={`tactile-btn relative inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-[10px] px-3.5 text-xs font-semibold whitespace-nowrap ${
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
                        <span className="relative z-10">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>

                <span className="hidden shrink-0 rounded-lg border border-slate-900/10 bg-[#F8FAFC] px-2 py-1 font-mono-tabular text-[10px] font-semibold text-slate-600 lg:inline-flex">
                  {activeMeta.tag}
                </span>
              </div>
            </header>
          </>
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
            <Suspense
              fallback={
                <div className="flex h-full w-full items-center justify-center bg-[#F1F4F8] text-xs font-semibold text-slate-500">
                  Cargando espacio de trabajo…
                </div>
              }
            >
              {section === 'platonic' && (
                <PlatonicWorkspace onFullscreenChange={setChromeHidden} />
              )}
              {section === 'maquetas' && <MaquetasWorkspace />}
              {section === 'cad' &&
                (useLiteCad ? (
                  <LessCadLiteWorkspace
                    onFullscreenChange={setChromeHidden}
                    onRequestFullMode={() => setForceFullMode(true)}
                  />
                ) : (
                  <LessCadWorkspace onFullscreenChange={setChromeHidden} />
                ))}
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
