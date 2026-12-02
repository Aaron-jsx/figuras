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
