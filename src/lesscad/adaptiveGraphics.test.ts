import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  type DeviceGraphicsReport,
  getRecordedErrors,
  probeDeviceGraphics,
  recordCadDiagnosticError,
  resolveEffectiveProfile,
} from './adaptiveGraphics';

function makeReport(
  overrides: Partial<DeviceGraphicsReport> = {}
): DeviceGraphicsReport {
  return {
    userAgent: 'TestAgent',
    platform: 'Linux',
    isAndroid: false,
    isSamsungDeviceOrBrowser: false,
    isIOS: false,
    hardwareConcurrency: 8,
    deviceMemoryGb: 8,
    viewportWidth: 1440,
    viewportHeight: 900,
    devicePixelRatio: 1,
    webglVersion: 'WebGL 2.0',
    gpuVendor: 'TestVendor',
    gpuRenderer: 'TestGPU',
    maxTextureSize: 8192,
    maxVertexAttribs: 16,
    isMobileGpu: false,
    isSoftwareRenderer: false,
    recommendedProfile: 'advanced',
    ...overrides,
  };
}

describe('adaptiveGraphics', () => {
  it('probeDeviceGraphics falls back safely without DOM/WebGL', () => {
    const report = probeDeviceGraphics();
    assert.equal(report.webglVersion, 'No disponible');
    assert.equal(report.isSoftwareRenderer, true);
    assert.equal(report.recommendedProfile, 'compatibility');
  });

  it('resolveEffectiveProfile uses recommendedProfile when set to auto', () => {
    const mobileReport = makeReport({
      isAndroid: true,
      isSamsungDeviceOrBrowser: true,
      isMobileGpu: true,
      recommendedProfile: 'optimized',
    });
    assert.equal(resolveEffectiveProfile('auto', mobileReport), 'optimized');

    const fallbackReport = makeReport({
      webglVersion: 'No disponible',
      isSoftwareRenderer: true,
      recommendedProfile: 'compatibility',
    });
    assert.equal(resolveEffectiveProfile('auto', fallbackReport), 'compatibility');
  });

  it('probeDeviceGraphics selects compatibility (Lite) for Win7 Chrome 109 / Intel HD 3000', () => {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent:
          'Mozilla/5.0 (Windows NT 6.1; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Safari/537.36',
        platform: 'Win32',
        hardwareConcurrency: 4,
        deviceMemory: 4,
      },
    });
    try {
      const report = probeDeviceGraphics();
      assert.equal(report.recommendedProfile, 'compatibility');
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: origNav,
      });
    }
  });

  it('resolveEffectiveProfile respects explicit user override', () => {
    const mobileReport = makeReport({
      isAndroid: true,
      recommendedProfile: 'optimized',
    });
    assert.equal(resolveEffectiveProfile('compatibility', mobileReport), 'compatibility');
    assert.equal(resolveEffectiveProfile('advanced', mobileReport), 'advanced');
  });

  it('recordCadDiagnosticError stores bounded diagnostic messages', () => {
    recordCadDiagnosticError('WebGL context lost test');
    const errors = getRecordedErrors();
    assert.ok(errors.some((e) => e.includes('[cad] WebGL context lost test')));
  });
});
