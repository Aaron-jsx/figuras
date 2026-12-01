import assert from 'node:assert/strict';
import test from 'node:test';
import { PLATONIC_SOLIDS } from '../geometry/platonicSolids';
import {
  buildH264CodecConfigs,
  computeAssemblyTimelineProgress,
  computeCappedBitrate,
  computeChapterSlateOpacity,
  computeComparisonBlend,
  computeComparisonClipProgress,
  computeGuidedTutorialCameraPose,
  computeMultiSolidSegment,
  computeWeightedMultiSolidSegment,
  getClipDurationSec,
  getExportRenderSpec,
  getPerspectiveCameraPose,
  getSolidChapterDurationSec,
} from './mp4Exporter';
import {
  TEACHER_CLIP_SPECS,
  computeSynchronizedClipTime,
  getTeacherSyncedCameraPose,
} from './teacherClips';

test('assembly timeline progress advances steadily, completes before finale, and drives comparison blend', () => {
  const tetSec = getSolidChapterDurationSec('tetraedro', 'slow_fluid');
  assert.ok(tetSec >= 75, `tetraedro tutorial must be >= 75s (got ${tetSec}s)`);

  const start = computeAssemblyTimelineProgress(0, 'slow_fluid', tetSec);
  const mid = computeAssemblyTimelineProgress(0.5, 'slow_fluid', tetSec);
  const finale = computeAssemblyTimelineProgress(0.95, 'slow_fluid', tetSec);
  const end = computeAssemblyTimelineProgress(1, 'slow_fluid', tetSec);

  assert.equal(start, 0);
  assert.ok(mid > 0.45 && mid < 0.65);
  assert.equal(finale, 1);
  assert.equal(end, 1);

  assert.equal(computeChapterSlateOpacity(0, tetSec), 1);
  assert.equal(computeChapterSlateOpacity(0.15, tetSec), 0);

  assert.equal(computeComparisonBlend(0.5, tetSec), 0);
  assert.equal(computeComparisonBlend(0.99, tetSec), 1);

  assert.equal(computeComparisonClipProgress(0.5, tetSec), 0);
  assert.equal(computeComparisonClipProgress(1, tetSec), 1);

  assert.ok(
    getClipDurationSec('montaje', 'fhd30', 'ultra_slow', 'current', 18, 'tetraedro') >
      getClipDurationSec('3_4', 'fhd30', 'slow_fluid', 'current', 18, 'tetraedro'),
  );
  assert.ok(
    getClipDurationSec('3_4', 'fhd30', 'normal', 'all_solids') >
      getClipDurationSec('3_4', 'fhd30', 'normal', 'current', 18, 'icosaedro'),
  );
});

test('computeCappedBitrate bounds output size when maxSizeMb > 0 and leaves uncapped when maxSizeMb = 0', () => {
  for (const limitMb of [8, 15, 25, 50] as const) {
    for (const dur of [75, 180]) {
      const bps = computeCappedBitrate(12_000_000, dur, limitMb);
      const estimatedMb = (bps * dur) / 8 / (1024 * 1024);
      if (bps > 420_000) {
        assert.ok(
          estimatedMb <= limitMb,
          `estimated ${estimatedMb.toFixed(2)} MB exceeded cap ${limitMb} MB at dur=${dur}s`,
        );
      }
      assert.ok(bps >= 420_000);
    }
  }
  assert.equal(computeCappedBitrate(7_000_000, 120, 0), 7_000_000);
});

test('guided tutorial camera zooms closer for origin/tie knots and pulls back during pauses', () => {
  const originCam = computeGuidedTutorialCameraPose({
    centerY: 6,
    distance: 32,
    progress: 0.4,
    activeFocus: {
      point: [3, 4, 5],
      outwardNormal: [0, 0.5, 0.86],
      phase: 'face_threads',
      subPhase: 'origin',
      isMacroTieOff: true,
    },
    isStepPause: false,
    isRestoringOpacity: false,
  });
  const pauseCam = computeGuidedTutorialCameraPose({
    centerY: 6,
    distance: 32,
    progress: 0.45,
    isStepPause: true,
    isRestoringOpacity: false,
  });
  const distOrigin = Math.hypot(
    originCam.position[0] - originCam.target[0],
    originCam.position[1] - originCam.target[1],
    originCam.position[2] - originCam.target[2],
  );
  const distPause = Math.hypot(
    pauseCam.position[0] - pauseCam.target[0],
    pauseCam.position[1] - pauseCam.target[1],
    pauseCam.position[2] - pauseCam.target[2],
  );
  assert.ok(distOrigin < distPause);
});

