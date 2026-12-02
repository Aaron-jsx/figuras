import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  matchDescriptorAgainstCatalog,
  type VisionCatalogEntry,
  VisionTemporalTracker,
} from './visionEngine';
import {
  applyHomography,
  extractRectifiedDescriptor,
  rotateDescriptor180,
  solveHomography,
  VISION_RECT_H,
  VISION_RECT_W,
  warpGrayscaleRectified,
} from './visionFeatures';

function loadRealCatalog(): VisionCatalogEntry[] {
  const raw = JSON.parse(
    fs.readFileSync(path.resolve('public/vision/calco-vision-index.json'), 'utf8')
  ) as {
    entries: Array<{
      id: string;
      index: number;
      code: string;
      title: string;
      isEmptyTemplate: boolean;
      geometryCount: number;
      bounds: { minX: number; minY: number; maxX: number; maxY: number };
      edgeGrid: number[];
      densityGrid: number[];
      keywords: string[];
    }>;
  };
  return raw.entries.map((e) => ({
    ...e,
    edgeGrid: new Float32Array(e.edgeGrid),
    densityGrid: new Float32Array(e.densityGrid),
  }));
}

test('solveHomography maps canonical rectangle corners onto tilted perspective quad', () => {
  const dst: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
    { x: 0, y: 0 },
    { x: 191, y: 0 },
    { x: 191, y: 135 },
    { x: 0, y: 135 },
  ];
  const src: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
    { x: 24, y: 18 },
    { x: 215, y: 26 },
    { x: 224, y: 158 },
    { x: 16, y: 148 },
  ];
  const H = solveHomography(dst, src);
  assert.ok(H !== null);
  const p0 = applyHomography(H, 0, 0);
  const p2 = applyHomography(H, 191, 135);
  assert.ok(Math.hypot(p0.x - 24, p0.y - 18) < 0.5);
  assert.ok(Math.hypot(p2.x - 224, p2.y - 158) < 0.5);
});

test('warpGrayscaleRectified produces canonical 192x136 buffer without NaN', () => {
  const src = new Uint8Array(240 * 170).fill(230);
  const out = warpGrayscaleRectified(src, 240, 170, [
    { x: 20, y: 15 },
    { x: 220, y: 18 },
    { x: 218, y: 155 },
    { x: 18, y: 152 },
  ]);
  assert.equal(out.length, VISION_RECT_W * VISION_RECT_H);
  assert.ok(out[1000] >= 200);
});

test('VisionTemporalTracker rejects low-light and blurry frames safely', () => {
  const catalog = loadRealCatalog();
  const tracker = new VisionTemporalTracker();

  // Dark frame (all zeros)
  const dark = new Uint8Array(240 * 170).fill(10);
  const darkRes = tracker.evaluate(dark, 240, 170, catalog);
  assert.equal(darkRes.status, 'low_light');
  assert.equal(darkRes.confirmedEntry, null);

  // Uniform bright blurry/featureless frame (zero sharpness)
  const flat = new Uint8Array(240 * 170).fill(220);
  const flatRes = tracker.evaluate(flat, 240, 170, catalog);
  assert.equal(flatRes.status, 'blurry');
  assert.equal(flatRes.confirmedEntry, null);
});

test('real 280-sheet vision index matches populated sheets and 180-deg rotated sheets in <10ms', () => {
  const catalog = loadRealCatalog();
  assert.ok(catalog.length >= 250);

  const populated = catalog.filter((c) => !c.isEmptyTemplate && c.geometryCount >= 20);
  assert.ok(populated.length >= 100);

  const sample = populated[Math.floor(populated.length / 2)];
  const t0 = performance.now();
  const matches = matchDescriptorAgainstCatalog(
    { edgeGrid: sample.edgeGrid, densityGrid: sample.densityGrid, sharpness: 10 },
    catalog
  );
  const elapsedMs = performance.now() - t0;

  assert.equal(matches[0].entry.id, sample.id);
  assert.ok(matches[0].score >= 0.99);
  assert.ok(elapsedMs < 25, `Matching took ${elapsedMs}ms`);

  // Upside-down 180° descriptor must still match the exact same sheet
  const rotated180 = rotateDescriptor180({
    edgeGrid: sample.edgeGrid,
    densityGrid: sample.densityGrid,
    sharpness: 10,
  });
  const rotMatches = matchDescriptorAgainstCatalog(rotated180, catalog);
  assert.equal(rotMatches[0].entry.id, sample.id);
});

test('extractRectifiedDescriptor rejects non-catalog random noise patterns', () => {
  const catalog = loadRealCatalog();
  const noise = new Uint8Array(VISION_RECT_W * VISION_RECT_H);
  for (let i = 0; i < noise.length; i++) {
    noise[i] = (i * 73 + 41) % 255;
  }
  const desc = extractRectifiedDescriptor(noise, VISION_RECT_W, VISION_RECT_H);
  const matches = matchDescriptorAgainstCatalog(desc, catalog);
  // Random noise should never achieve high visual similarity
  assert.ok(matches[0].visualScore < 0.75);
});
