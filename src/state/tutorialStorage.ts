import {
  PLATONIC_SOLIDS,
  PLATONIC_SOLID_ORDER,
  PlatonicSolidId,
  PlatonicSolidSpec,
  getStepEndProgress,
} from '../geometry/platonicSolids';

export interface SolidSavedState {
  progress: number;
  stickLengthCm: number;
}

export interface PersistedWorkshopState {
  version: 1;
  activeSolidId: PlatonicSolidId;
  manualMode: boolean;
  playbackSpeed: number;
  guidedCamera: boolean;
  autoFadeOuter: boolean;
  xrayInterior: boolean;
  showFaceThreads: boolean;
  showDualFaces: boolean;
  showInfiniteDual: boolean;
  solids: Record<PlatonicSolidId, SolidSavedState>;
}

const STORAGE_KEY = 'figuras-platonic-workshop:v1';

export function createDefaultWorkshopState(): PersistedWorkshopState {
  return {
    version: 1,
    activeSolidId: 'tetraedro',
    manualMode: true,
    playbackSpeed: 1,
    guidedCamera: true,
    autoFadeOuter: true,
    xrayInterior: true,
    showFaceThreads: true,
    showDualFaces: false,
    showInfiniteDual: true,
    solids: {
      tetraedro: {
        progress: 0,
        stickLengthCm: PLATONIC_SOLIDS.tetraedro.recommendedStickCm,
      },
      cubo: {
        progress: 0,
        stickLengthCm: PLATONIC_SOLIDS.cubo.recommendedStickCm,
      },
      octaedro: {
        progress: 0,
        stickLengthCm: PLATONIC_SOLIDS.octaedro.recommendedStickCm,
      },
      dodecaedro: {
        progress: 0,
        stickLengthCm: PLATONIC_SOLIDS.dodecaedro.recommendedStickCm,
      },
      icosaedro: {
        progress: 0,
        stickLengthCm: PLATONIC_SOLIDS.icosaedro.recommendedStickCm,
      },
    },
  };
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function loadWorkshopState(): PersistedWorkshopState {
  const fallback = createDefaultWorkshopState();
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedWorkshopState>;
    if (!parsed || parsed.version !== 1) return fallback;

    const activeSolidId = PLATONIC_SOLID_ORDER.includes(
      parsed.activeSolidId as PlatonicSolidId,
    )
      ? (parsed.activeSolidId as PlatonicSolidId)
      : fallback.activeSolidId;

    const solids = { ...fallback.solids };
    for (const id of PLATONIC_SOLID_ORDER) {
      const saved = parsed.solids?.[id];
      if (saved && typeof saved === 'object') {
        const stickLen = Number(saved.stickLengthCm);
        solids[id] = {
          progress: clamp01(Number(saved.progress)),
          stickLengthCm:
            Number.isFinite(stickLen) && stickLen >= 6 && stickLen <= 30
              ? stickLen
              : fallback.solids[id].stickLengthCm,
        };
      }
    }

    const speed = Number(parsed.playbackSpeed);
    return {
      version: 1,
      activeSolidId,
      manualMode:
        typeof parsed.manualMode === 'boolean'
          ? parsed.manualMode
          : fallback.manualMode,
      playbackSpeed:
        Number.isFinite(speed) && speed >= 0.3 && speed <= 2.5
          ? speed
          : fallback.playbackSpeed,
      guidedCamera:
        typeof parsed.guidedCamera === 'boolean'
          ? parsed.guidedCamera
          : fallback.guidedCamera,
      autoFadeOuter:
        typeof parsed.autoFadeOuter === 'boolean'
          ? parsed.autoFadeOuter
          : fallback.autoFadeOuter,
      xrayInterior:
        typeof parsed.xrayInterior === 'boolean'
          ? parsed.xrayInterior
          : fallback.xrayInterior,
      showFaceThreads:
        typeof parsed.showFaceThreads === 'boolean'
          ? parsed.showFaceThreads
          : fallback.showFaceThreads,
      showDualFaces:
        typeof parsed.showDualFaces === 'boolean'
          ? parsed.showDualFaces
          : fallback.showDualFaces,
      showInfiniteDual:
        typeof parsed.showInfiniteDual === 'boolean'
          ? parsed.showInfiniteDual
          : fallback.showInfiniteDual,
      solids,
    };
  } catch {
    return fallback;
  }
}

export function saveWorkshopState(state: PersistedWorkshopState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-browsing errors cleanly
  }
}

/**
 * Returns the exact [startU, endU] normalized range for `stepIndex` so
 * "Repetir paso" and Manual Mode step-stop pauses align deterministically.
 */
export function getStepProgressRange(
  solid: PlatonicSolidSpec,
  stepIndex: number,
): { startU: number; endU: number } {
  const clamped = Math.max(0, Math.min(solid.steps.length - 1, stepIndex));
  const startU =
    clamped === 0 ? 0 : getStepEndProgress(solid, clamped - 1);
  const endU = getStepEndProgress(solid, clamped);
  return {
    startU: clamp01(startU),
    endU: clamp01(Math.max(startU, endU)),
  };
}

/**
 * Finds the next step boundary crossed between `prevU` and `nextU` in manual mode.
 */
export function findCrossedStepEnd(
  solid: PlatonicSolidSpec,
  prevU: number,
  nextU: number,
): { stepIndex: number; endU: number } | null {
  const eps = 1e-4;
  for (let i = 0; i < solid.steps.length; i++) {
    const endU = getStepEndProgress(solid, i);
    if (prevU < endU - eps && nextU >= endU - eps) {
      return { stepIndex: i, endU };
    }
  }
  return null;
}
