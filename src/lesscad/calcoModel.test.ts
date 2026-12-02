import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clipLineToBox,
  computeCalcoTiles,
  computePixelsPerDrawingUnit,
  tessellateBulgeSegment,
} from './calcoModel';

test('computes exact pixels per DWG mm unit at 1:1, 1:10, and 1:50 scales', () => {
  // Assume calibrated screen has 40 px per 1 cm (i.e. 4 px per 1 mm)
  const pxPerCm = 40;
  // At 1:1 (insunits=4 -> mm): 1 mm = 0.1 cm => 4 px
  assert.ok(Math.abs(computePixelsPerDrawingUnit(pxPerCm, 4, 1) - 4) < 1e-6);
  // At 1:10: 1 mm drawing = 0.1 mm physical = 0.4 px
  assert.ok(Math.abs(computePixelsPerDrawingUnit(pxPerCm, 4, 10) - 0.4) < 1e-6);
  // At 1:50: 1 mm drawing = 0.08 px
  assert.ok(Math.abs(computePixelsPerDrawingUnit(pxPerCm, 4, 50) - 0.08) < 1e-6);
});

test('splits oversized drawing into overlapping tile regions with labels', () => {
  const tiles = computeCalcoTiles(
    { minX: 0, minY: 0, maxX: 500, maxY: 300 },
    300,
    200,
    0.15
  );
  assert.ok(tiles.length >= 4);
  assert.equal(tiles[0].label, 'A1');
  // Adjacent tiles must overlap in X
  assert.ok(tiles[1].bounds.minX < tiles[0].bounds.maxX);
});

test('clipLineToBox rejects neighboring lines outside sheet bounds and clips crossing lines', () => {
  const sheet = { minX: 0, minY: 0, maxX: 200, maxY: 150 };
  // Neighboring sheet line 1.5 units below (previously leaked with pad=4)
  assert.equal(clipLineToBox(10, -1.5, 190, -1.5, sheet, 0.08), null);
  // Crossing line is clipped cleanly to [0, 200]
  const clipped = clipLineToBox(-50, 75, 250, 75, sheet, 0.05);
  assert.ok(clipped !== null);
  assert.ok(Math.abs(clipped.x1 - -0.05) < 1e-6);
  assert.ok(Math.abs(clipped.x2 - 200.05) < 1e-6);
});

test('tessellateBulgeSegment produces smooth arc points for semicircle bulge = 1', () => {
  const pts = tessellateBulgeSegment({ x: 0, y: 0 }, { x: 100, y: 0 }, 1);
  assert.ok(pts.length >= 8);
  // Midpoint of upper/lower semicircle should have |y| ≈ 50
  const mid = pts[Math.floor(pts.length / 2) - 1];
  assert.ok(Math.abs(Math.abs(mid.y) - 50) < 6);
});
