import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CUBO_TENSADO_MODEL,
  computeMaquetaAnimationState,
  getMaquetaStepRange,
} from './cuboTensadoModel';

test('Cubo Tensado structural geometry has 12 outer beams, 8 corners, 24 deep-concave star membranes, 8 perimeter collars, and centered oculus core', () => {
  const m = CUBO_TENSADO_MODEL;
  assert.equal(m.beams.length, 12);
  assert.ok(m.beams.every((b) => b.thicknessCm >= 0.8));
  const corners = m.anchors.filter((a) => a.kind === 'corner_joint');
  assert.equal(corners.length, 8);

  const stars = m.membranes.filter((mem) => mem.kind === 'star_panel');
  assert.equal(stars.length, 24); // 4 per face * 6 faces
  assert.ok(stars.every((s) => s.concavity >= 0.6));

  const collars = m.membranes.filter((mem) => mem.kind === 'corner_collar');
  assert.equal(collars.length, 8); // 4 corners + 4 edge bridges

  const starTies = m.threads.filter((t) => t.group === 'perimeter_guy');
  assert.equal(starTies.length, 96); // 4 tips anchored per star * 24 stars

  assert.equal(m.oculusCore.horns.length, 12);
  assert.deepEqual(m.oculusCore.center, [0, 10, 0]);
  assert.ok(m.oculusCore.innerOculusRadiusCm < m.oculusCore.outerRadiusCm);
  assert.equal(m.referencePhotos.length, 2);
});

test('Cubo Tensado timeline steps partition [0, 1] cleanly and complete all elements at p = 1', () => {
  const m = CUBO_TENSADO_MODEL;
  let prev = 0;
  for (let i = 0; i < m.steps.length; i++) {
    const r = getMaquetaStepRange(m, i);
    assert.ok(Math.abs(r.startU - prev) < 1e-9);
    assert.ok(r.endU > r.startU);
    prev = r.endU;
  }
  assert.ok(Math.abs(prev - 1) < 1e-9);

  const start = computeMaquetaAnimationState(m, 0);
  assert.equal(start.placedBeamCount, 0);
  assert.equal(start.placedThreadCount, 0);
  assert.equal(start.placedMembraneCount, 0);

  const end = computeMaquetaAnimationState(m, 1);
  assert.equal(end.placedBeamCount, m.beams.length);
  assert.equal(end.placedThreadCount, m.threads.length);
  assert.equal(end.placedMembraneCount, m.membranes.length);
  assert.equal(end.oculusProgress, 1);
});
