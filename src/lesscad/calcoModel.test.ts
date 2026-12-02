import assert from 'node:assert/strict';
import test from 'node:test';
import { computeCalcoTiles, computePixelsPerDrawingUnit } from './calcoModel';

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
