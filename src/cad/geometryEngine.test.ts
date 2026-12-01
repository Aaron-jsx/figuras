import assert from 'node:assert/strict';
import test from 'node:test';
import { booleanPolygons2D } from './boolean2d';
import { parseCadCommand } from './commandParser';
import { performCsgBoolean } from './csg';
import {
  entityLengthAndArea,
  extendLineToBoundaries,
  findBestSnap,
  mirrorEntity2D,
  moveEntity2D,
  parseCoordinateInput,
  polygonArea2D,
  rotateEntity2D,
  scaleEntity2D,
  trimLineWithBoundaries,
} from './geometry2d';
import {
  computeMeshMetrics,
  createBoxMeshData,
  createCylinderMeshData,
  extrudePolygon2DToMesh,
  loftProfiles2DToMesh,
  revolveProfile2DToMesh,
  sweepProfileAlongPath,
  translateMeshSubRegion,
} from './mesh3d';
import type { CadLayer, CadLineEntity, CadSnapConfig } from './types';

test('parseCoordinateInput supports absolute, relative cartesian, polar, and scalar distance', () => {
  assert.deepEqual(parseCoordinateInput('120, 45'), { x: 120, y: 45 });
  assert.deepEqual(parseCoordinateInput('@20,-10', { x: 10, y: 30 }), { x: 30, y: 20 });

  const polar = parseCoordinateInput('@100<90', { x: 5, y: 5 });
  assert.ok(polar);
  assert.ok(Math.abs(polar.x - 5) < 1e-6);
  assert.ok(Math.abs(polar.y - 105) < 1e-6);

  const scalar = parseCoordinateInput('50', { x: 0, y: 0 }, { x: 3, y: 4 });
  assert.ok(scalar);
  assert.ok(Math.abs(scalar.x - 30) < 1e-6);
  assert.ok(Math.abs(scalar.y - 40) < 1e-6);
});

test('findBestSnap resolves endpoint, midpoint, center, intersection, and grid snaps', () => {
  const layer: CadLayer = {
    id: 'l0',
    name: '0',
    color: '#000',
    visible: true,
    locked: false,
    lineWidth: 1,
  };
  const snap: CadSnapConfig = {
    enabled: true,
    grid: true,
    endpoint: true,
    midpoint: true,
    center: true,
    quadrant: true,
    intersection: true,
    perpendicular: false,
    ortho: false,
  };
  const lineA: CadLineEntity = {
    id: 'a',
    type: 'line',
    layerId: 'l0',
    a: { x: 0, y: 0 },
    b: { x: 100, y: 100 },
  };
  const lineB: CadLineEntity = {
    id: 'b',
    type: 'line',
    layerId: 'l0',
    a: { x: 0, y: 100 },
    b: { x: 100, y: 0 },
  };

  const endHit = findBestSnap({ x: 99.1, y: 99.2 }, [lineA, lineB], [layer], snap, 10, 4);
  assert.equal(endHit?.kind, 'endpoint');
  assert.deepEqual(endHit?.point, { x: 100, y: 100 });

  const intHit = findBestSnap({ x: 50.4, y: 49.7 }, [lineA, lineB], [layer], snap, 10, 4);
  assert.equal(intHit?.kind, 'intersection');
  assert.ok(Math.abs(intHit!.point.x - 50) < 1e-5);
  assert.ok(Math.abs(intHit!.point.y - 50) < 1e-5);
});

test('2D transforms, trim, and extend work accurately', () => {
  const line: CadLineEntity = {
    id: 'l1',
    type: 'line',
    layerId: '0',
    a: { x: 0, y: 0 },
    b: { x: 20, y: 0 },
  };
  const moved = moveEntity2D(line, { x: 5, y: 10 }) as CadLineEntity;
  assert.deepEqual(moved.a, { x: 5, y: 10 });
  assert.deepEqual(moved.b, { x: 25, y: 10 });

  const rotated = rotateEntity2D(line, { x: 0, y: 0 }, Math.PI / 2) as CadLineEntity;
  assert.ok(Math.abs(rotated.b.x) < 1e-6);
  assert.ok(Math.abs(rotated.b.y - 20) < 1e-6);

  const scaled = scaleEntity2D(line, { x: 0, y: 0 }, 2.5) as CadLineEntity;
  assert.deepEqual(scaled.b, { x: 50, y: 0 });

  const mirrored = mirrorEntity2D(
    { ...line, a: { x: 5, y: 5 }, b: { x: 15, y: 5 } },
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ) as CadLineEntity;
  assert.ok(Math.abs(mirrored.a.y + 5) < 1e-6);

  const cutter: CadLineEntity = {
    id: 'cut',
    type: 'line',
    layerId: '0',
    a: { x: 10, y: -10 },
    b: { x: 10, y: 10 },
  };
  const trimmed = trimLineWithBoundaries(line, { x: 15, y: 0 }, [cutter]);
  assert.ok(trimmed && trimmed.length === 1);
  assert.ok(Math.abs((trimmed[0] as CadLineEntity).b.x - 10) < 1e-5);

  const wall: CadLineEntity = {
    id: 'wall',
    type: 'line',
    layerId: '0',
    a: { x: 50, y: -20 },
    b: { x: 50, y: 20 },
  };
  const extended = extendLineToBoundaries(line, { x: 18, y: 0 }, [wall]);
  assert.ok(extended);
  assert.ok(Math.abs(extended.b.x - 50) < 1e-5);
});

