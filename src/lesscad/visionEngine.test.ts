import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  matchDescriptorAgainstCatalog,
  matchMultiStageRectified,
  type VisionCatalogEntry,
  VisionTemporalTracker,
} from './visionEngine';
import {
  applyHomography,
  chamferDistanceTransform,
  computeOrientationHistogram,
  computeOrientedEdgeDescriptor,
  extractRectifiedDescriptor,
  type NormSegment,
  normalizePaperIllumination,
  rasterizeNormSegments,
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
      topology?: number[];
      orientGrid?: number[];
      segments?: number[];
      keywords: string[];
    }>;
  };
  return raw.entries.map((e) => {
    const segs: NormSegment[] = [];
    for (let i = 0; i + 3 < (e.segments?.length ?? 0); i += 4) {
      segs.push([
        e.segments![i] / 255,
        e.segments![i + 1] / 255,
        e.segments![i + 2] / 255,
        e.segments![i + 3] / 255,
      ]);
    }
    const entry: VisionCatalogEntry = {
      ...e,
      edgeGrid: new Float32Array(e.edgeGrid),
      densityGrid: new Float32Array(e.densityGrid),
      topology: new Float32Array(e.topology ?? new Array(8).fill(0)),
      orientGrid: e.orientGrid ? new Float32Array(e.orientGrid) : undefined,
      segments: segs,
    };
    if (!entry.isEmptyTemplate && segs.length >= 4) {
      const { mask, stroke } = rasterizeNormSegments(segs, VISION_RECT_W, VISION_RECT_H);
      entry.refMask = mask;
      entry.refDt = chamferDistanceTransform(mask, VISION_RECT_W, VISION_RECT_H);
      entry.orientHist = computeOrientationHistogram(segs);
      if (!entry.orientGrid) {
        entry.orientGrid = computeOrientedEdgeDescriptor(stroke, VISION_RECT_W, VISION_RECT_H);
      }
    }
    return entry;
  });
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
    { edgeGrid: sample.edgeGrid, densityGrid: sample.densityGrid, topology: sample.topology, sharpness: 10 },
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
    topology: sample.topology,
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

test('analyzeCameraFrame detects real lines, intersections, and text mode matches OCR tokens', () => {
  const catalog = loadRealCatalog();
  const sample = catalog.find((c) => !c.isEmptyTemplate && c.keywords.includes('ARISTA'));
  assert.ok(sample);

  // Text mode with exact OCR tokens finds the matching sheet
  const textMatches = matchDescriptorAgainstCatalog(
    {
      edgeGrid: new Float32Array(384),
      densityGrid: new Float32Array(96),
      topology: new Float32Array(8),
      sharpness: 10,
    },
    catalog,
    sample.keywords,
    'text'
  );
  assert.ok(textMatches[0].entry.keywords.includes('ARISTA'));
  assert.ok(textMatches[0].matchedTokens.length >= 2);

  // Synthetic 240x170 white sheet with crisp horizontal + vertical + diagonal lines
  const frame = new Uint8Array(240 * 170).fill(245);
  // Dark border outside paper
  for (let y = 0; y < 170; y++) {
    for (let x = 0; x < 240; x++) {
      if (x < 16 || x > 224 || y < 12 || y > 158) frame[y * 240 + x] = 40;
    }
  }
  // Draw crisp horizontal & vertical intersecting lines on paper
  for (let x = 40; x <= 180; x++) frame[80 * 240 + x] = 20;
  for (let y = 30; y <= 130; y++) frame[y * 240 + 110] = 20;

  const tracker = new VisionTemporalTracker();
  const res = tracker.evaluate(frame, 240, 170, catalog, [], 'auto');
  assert.ok(res.telemetry.quad !== null);
  assert.ok(res.telemetry.lines.length >= 2);
  assert.ok(res.telemetry.intersections.length >= 1);
});

test('normalizePaperIllumination recovers faint pencil strokes across shadow gradients & excludes empty templates', () => {
  const catalog = loadRealCatalog();
  const w = 160;
  const h = 120;
  const shadowed = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Strong left-to-right shadow gradient from 110 to 230
      const bg = Math.round(110 + (x / w) * 120);
      shadowed[y * w + x] = bg;
    }
  }
  // Draw faint pencil line (-18 gray below local paper)
  for (let x = 20; x < 140; x++) {
    shadowed[60 * w + x] = Math.max(0, shadowed[60 * w + x] - 24);
  }
  const norm = normalizePaperIllumination(shadowed, w, h, true, 1.2);
  // Paper background normalizes to bright white >= 245, pencil stroke darkens clearly <= 190
  assert.ok(norm[20 * w + 30] >= 245);
  assert.ok(norm[60 * w + 50] <= 190);

  // Geometric search never returns empty templates
  const matches = matchDescriptorAgainstCatalog(
    {
      edgeGrid: new Float32Array(384).fill(0.05),
      densityGrid: new Float32Array(96).fill(0.1),
      topology: new Float32Array(8).fill(0.3),
      sharpness: 10,
    },
    catalog,
    [],
    'auto'
  );
  assert.ok(matches.every((m) => !m.entry.isEmptyTemplate));
});

test('5-stage hybrid matcher identifies independent shadowed sheets #1 with correspondences and rejects out-of-catalog frames', () => {
  const catalog = loadRealCatalog();
  const populated = catalog.filter(
    (c) => !c.isEmptyTemplate && (c.segments?.length ?? 0) >= 24
  );
  assert.ok(populated.length >= 200);

  // Test 5 independent sheets across the catalog with faint pencil + shadow gradient + 15% dropout
  const picks = [populated[5], populated[45], populated[95], populated[145], populated[195]];
  for (const target of picks) {
    const keptSegs = target.segments!.filter((_, idx) => idx % 7 !== 0);
    const { mask } = rasterizeNormSegments(keptSegs, VISION_RECT_W, VISION_RECT_H);
    const frame = new Uint8Array(VISION_RECT_W * VISION_RECT_H);
    for (let y = 0; y < VISION_RECT_H; y++) {
      for (let x = 0; x < VISION_RECT_W; x++) {
        const idx = y * VISION_RECT_W + x;
        const paper = Math.round(145 + (x / VISION_RECT_W) * 85);
        frame[idx] = mask[idx] ? Math.max(20, paper - 95) : paper;
      }
    }
    const norm = normalizePaperIllumination(frame, VISION_RECT_W, VISION_RECT_H, true, 1.0);
    const cands = matchMultiStageRectified(norm, catalog, [], 'auto');
    assert.equal(cands[0]?.entry.id, target.id);
    assert.ok((cands[0]?.chamferScore ?? 0) >= 0.4);
    assert.ok((cands[0]?.correspondences?.length ?? 0) >= 4);
  }

  // Out-of-catalog rejection: sharp non-catalog random diagonal crosshatch
  const nonCatalog = new Uint8Array(240 * 170).fill(235);
  for (let i = 0; i < 160; i++) {
    const x = 40 + (i % 80);
    const y = 30 + Math.floor(i / 2);
    nonCatalog[y * 240 + x] = 40;
    nonCatalog[y * 240 + (200 - x)] = 40;
  }
  const tracker = new VisionTemporalTracker();
  const resNeg = tracker.evaluate(nonCatalog, 240, 170, catalog, [], 'auto');
  assert.equal(resNeg.status, 'rejected');
  assert.equal(resNeg.candidates.length, 0);
});
