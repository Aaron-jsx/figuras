import assert from 'node:assert/strict';
import test from 'node:test';
import { centroid3, cross3, dist3, dot3, norm3, sub3 } from './tetraMath';
import {
  PLATONIC_SOLIDS,
  PLATONIC_SOLID_ORDER,
  computeCraftSpecs,
  computeProgressiveOuterOpacity,
  computeSolidAnimationState,
  getStepEndProgress,
  getVideoOverlayMetadata,
} from './platonicSolids';

test('all 5 Platonic solids satisfy Euler formula V - E + F = 2 and rest flush on y = 0', () => {
  for (const id of PLATONIC_SOLID_ORDER) {
    const solid = PLATONIC_SOLIDS[id];
    assert.equal(solid.unitVertices.length, solid.vertexCount);
    assert.equal(solid.edges.length, solid.edgeCount);
    assert.equal(solid.faces.length, solid.faceCount);
    assert.equal(solid.vertexCount - solid.edgeCount + solid.faceCount, 2);

    let minY = Infinity;
    for (const v of solid.unitVertices) {
      if (v[1] < minY) minY = v[1];
    }
    assert.ok(Math.abs(minY) < 1e-6, `${id} minY=${minY}`);
  }
});

test('every outer edge in all 5 Platonic solids has exact unit edge length 1.0', () => {
  for (const id of PLATONIC_SOLID_ORDER) {
    const solid = PLATONIC_SOLIDS[id];
    for (const edge of solid.edges) {
      const len = dist3(
        solid.unitVertices[edge.from],
        solid.unitVertices[edge.to],
      );
      assert.ok(Math.abs(len - 1.0) < 1e-5, `${id} edge ${edge.id} len=${len}`);
    }
  }
});

test('inscribed dual solids and authentic 3rd-moment infinite duals satisfy duality counts and analytical ratios', () => {
  for (const id of PLATONIC_SOLID_ORDER) {
    const solid = PLATONIC_SOLIDS[id];
    const vDual = solid.dualVertices.length;
    const eDual = solid.dualEdges.length;
    const fDual = solid.dualFaces.length;

    assert.equal(vDual, solid.faceCount, `${id} V_dual = F_outer`);
    assert.equal(eDual, solid.edgeCount, `${id} E_dual = E_outer`);
    assert.equal(fDual, solid.vertexCount, `${id} F_dual = V_outer`);
    assert.equal(vDual - eDual + fDual, 2, `${id} dual Euler formula`);

    for (const de of solid.dualEdges) {
      const len = dist3(solid.dualVertices[de.from], solid.dualVertices[de.to]);
      assert.ok(
        Math.abs(len - solid.dualEdgeRatio) < 1e-5,
        `${id} dualEdge ${de.id} len=${len} expected=${solid.dualEdgeRatio}`,
      );
    }

    if (id === 'cubo' || id === 'octaedro') {
      assert.equal(solid.hasInfiniteDual, true);
      assert.equal(solid.infiniteVertices.length, solid.vertexCount);
      assert.equal(solid.infiniteEdges.length, solid.edgeCount);
      assert.ok(solid.dualFaceThreads.length > 0);
      for (const ie of solid.infiniteEdges) {
        const len = dist3(
          solid.infiniteVertices[ie.from],
          solid.infiniteVertices[ie.to],
        );
        assert.ok(
          Math.abs(len - solid.infiniteEdgeRatio) < 1e-5,
          `${id} infiniteEdge ${ie.id} len=${len} expected=${solid.infiniteEdgeRatio}`,
        );
      }
    } else {
      assert.equal(solid.hasInfiniteDual, false);
      assert.equal(solid.infiniteVertices.length, 0);
      assert.equal(solid.infiniteEdges.length, 0);
      assert.equal(solid.dualFaceThreads.length, 0);
    }

    const dualCenter = centroid3(solid.dualVertices);
    for (const dFace of solid.dualFaces) {
      assert.ok(dFace.length >= 3);
      const p0 = solid.dualVertices[dFace[0]];
      const p1 = solid.dualVertices[dFace[1]];
      const p2 = solid.dualVertices[dFace[2]];
      const n = cross3(sub3(p1, p0), sub3(p2, p0));
      const fCenter = centroid3(dFace.map((idx) => solid.dualVertices[idx]));
      assert.ok(
        dot3(n, sub3(fCenter, dualCenter)) > 0,
        `${id} dual face normal must point outward`,
      );
    }
  }

  assert.ok(Math.abs(PLATONIC_SOLIDS.tetraedro.dualEdgeRatio - 1 / 3) < 1e-5);
  assert.ok(
    Math.abs(PLATONIC_SOLIDS.cubo.dualEdgeRatio - 1 / Math.SQRT2) < 1e-5,
  );
  assert.ok(Math.abs(PLATONIC_SOLIDS.cubo.infiniteEdgeRatio - 1 / 3) < 1e-5);
  assert.ok(
    Math.abs(PLATONIC_SOLIDS.octaedro.dualEdgeRatio - Math.SQRT2 / 3) < 1e-5,
  );
  assert.ok(Math.abs(PLATONIC_SOLIDS.octaedro.infiniteEdgeRatio - 1 / 3) < 1e-5);
});