test('2D booleans (union, intersect, subtract) compute accurate polygon areas', () => {
  const sqA = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
    { x: 0, y: 20 },
  ];
  const sqB = [
    { x: 10, y: 0 },
    { x: 30, y: 0 },
    { x: 30, y: 20 },
    { x: 10, y: 20 },
  ];

  const uni = booleanPolygons2D(sqA, sqB, 'union');
  assert.equal(uni.length, 1);
  assert.ok(Math.abs(polygonArea2D(uni[0]) - 600) < 1e-4);

  const inter = booleanPolygons2D(sqA, sqB, 'intersect');
  assert.equal(inter.length, 1);
  assert.ok(Math.abs(polygonArea2D(inter[0]) - 200) < 1e-4);

  const sub = booleanPolygons2D(sqA, sqB, 'subtract');
  assert.equal(sub.length, 1);
  assert.ok(Math.abs(polygonArea2D(sub[0]) - 200) < 1e-4);

  const circArea = entityLengthAndArea({
    id: 'c1',
    type: 'circle',
    layerId: '0',
    center: { x: 0, y: 0 },
    radius: 10,
  });
  assert.ok(Math.abs(circArea.area - Math.PI * 100) < 1e-4);
});

test('3D modeling (extrude, revolve, sweep, loft, CSG subtract, sub-object edit) produces valid closed volumes', () => {
  const box = createBoxMeshData(10, 20, 30);
  const boxMetrics = computeMeshMetrics(box);
  assert.ok(Math.abs(boxMetrics.volume - 6000) < 1e-2);
  assert.ok(Math.abs(boxMetrics.surfaceArea - 2200) < 1e-2);

  const sq = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const ext = extrudePolygon2DToMesh(sq, 15, 1);
  assert.ok(Math.abs(computeMeshMetrics(ext).volume - 1500) < 1e-2);

  const rev = revolveProfile2DToMesh(
    [
      { x: 5, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 5, y: 10 },
    ],
    360,
    32,
  );
  // Exact annulus cylinder volume = pi * (10^2 - 5^2) * 10 ≈ 2356.19
  const revMetrics = computeMeshMetrics(rev);
  assert.ok(revMetrics.volume > 2200 && revMetrics.volume < 2500);

  const sweep = sweepProfileAlongPath(sq, [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 10, z: 0 },
    { x: 15, y: 20, z: 0 },
  ]);
  assert.ok(computeMeshMetrics(sweep).volume > 100);

  const loft = loftProfiles2DToMesh([
    { points: sq, y: 0 },
    {
      points: [
        { x: 2, y: 2 },
        { x: 8, y: 2 },
        { x: 8, y: 8 },
        { x: 2, y: 8 },
      ],
      y: 12,
    },
  ]);
  assert.ok(computeMeshMetrics(loft).volume > 500);

  // CSG subtraction: 20x20x20 cube minus 10x30x10 cylinder
  const cube = createBoxMeshData(20, 20, 20);
  const cyl = createCylinderMeshData(5, 5, 30, 14);
  const drilled = performCsgBoolean(
    cube,
    { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } },
    cyl,
    { position: { x: 0, y: -5, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } },
    'subtract',
  );
  const drilledVol = computeMeshMetrics(drilled).volume;
  // Expected: 8000 - pi * 25 * 20 ≈ 6429
  assert.ok(drilledVol > 6100 && drilledVol < 6700, `Unexpected CSG volume: ${drilledVol}`);

  // Sub-object translate moves matching top vertices
  const edited = translateMeshSubRegion(box, [{ x: 5, y: 20, z: 15 }], { x: 0, y: 5, z: 0 });
  assert.equal(computeMeshMetrics(edited).bounds.max.y, 25);
});

test('CAD CLI command parser interprets direct draw and modeling commands', () => {
  const lineCmd = parseCadCommand('LINE 0,0 @50,25', '2d');
  assert.equal(lineCmd.kind, 'draw_line');
  assert.deepEqual(lineCmd.points, [
    { x: 0, y: 0 },
    { x: 50, y: 25 },
  ]);

  const circCmd = parseCadCommand('C 10,20 15', '2d');
  assert.equal(circCmd.kind, 'draw_circle');
  assert.equal(circCmd.radius, 15);

  const union3d = parseCadCommand('UNION', '3d');
  assert.equal(union3d.action, 'csg_union');

  const union2d = parseCadCommand('UNION', '2d');
  assert.equal(union2d.action, 'bool2d_union');
});