test('multi-shot montage steps cleanly through all 5 camera stages', () => {
  const poses = [0.1, 0.35, 0.56, 0.72, 0.9].map((p) =>
    getPerspectiveCameraPose('montaje', p, 8, 40),
  );
  assert.deepEqual(
    poses.map((p) => p.shotIndex),
    [1, 2, 3, 4, 5],
  );
});

test('multi-solid compilation and weighted segmentation split timeline cleanly across all 5 Platonic solids', () => {
  const seg0 = computeMultiSolidSegment(0.05, 5);
  const seg2 = computeMultiSolidSegment(0.45, 5);
  const seg4 = computeMultiSolidSegment(1.0, 5);

  assert.equal(seg0.solidIndex, 0);
  assert.equal(seg2.solidIndex, 2);
  assert.equal(seg4.solidIndex, 4);
  assert.equal(seg4.segmentProgress, 1);

  const weights = [
    PLATONIC_SOLIDS.tetraedro.timeline.totalSec,
    PLATONIC_SOLIDS.cubo.timeline.totalSec,
    PLATONIC_SOLIDS.octaedro.timeline.totalSec,
    PLATONIC_SOLIDS.dodecaedro.timeline.totalSec,
    PLATONIC_SOLIDS.icosaedro.timeline.totalSec,
  ];
  assert.equal(computeWeightedMultiSolidSegment(0.02, weights).solidIndex, 0);
  assert.equal(computeWeightedMultiSolidSegment(0.95, weights).solidIndex, 4);
  assert.equal(computeWeightedMultiSolidSegment(1.0, weights).segmentProgress, 1);
});

test('teacher clip choreography computes bounded clip times and synchronized rotation + tilt poses', () => {
  const tStart = computeSynchronizedClipTime('dodecaedro', 0, 4.6);
  const tEnd = computeSynchronizedClipTime('dodecaedro', 1, 4.6);
  assert.ok(tEnd > tStart);
  assert.ok(tEnd < 4.6);

  const p0 = getTeacherSyncedCameraPose('tetraedro', 0, 6, 32);
  const p1 = getTeacherSyncedCameraPose('tetraedro', 1, 6, 32);
  const movedDist = Math.hypot(
    p1.position[0] - p0.position[0],
    p1.position[1] - p0.position[1],
    p1.position[2] - p0.position[2],
  );
  assert.ok(movedDist > 1.0, 'synchronized camera must move smoothly with teacher video');
  assert.ok(
    Math.abs(p1.tiltEulerRad[0] - p0.tiltEulerRad[0]) > 1.0,
    'tetraedro synchronized pose must match the end-of-clip roll',
  );
  assert.ok(
    Math.abs(TEACHER_CLIP_SPECS.octaedro.tiltEulerRad[2] + Math.atan(Math.SQRT2)) < 1e-5,
  );
});

test('export render spec preserves full resolution/fps for all_solids and prioritizes quality VBR H.264', () => {
  assert.deepEqual(getExportRenderSpec('fhd30', 'all_solids'), {
    width: 1920,
    height: 1080,
    fps: 30,
  });
  assert.deepEqual(getExportRenderSpec('fhd60', 'all_solids'), {
    width: 1920,
    height: 1080,
    fps: 60,
  });
  assert.deepEqual(getExportRenderSpec('qhd1440', 'all_solids'), {
    width: 2560,
    height: 1440,
    fps: 30,
  });

  const configs1080 = buildH264CodecConfigs(1920, 1080, 30, 7_000_000);
  assert.equal(configs1080[0].codec, 'avc1.64002a');
  assert.equal(configs1080[0].bitrateMode, 'variable');
  assert.equal(configs1080[0].latencyMode, 'quality');

  const configs1440 = buildH264CodecConfigs(2560, 1440, 30, 11_000_000);
  assert.equal(configs1440[0].codec, 'avc1.640033');
  assert.equal(configs1440[0].bitrateMode, 'variable');
  assert.equal(configs1440[0].latencyMode, 'quality');
});