test('face chords converge strictly on the face centroids and satisfy ΣF = 0', () => {
  for (const id of PLATONIC_SOLID_ORDER) {
    const solid = PLATONIC_SOLIDS[id];
    const threadsByDual = new Map<number, typeof solid.faceTensionThreads>();
    for (const ft of solid.faceTensionThreads) {
      const knotPos = solid.dualVertices[ft.dualVertex];
      const onSeg: [number, number, number] = [
        ft.fromUnit[0] + (ft.toUnit[0] - ft.fromUnit[0]) * ft.centroidU,
        ft.fromUnit[1] + (ft.toUnit[1] - ft.fromUnit[1]) * ft.centroidU,
        ft.fromUnit[2] + (ft.toUnit[2] - ft.fromUnit[2]) * ft.centroidU,
      ];
      assert.ok(
        dist3(onSeg, knotPos) < 1e-5,
        `${id} chord ${ft.id} must pass strictly through face centroid`,
      );

      const list = threadsByDual.get(ft.dualVertex) ?? [];
      list.push(ft);
      threadsByDual.set(ft.dualVertex, list);
    }

    assert.equal(threadsByDual.size, solid.faceCount);
    for (const [dualIdx, list] of threadsByDual.entries()) {
      const knotPos = solid.dualVertices[dualIdx];
      let sumX = 0;
      let sumY = 0;
      let sumZ = 0;
      for (const ft of list) {
        const dFrom = norm3(sub3(ft.fromUnit, knotPos));
        const dTo = norm3(sub3(ft.toUnit, knotPos));
        sumX += dFrom[0] + dTo[0];
        sumY += dFrom[1] + dTo[1];
        sumZ += dFrom[2] + dTo[2];
      }
      const netForceMag = Math.hypot(sumX, sumY, sumZ);
      assert.ok(
        netForceMag < 1e-5,
        `${id} knot ${dualIdx} net force=${netForceMag} must satisfy ΣF = 0`,
      );
    }
  }
});

test('pedagogical timeline schedules unhurried per-thread pacing, inter-step pauses, and strict 1-by-1 sequencing', () => {
  assert.ok(PLATONIC_SOLIDS.tetraedro.timeline.totalSec >= 65);
  assert.ok(PLATONIC_SOLIDS.cubo.timeline.totalSec >= 150);
  assert.ok(PLATONIC_SOLIDS.dodecaedro.timeline.totalSec >= 180);

  for (const id of PLATONIC_SOLID_ORDER) {
    const solid = PLATONIC_SOLIDS[id];
    const covered = solid.steps.flatMap((s) => s.edgeIndices);
    assert.equal(covered.length, solid.edgeCount);
    assert.equal(new Set(covered).size, solid.edgeCount);
    assert.ok(solid.steps.some((s) => s.phase === 'face_threads'));
    assert.ok(solid.steps.some((s) => s.phase === 'dual_threads'));
    assert.ok(solid.timeline.pauseRangesU.length >= 4);

    if (solid.hasInfiniteDual) {
      assert.ok(solid.steps.some((s) => s.phase === 'dual_face_threads'));
      assert.ok(solid.steps.some((s) => s.phase === 'infinite_dual'));
    }

    // Strictly one stick or one thread active at a time across every frame
    for (let step = 0; step <= 400; step++) {
      const p = step / 400;
      const st = computeSolidAnimationState(solid, 12, p);
      const activeSticks = st.sticks.filter((s) => s.isActive).length;
      const activeFaceCount = st.faceThreads.filter((t) => t.isActive).length;
      const activeDualCount = st.dualThreads.filter((t) => t.isActive).length;
      const activeDualFaceCount = st.dualFaceThreads.filter((t) => t.isActive).length;
      const activeInfCount = st.infiniteThreads.filter((t) => t.isActive).length;
      const totalActive =
        activeSticks +
        activeFaceCount +
        activeDualCount +
        activeDualFaceCount +
        activeInfCount;

      assert.ok(
        totalActive <= 1,
        `${id} at p=${p} had ${totalActive} concurrent active elements`,
      );
    }

    const start = computeSolidAnimationState(solid, 12, 0);
    const end = computeSolidAnimationState(solid, 12, 1.0);
    assert.equal(start.placedStickCount, 0);
    assert.equal(end.placedStickCount, solid.edgeCount);
    assert.equal(end.placedJointCount, solid.vertexCount);
    assert.equal(end.placedFaceThreadCount, solid.faceTensionThreads.length);
    assert.equal(end.placedDualThreadCount, solid.dualEdges.length);
    assert.equal(end.placedDualFaceThreadCount, solid.dualFaceThreads.length);
    assert.equal(end.placedInfiniteThreadCount, solid.infiniteEdges.length);
    assert.equal(end.completedOuter, true);
    assert.equal(end.completedDual, true);
    assert.equal(end.completedInfinite, true);

    const step1End = getStepEndProgress(solid, 0);
    const afterStep1 = computeSolidAnimationState(solid, 12, step1End);
    assert.ok(afterStep1.placedStickCount >= solid.steps[0].edgeIndices.length);
  }
});

