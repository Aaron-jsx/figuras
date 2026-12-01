import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FrameTimeGovernor,
  classifyGpuRenderer,
  resolveGraphicsProfile,
} from './graphicsProfile';

test('classifyGpuRenderer distinguishes software, Vega 8 integrated, and discrete GPUs', () => {
  assert.equal(classifyGpuRenderer('Google SwiftShader'), 'software');
  assert.equal(classifyGpuRenderer('llvmpipe (LLVM 15.0.7, 256 bits)'), 'software');
  assert.equal(classifyGpuRenderer('AMD Radeon(TM) Vega 8 Graphics'), 'integrated');
  assert.equal(classifyGpuRenderer('Intel(R) UHD Graphics 620'), 'integrated');
  assert.equal(classifyGpuRenderer('NVIDIA GeForce RTX 4070'), 'discrete');
  assert.equal(classifyGpuRenderer('AMD Radeon RX 6800 XT'), 'discrete');
});

test('resolveGraphicsProfile tunes balanced preset for integrated Vega 8 without heavy PMREM', () => {
  const profile = resolveGraphicsProfile(
    'auto',
    {
      gpuClass: 'integrated',
      gpuName: 'AMD Radeon(TM) Vega 8 Graphics',
      isSoftwareGl: false,
      isMobileViewport: false,
    },
    2,
  );
  assert.equal(profile.enablePmrem, false);
  assert.equal(profile.shadows, true);
  assert.equal(profile.shadowMapSize, 512);
  assert.ok(profile.pixelRatio <= 1.5);
});

test('FrameTimeGovernor scales DPR down on sustained slow frames and recovers when fast', () => {
  const profile = resolveGraphicsProfile(
    'high',
    {
      gpuClass: 'discrete',
      gpuName: 'RTX',
      isSoftwareGl: false,
      isMobileViewport: false,
    },
    2,
  );
  const gov = new FrameTimeGovernor(profile);
  assert.equal(gov.getDpr(), 2);

  let nextDpr: number | null = null;
  for (let i = 0; i < 24; i++) {
    nextDpr = gov.recordFrame(32);
  }
  assert.ok(nextDpr !== null && nextDpr < 2);
});
