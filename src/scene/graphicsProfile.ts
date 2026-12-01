export type GraphicsQualityPreset = 'auto' | 'high' | 'balanced' | 'performance';
export type GpuTierClass = 'software' | 'integrated' | 'discrete';

export interface GraphicsCapabilities {
  gpuClass: GpuTierClass;
  gpuName: string;
  isSoftwareGl: boolean;
  isMobileViewport: boolean;
}

export interface ResolvedGraphicsProfile {
  preset: GraphicsQualityPreset;
  gpuClass: GpuTierClass;
  gpuName: string;
  isSoftwareGl: boolean;
  pixelRatio: number;
  maxPixelRatio: number;
  minPixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: 512 | 1024;
  enablePmrem: boolean;
  enableDamping: boolean;
  splineSegments: number;
}

const QUALITY_STORAGE_KEY = 'lesscad:graphics-quality:v1';

export function classifyGpuRenderer(
  rendererName: string,
  isMobileViewport = false,
): GpuTierClass {
  const norm = rendererName.trim();
  if (
    !norm ||
    /SwiftShader|llvmpipe|softpipe|Software|Basic Render|ANGLE.*Software/i.test(norm)
  ) {
    return 'software';
  }
  if (
    /RTX|GTX|GeForce|Quadro|Radeon RX|Radeon Pro|RX\s*\d{3,4}|Arc\s*A\d{3}|Apple M[1-9]\s*(Pro|Max|Ultra)/i.test(
      norm,
    )
  ) {
    return 'discrete';
  }
  if (
    isMobileViewport ||
    /Radeon.*Vega|AMD Radeon\(TM\)|Intel.*(UHD|HD|Iris)|Mali|Adreno|PowerVR|Apple GPU|Apple M\d/i.test(
      norm,
    )
  ) {
    return 'integrated';
  }
  return 'integrated';
}

let cachedCaps: GraphicsCapabilities | null = null;

export function detectGraphicsCapabilities(): GraphicsCapabilities {
  if (cachedCaps) return cachedCaps;
  if (typeof document === 'undefined') {
    cachedCaps = {
      gpuClass: 'discrete',
      gpuName: 'Node Headless',
      isSoftwareGl: false,
      isMobileViewport: false,
    };
    return cachedCaps;
  }

  const isMobileViewport =
    typeof window !== 'undefined' ? window.innerWidth < 768 : false;

  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) {
      cachedCaps = {
        gpuClass: 'software',
        gpuName: 'No WebGL',
        isSoftwareGl: true,
        isMobileViewport,
      };
      return cachedCaps;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpuName = String(gl.getParameter(param) || 'Unknown WebGL');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const gpuClass = classifyGpuRenderer(gpuName, isMobileViewport);
    cachedCaps = {
      gpuClass,
      gpuName,
      isSoftwareGl: gpuClass === 'software',
      isMobileViewport,
    };
    return cachedCaps;
  } catch {
    cachedCaps = {
      gpuClass: 'software',
      gpuName: 'Fallback Software',
      isSoftwareGl: true,
      isMobileViewport,
    };
    return cachedCaps;
  }
}

export function resolveGraphicsProfile(
  preset: GraphicsQualityPreset,
  caps: GraphicsCapabilities = detectGraphicsCapabilities(),
  devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
): ResolvedGraphicsProfile {
  const effectiveMode: Exclude<GraphicsQualityPreset, 'auto'> =
    preset !== 'auto'
      ? preset
      : caps.gpuClass === 'software'
        ? 'performance'
        : caps.gpuClass === 'discrete' && !caps.isMobileViewport
          ? 'high'
          : 'balanced';

  if (effectiveMode === 'performance') {
    const dpr = caps.isSoftwareGl ? 1 : Math.min(devicePixelRatio, 1.15);
    return {
      preset,
      gpuClass: caps.gpuClass,
      gpuName: caps.gpuName,
      isSoftwareGl: caps.isSoftwareGl,
      pixelRatio: dpr,
      minPixelRatio: 0.85,
      maxPixelRatio: dpr,
      antialias: !caps.isSoftwareGl,
      shadows: false,
      shadowMapSize: 512,
      enablePmrem: false,
      enableDamping: !caps.isSoftwareGl,
      splineSegments: 16,
    };
  }

  if (effectiveMode === 'balanced') {
    const maxDpr = caps.isMobileViewport ? 1.5 : 1.5;
    const dpr = Math.min(devicePixelRatio, maxDpr);
    return {
      preset,
      gpuClass: caps.gpuClass,
      gpuName: caps.gpuName,
      isSoftwareGl: caps.isSoftwareGl,
      pixelRatio: dpr,
      minPixelRatio: 0.9,
      maxPixelRatio: maxDpr,
      antialias: !caps.isSoftwareGl,
      shadows: !caps.isSoftwareGl,
      shadowMapSize: 512,
      enablePmrem: false,
      enableDamping: !caps.isSoftwareGl,
      splineSegments: 24,
    };
  }

  // high
  const dpr = Math.min(devicePixelRatio, 2);
  return {
    preset,
    gpuClass: caps.gpuClass,
    gpuName: caps.gpuName,
    isSoftwareGl: caps.isSoftwareGl,
    pixelRatio: dpr,
    minPixelRatio: 1,
    maxPixelRatio: 2,
    antialias: !caps.isSoftwareGl,
    shadows: !caps.isSoftwareGl,
    shadowMapSize: 1024,
    enablePmrem: !caps.isSoftwareGl,
    enableDamping: !caps.isSoftwareGl,
    splineSegments: 32,
  };
}

export function loadSavedGraphicsQuality(): GraphicsQualityPreset {
  try {
    const raw = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    if (raw === 'auto' || raw === 'high' || raw === 'balanced' || raw === 'performance') {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'auto';
}

export function saveGraphicsQuality(preset: GraphicsQualityPreset): void {
  try {
    window.localStorage.setItem(QUALITY_STORAGE_KEY, preset);
  } catch {
    // ignore
  }
}

/**
 * Dynamic frame-time governor: adjusts renderer DPR smoothly when sustained frame
 * times exceed target budget (e.g. heavy model rotation on Vega 8 / mobile).
 */
export class FrameTimeGovernor {
  private samples: number[] = [];
  private currentDpr: number;
  private readonly minDpr: number;
  private readonly maxDpr: number;
  private cooldownFrames = 0;

  constructor(profile: ResolvedGraphicsProfile) {
    this.currentDpr = profile.pixelRatio;
    this.minDpr = profile.minPixelRatio;
    this.maxDpr = profile.maxPixelRatio;
  }

  recordFrame(frameDurationMs: number): number | null {
    if (this.cooldownFrames > 0) {
      this.cooldownFrames--;
      return null;
    }
    this.samples.push(frameDurationMs);
    if (this.samples.length < 24) return null;

    const avg =
      this.samples.reduce((sum, v) => sum + v, 0) / this.samples.length;
    this.samples.length = 0;

    if (avg > 23 && this.currentDpr > this.minDpr + 0.05) {
      this.currentDpr = Math.max(this.minDpr, Number((this.currentDpr - 0.2).toFixed(2)));
      this.cooldownFrames = 24;
      return this.currentDpr;
    }
    if (avg < 11 && this.currentDpr < this.maxDpr - 0.05) {
      this.currentDpr = Math.min(this.maxDpr, Number((this.currentDpr + 0.15).toFixed(2)));
      this.cooldownFrames = 36;
      return this.currentDpr;
    }
    return null;
  }

  getDpr(): number {
    return this.currentDpr;
  }
}
