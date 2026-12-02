import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAngleDegrees,
  computeDistance,
  computePolygonAreaAndPerimeter,
  formatAreaInUnit,
  getUnitMeta,
} from './measurements';
import { lineSegmentIntersection, polylineSegmentLength } from './spatialCad';

function assertClose(actual: number, expected: number, eps = 1e-6): void {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `Expected ${actual} to be within ${eps} of ${expected}`
  );
}

test('computes exact 2D distance, deltas, and angle (3-4-5 triangle)', () => {
  const res = computeDistance({ x: 100, y: 200 }, { x: 103, y: 204 });
  assertClose(res.distance, 5);
  assertClose(res.dx, 3);
  assertClose(res.dy, 4);
  assertClose(res.angleDeg, (Math.atan2(4, 3) * 180) / Math.PI);
});

test('computes exact polygon area and perimeter for 100x100 mm square', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];
  const { area, perimeter } = computePolygonAreaAndPerimeter(square);
  assertClose(area, 10000);
  assertClose(perimeter, 400);

  assert.equal(getUnitMeta(4).short, 'mm');
  assert.ok(formatAreaInUnit(area, 4, 'mm2').includes('10'));
  assert.ok(formatAreaInUnit(area, 4, 'cm2').includes('100'));
  assert.ok(formatAreaInUnit(area, 4, 'm2').includes('0,01'));
});

test('computes exact area and perimeter for L-shaped polygon', () => {
  const lShape = [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 50 },
    { x: 50, y: 50 },
    { x: 50, y: 150 },
    { x: 0, y: 150 },
  ];
  const { area, perimeter } = computePolygonAreaAndPerimeter(lShape);
  assertClose(area, 15000);
  assertClose(perimeter, 700);
});

test('computes exact interior angles (90, 45, 180, 60 deg)', () => {
  assertClose(computeAngleDegrees({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 10 }), 90);
  assertClose(computeAngleDegrees({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 10 }), 45);
  assertClose(computeAngleDegrees({ x: -10, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 180);
  assertClose(
    computeAngleDegrees({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 5 * Math.sqrt(3) }),
    60
  );
});

test('computes exact polyline arc length with bulge = 1 (semicircle)', () => {
  const len = polylineSegmentLength(0, 0, 100, 0, 1);
  assertClose(len, 50 * Math.PI, 1e-5);
});

test('computes exact segment intersection for Object Snap', () => {
  const inter = lineSegmentIntersection(
    { x1: 0, y1: 0, x2: 100, y2: 100, entityId: 'a' },
    { x1: 0, y1: 100, x2: 100, y2: 0, entityId: 'b' }
  );
  assert.ok(inter !== null);
  assertClose(inter.x, 50);
  assertClose(inter.y, 50);
});
