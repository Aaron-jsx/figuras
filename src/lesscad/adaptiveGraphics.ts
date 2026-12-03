export type RenderProfileId = 'auto' | 'advanced' | 'optimized' | 'compatibility';
export type ActiveEngineKind = 'webgl' | 'canvas2d';

export interface DeviceGraphicsReport {
  userAgent: string;
  platform: string;
  isAndroid: boolean;
  isSamsungDeviceOrBrowser: boolean;
  isIOS: boolean;
  hardwareConcurrency: number;
  deviceMemoryGb: number | null;
  viewportWidth: number;
  viewportHeight: number;
  devicePixelRatio: number;
  webglVersion: 'WebGL 2.0' | 'WebGL 1.0' | 'No disponible';
  gpuVendor: string;
  gpuRenderer: string;
  maxTextureSize: number | null;
  maxVertexAttribs: number | null;
  isMobileGpu: boolean;
  isSoftwareRenderer: boolean;
  recommendedProfile: Exclude<RenderProfileId, 'auto'>;
}

export interface RuntimeDiagnosticsLog {
  jsErrors: string[];
  contextLossCount: number;
  resourceStatus: string;
  canvasWidth: number;
  canvasHeight: number;
  activeProfile: Exclude<RenderProfileId, 'auto'>;
  activeEngine: ActiveEngineKind;
  entitiesProcessed: number;
  entitiesRenderedLastFrame: number;
  loadTimeMs: number;
  fromCache: boolean;
}

const PROFILE_STORAGE_KEY = 'lesscad:render-profile:v1';

const runtimeErrors: string[] = [];
let diagnosticsInstalled = false;

export function installGlobalErrorCapture(): void {
  if (diagnosticsInstalled || typeof window === 'undefined') return;
  diagnosticsInstalled = true;

  window.addEventListener('error', (ev) => {
    const msg = ev.message || String(ev.error || 'Error JS desconocido');
    runtimeErrors.push(`[error] ${msg}`);
    if (runtimeErrors.length > 30) runtimeErrors.shift();
  });

  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason instanceof Error ? ev.reason.message : String(ev.reason);
    runtimeErrors.push(`[promise] ${reason}`);
    if (runtimeErrors.length > 30) runtimeErrors.shift();
  });
}

export function recordCadDiagnosticError(msg: string): void {
  runtimeErrors.push(`[cad] ${msg}`);
  if (runtimeErrors.length > 30) runtimeErrors.shift();
}

export function getRecordedErrors(): string[] {
  return [...runtimeErrors];
}

export function getSavedRenderProfile(): RenderProfileId {
  try {
    const val = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (val === 'advanced' || val === 'optimized' || val === 'compatibility') {
      return val;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function saveRenderProfile(profile: RenderProfileId): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, profile);
  } catch {
    // Ignore
  }
}

export function probeDeviceGraphics(): DeviceGraphicsReport {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const platform = typeof navigator !== 'undefined' ? navigator.platform : '';
  const isAndroid = /Android/i.test(ua);
  const isSamsungDeviceOrBrowser = /SamsungBrowser|SM-[A-Z0-9]+|SAMSUNG/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isWin7 = /Windows NT 6\.1/i.test(ua);
  const chromeMatch = ua.match(/Chrome\/(\d+)/i);
  const chromeMajor = chromeMatch ? Number(chromeMatch[1]) : null;
  const isLegacyBrowser = chromeMajor !== null && chromeMajor <= 109;
  const hardwareConcurrency =
    typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const deviceMemoryGb =
    typeof navigator !== 'undefined' &&
    typeof (navigator as unknown as { deviceMemory?: number }).deviceMemory === 'number'
      ? (navigator as unknown as { deviceMemory: number }).deviceMemory
      : null;

  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
  const devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  let webglVersion: DeviceGraphicsReport['webglVersion'] = 'No disponible';
  let gpuVendor = 'Desconocido';
  let gpuRenderer = 'Desconocido';
  let maxTextureSize: number | null = null;
  let maxVertexAttribs: number | null = null;

  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      const gl2 = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
      const gl =
        gl2 || canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false });

      if (gl) {
        webglVersion = gl2 ? 'WebGL 2.0' : 'WebGL 1.0';
        maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || null;
        maxVertexAttribs = Number(gl.getParameter(gl.MAX_VERTEX_ATTRIBS)) || null;

        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          gpuVendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || gpuVendor);
          gpuRenderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || gpuRenderer);
        } else {
          gpuVendor = String(gl.getParameter(gl.VENDOR) || gpuVendor);
          gpuRenderer = String(gl.getParameter(gl.RENDERER) || gpuRenderer);
        }
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    } catch {
      webglVersion = 'No disponible';
    }
  }

  const isSoftwareRenderer =
    webglVersion === 'No disponible' ||
    /SwiftShader|llvmpipe|softpipe|Software|Basic Render|ANGLE.*Software/i.test(
      gpuRenderer
    );
  const isMobileGpu = /Mali|Adreno|PowerVR|Immortalis|Xclipse|Apple GPU/i.test(
    gpuRenderer
  );

  const isLegacyIntelGpu =
    /Intel.*HD Graphics\s*(2000|3000|4000|Family)?\b/i.test(gpuRenderer) ||
    /Direct3D9|D3D9/i.test(gpuRenderer);

  // Check if previous boot failed (avoid repeated crash loops)
  let hadBootFailure = false;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('lesscad:boot-failures')) {
      hadBootFailure = true;
    }
  } catch {
    // Ignore storage error
  }

  // Choose safe adaptive profile
  let recommendedProfile: Exclude<RenderProfileId, 'auto'> = 'advanced';
  if (
    hadBootFailure ||
    isSoftwareRenderer ||
    isLegacyIntelGpu ||
    isWin7 ||
    isLegacyBrowser ||
    webglVersion === 'No disponible' ||
    (maxTextureSize !== null && maxTextureSize < 4096) ||
    (deviceMemoryGb !== null && deviceMemoryGb <= 4 && hardwareConcurrency <= 4) ||
    (isAndroid && deviceMemoryGb !== null && deviceMemoryGb <= 3) ||
    /Mali-4|Mali-T|Adreno \(TM\) [34]/i.test(gpuRenderer)
  ) {
    recommendedProfile = 'compatibility';
  } else if (isAndroid || isIOS || isMobileGpu || isSamsungDeviceOrBrowser || viewportWidth < 900) {
    recommendedProfile = 'optimized';
  }

  return {
    userAgent: ua,
    platform,
    isAndroid,
    isSamsungDeviceOrBrowser,
    isIOS,
    hardwareConcurrency,
    deviceMemoryGb,
    viewportWidth,
    viewportHeight,
    devicePixelRatio,
    webglVersion,
    gpuVendor,
    gpuRenderer,
    maxTextureSize,
    maxVertexAttribs,
    isMobileGpu,
    isSoftwareRenderer,
    recommendedProfile,
  };
}

export function resolveEffectiveProfile(
  preferred: RenderProfileId,
  report: DeviceGraphicsReport
): Exclude<RenderProfileId, 'auto'> {
  return preferred === 'auto' ? report.recommendedProfile : preferred;
}

export function applyPerfProfileAttribute(
  profile: Exclude<RenderProfileId, 'auto'>
): void {
  if (typeof document === 'undefined') return;
  const tag =
    profile === 'compatibility' ? 'lite' : profile === 'optimized' ? 'balanced' : 'ultra';
  document.documentElement.setAttribute('data-perf-profile', tag);
}
