import assert from 'node:assert/strict';
import test from 'node:test';
import { PLATONIC_SOLIDS } from '../geometry/platonicSolids';
import {
  createDefaultWorkshopState,
  findCrossedStepEnd,
  getStepProgressRange,
} from './tutorialStorage';

test('default workshop state starts in manual step-by-step mode with all 5 solids initialized', () => {
  const state = createDefaultWorkshopState();
  assert.equal(state.manualMode, true);
  assert.equal(state.activeSolidId, 'tetraedro');
  assert.equal(state.solids.tetraedro.progress, 0);
  assert.equal(
    state.solids.cubo.stickLengthCm,
    PLATONIC_SOLIDS.cubo.recommendedStickCm,
  );
  assert.equal(
    state.solids.icosaedro.stickLengthCm,
    PLATONIC_SOLIDS.icosaedro.recommendedStickCm,
  );
});

test('step progress ranges partition every solid cleanly without overlap', () => {
  for (const solid of Object.values(PLATONIC_SOLIDS)) {
    let prevEnd = 0;
    for (let i = 0; i < solid.steps.length; i++) {
      const range = getStepProgressRange(solid, i);
      assert.equal(range.startU, prevEnd, `${solid.id} step ${i} start mismatch`);
      assert.ok(range.endU > range.startU, `${solid.id} step ${i} must have positive span`);
      prevEnd = range.endU;
    }
    assert.equal(prevEnd, 1, `${solid.id} final step must reach 1.0`);
  }
});

test('findCrossedStepEnd detects exact manual-mode auto-pause boundaries', () => {
  const tet = PLATONIC_SOLIDS.tetraedro;
  const step0 = getStepProgressRange(tet, 0);
  const crossed = findCrossedStepEnd(tet, step0.endU - 0.01, step0.endU + 0.01);
  assert.ok(crossed);
  assert.equal(crossed.stepIndex, 0);
  assert.equal(crossed.endU, step0.endU);

  const midStep = findCrossedStepEnd(tet, 0.01, 0.02);
  assert.equal(midStep, null);
});