test('craft specs compute accurate stick, face-chord, dual-thread, and 3rd-moment lengths', () => {
  const cubeSpecs = computeCraftSpecs(PLATONIC_SOLIDS.cubo, 15);
  assert.equal(cubeSpecs.stickCount, 12);
  assert.equal(cubeSpecs.jointCount, 8);
  assert.equal(cubeSpecs.totalStickLengthCm, 180);
  assert.equal(cubeSpecs.solidHeightCm, 15);
  assert.equal(cubeSpecs.faceAngleDeg, 90);
  assert.equal(cubeSpecs.faceThreadCount, 12); // 6 square faces * 2 diagonals
  assert.equal(cubeSpecs.dualEdgeCount, 12);
  assert.equal(cubeSpecs.dualVertexCount, 6);
  assert.equal(cubeSpecs.dualFaceThreadCount, 24);
  assert.equal(cubeSpecs.infiniteEdgeCount, 12);
  assert.ok(
    Math.abs(cubeSpecs.dualEdgeCm - Number((15 / Math.SQRT2).toFixed(1))) <
      0.05,
  );
  assert.ok(Math.abs(cubeSpecs.infiniteEdgeCm - 5.0) < 0.05);
  assert.ok(cubeSpecs.totalThreadMetersWithWaste > cubeSpecs.totalDualThreadMeters);
});

test('video overlay metadata includes thread sub-phase narration, path badge, and completion label', () => {
  for (const id of PLATONIC_SOLID_ORDER) {
    const solid = PLATONIC_SOLIDS[id];
    const tl = solid.timeline;
    const midFaceP = (tl.faceSlots[0].startU + tl.faceSlots[0].endU) * 0.5;
    const midFace = getVideoOverlayMetadata(solid, 12, midFaceP);
    assert.ok(midFace.stepLabel.includes('Hilo'));
    assert.ok(midFace.activePathBadge?.includes('Sale:'));
    assert.ok(midFace.activePathBadge?.includes('Llega:'));
    assert.ok(midFace.activeSubPhase);
    // Teacher's model: every face web thread ends at the centre of its face
    if (id === 'dodecaedro' || id === 'icosaedro') {
      assert.ok(solid.faceTensionThreads[0].toLabel.startsWith('C'));
    }

    const midDualP = (tl.dualSlots[0].startU + tl.dualSlots[0].endU) * 0.5;
    const midDual = getVideoOverlayMetadata(solid, 12, midDualP);
    assert.ok(midDual.stepLabel.includes('Dual'));
    assert.ok(midDual.activePathBadge?.includes('Llega:'));

    const meta = getVideoOverlayMetadata(solid, 12, 1.0);
    assert.equal(
      meta.title,
      solid.hasInfiniteDual
        ? `${solid.name} → ${solid.dualName} → ∞`
        : `${solid.name} → ${solid.dualName}`,
    );
    assert.ok(meta.specsLine.includes(`${solid.edgeCount} palitos`));
    assert.equal(meta.progressRatio, 1);
  }
});

test('progressive outer opacity dims during interior weaving and restores 100% upon completion', () => {
  const solid = PLATONIC_SOLIDS.cubo;
  const tl = solid.timeline;
  const outerPhase = computeProgressiveOuterOpacity(0.05, true, true, 0, 0, 0, tl);
  const dualPhase = computeProgressiveOuterOpacity(
    (tl.dual.startU + tl.dual.endU) * 0.5,
    true,
    true,
    1,
    0.5,
    0,
    tl,
  );
  const infPhase = computeProgressiveOuterOpacity(
    (tl.infinite.startU + tl.infinite.endU) * 0.5,
    true,
    true,
    1,
    1,
    1,
    tl,
  );
  const facePhase = computeProgressiveOuterOpacity(
    (tl.face.startU + tl.face.endU) * 0.5,
    true,
    true,
    0.6,
    0,
    0,
    tl,
  );
  const restored = computeProgressiveOuterOpacity(1.0, true, true, 1, 1, 1, tl);

  assert.equal(outerPhase.outerStickOpacity, 1);
  assert.equal(outerPhase.faceThreadOpacity, 1);

  // While weaving the exterior web, already placed threads step back so the one
  // being placed dominates, but the structure stays readable.
  assert.ok(facePhase.faceThreadOpacity > 0.5);
  assert.ok(facePhase.faceThreadOpacity < 0.65);
  assert.ok(facePhase.outerStickOpacity > 0.7);
  assert.ok(facePhase.outerStickOpacity < 0.85);

  // Deeper interior work sends earlier tiers well behind the active one.
  assert.ok(dualPhase.outerStickOpacity < 0.66);
  assert.ok(dualPhase.outerStickOpacity > 0.58);
  assert.ok(dualPhase.faceThreadOpacity < 0.4);
  assert.ok(dualPhase.faceThreadOpacity > 0.28);

  assert.ok(infPhase.faceThreadOpacity <= 0.32);
  assert.ok(infPhase.faceThreadOpacity >= 0.24);
  assert.ok(infPhase.dualThreadOpacity <= 0.32);
  assert.ok(infPhase.dualThreadOpacity >= 0.24);
  assert.ok(infPhase.dualFaceThreadOpacity <= 0.32);
  assert.ok(infPhase.dualFaceThreadOpacity >= 0.24);
  // The active 3rd-moment family keeps enough presence to stay identifiable.
  assert.ok(infPhase.infiniteThreadOpacity >= 0.5);

  assert.equal(restored.outerStickOpacity, 1);
  assert.equal(restored.faceThreadOpacity, 1);
  assert.equal(restored.dualThreadOpacity, 1);
  assert.equal(restored.dualFaceThreadOpacity, 1);
  assert.equal(restored.infiniteThreadOpacity, 1);
});

test('every thread being placed stays 100% opaque and all fades are gradual', () => {
  for (const id of PLATONIC_SOLID_ORDER) {
    const solid = PLATONIC_SOLIDS[id];
    const step = 1 / 600;
    const previous = new Map<string, number>();

    for (let i = 0; i <= 600; i++) {
      const u = i * step;
      const state = computeSolidAnimationState(solid, 12, u);
      const families = [
        ['face', state.faceThreads],
        ['dual', state.dualThreads],
        ['dualFace', state.dualFaceThreads],
        ['infinite', state.infiniteThreads],
      ] as const;

      for (const [family, threads] of families) {
        threads.forEach((thread, index) => {
          if (thread.isActive) {
            assert.equal(
              thread.opacity,
              1,
              `${id} ${family}#${index} active at u=${u.toFixed(3)} must be fully opaque`,
            );
            assert.ok(
              thread.progress > 0 && thread.progress < 1.0001,
              `${id} ${family}#${index} active must be mid-placement`,
            );
          } else if (thread.progress > 0) {
            assert.ok(
              thread.opacity >= 0.2,
              `${id} ${family}#${index} settled opacity ${thread.opacity} fell below floor`,
            );
          }

          const key = `${family}#${index}`;
          const prev = previous.get(key);
          if (prev !== undefined) {
            // Sample spacing is in real video seconds; opacity must never jump.
            const dtSec = Math.max(1e-4, step * solid.timeline.totalSec);
            const ratePerSec = Math.abs(thread.opacity - prev) / dtSec;
            assert.ok(
              ratePerSec < 0.9,
              `${id} ${key} opacity jumped ${prev} -> ${thread.opacity} at u=${u.toFixed(3)} (${ratePerSec.toFixed(2)}/s)`,
            );
          }
          previous.set(key, thread.opacity);
        });
      }
    }

    const finished = computeSolidAnimationState(solid, 12, 1);
    const all = [
      ...finished.faceThreads,
      ...finished.dualThreads,
      ...finished.dualFaceThreads,
      ...finished.infiniteThreads,
    ];
    for (const thread of all) {
      assert.ok(
        thread.opacity > 0.99,
        `${id} finished figure must restore full thread opacity (got ${thread.opacity})`,
      );
    }
  }
});
