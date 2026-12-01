import { polygonSignedArea2D } from './geometry2d';
import type { CadTriangleMeshData, Vec2, Vec3Obj } from './types';

function subV3(a: Vec3Obj, b: Vec3Obj): Vec3Obj {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function crossV3(a: Vec3Obj, b: Vec3Obj): Vec3Obj {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normV3(v: Vec3Obj): Vec3Obj {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function pushTri(
  positions: number[],
  normals: number[],
  a: Vec3Obj,
  b: Vec3Obj,
  c: Vec3Obj,
): void {
  const ab = subV3(b, a);
  const ac = subV3(c, a);
  const n = normV3(crossV3(ab, ac));
  positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  normals.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
}

/**
 * Ear-clipping triangulation for arbitrary simple 2D polygons (convex or concave).
 * Returns triangle index triples referencing `pts`.
 */
export function triangulatePolygon2D(rawPts: Vec2[]): number[] {
  const pts =
    polygonSignedArea2D(rawPts) >= 0 ? rawPts : [...rawPts].reverse();
  const n = pts.length;
  if (n < 3) return [];
  if (n === 3) return [0, 1, 2];

  const indices: number[] = [];
  for (let i = 0; i < n; i++) indices.push(i);

  const area2 = (a: Vec2, b: Vec2, c: Vec2) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

  const pointInTri = (p: Vec2, a: Vec2, b: Vec2, c: Vec2) => {
    const c1 = area2(a, b, p);
    const c2 = area2(b, c, p);
    const c3 = area2(c, a, p);
    return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
  };

  const out: number[] = [];
  let guard = 0;
  while (indices.length > 3 && guard < n * n + 10) {
    guard++;
    let clipped = false;
    for (let i = 0; i < indices.length; i++) {
      const iPrev = indices[(i - 1 + indices.length) % indices.length];
      const iCurr = indices[i];
      const iNext = indices[(i + 1) % indices.length];
      const a = pts[iPrev];
      const b = pts[iCurr];
      const c = pts[iNext];
      if (area2(a, b, c) <= 1e-9) continue;

      let containsOther = false;
      for (let j = 0; j < indices.length; j++) {
        const idx = indices[j];
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        if (pointInTri(pts[idx], a, b, c)) {
          containsOther = true;
          break;
        }
      }
      if (!containsOther) {
        out.push(iPrev, iCurr, iNext);
        indices.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (indices.length === 3) {
    out.push(indices[0], indices[1], indices[2]);
  }
  return out;
}

export function createBoxMeshData(
  width: number,
  height: number,
  depth: number,
): CadTriangleMeshData {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const v: Vec3Obj[] = [
    { x: -hw, y: 0, z: hd },
    { x: hw, y: 0, z: hd },
    { x: hw, y: height, z: hd },
    { x: -hw, y: height, z: hd },
    { x: -hw, y: 0, z: -hd },
    { x: hw, y: 0, z: -hd },
    { x: hw, y: height, z: -hd },
    { x: -hw, y: height, z: -hd },
  ];
  const quads: Array<[number, number, number, number]> = [
    [0, 1, 2, 3], // front
    [5, 4, 7, 6], // back
    [1, 5, 6, 2], // right
    [4, 0, 3, 7], // left
    [3, 2, 6, 7], // top
    [4, 5, 1, 0], // bottom
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  for (const [a, b, c, d] of quads) {
    pushTri(positions, normals, v[a], v[b], v[c]);
    pushTri(positions, normals, v[a], v[c], v[d]);
  }
  return { positions, normals };
}

export function createCylinderMeshData(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  segments = 28,
): CadTriangleMeshData {
  const positions: number[] = [];
  const normals: number[] = [];
  const topCenter: Vec3Obj = { x: 0, y: height, z: 0 };
  const botCenter: Vec3Obj = { x: 0, y: 0, z: 0 };

  for (let i = 0; i < segments; i++) {
    const a0 = (i * Math.PI * 2) / segments;
    const a1 = ((i + 1) * Math.PI * 2) / segments;
    const b0: Vec3Obj = { x: Math.cos(a0) * radiusBottom, y: 0, z: Math.sin(a0) * radiusBottom };
    const b1: Vec3Obj = { x: Math.cos(a1) * radiusBottom, y: 0, z: Math.sin(a1) * radiusBottom };
    const t0: Vec3Obj = { x: Math.cos(a0) * radiusTop, y: height, z: Math.sin(a0) * radiusTop };
    const t1: Vec3Obj = { x: Math.cos(a1) * radiusTop, y: height, z: Math.sin(a1) * radiusTop };

    if (radiusBottom > 1e-5) {
      pushTri(positions, normals, botCenter, b0, b1);
    }
    if (radiusTop > 1e-5) {
      pushTri(positions, normals, topCenter, t1, t0);
    }
    if (radiusBottom > 1e-5 && radiusTop > 1e-5) {
      pushTri(positions, normals, b0, t0, t1);
      pushTri(positions, normals, b0, t1, b1);
    } else if (radiusTop <= 1e-5) {
      pushTri(positions, normals, b0, topCenter, b1);
    }
  }
  return { positions, normals };
}

export function createSphereMeshData(
  radius: number,
  widthSegs = 24,
  heightSegs = 16,
): CadTriangleMeshData {
  const positions: number[] = [];
  const normals: number[] = [];
  const pt = (lat: number, lon: number): Vec3Obj => ({
    x: radius * Math.sin(lat) * Math.cos(lon),
    y: radius + radius * Math.cos(lat),
    z: radius * Math.sin(lat) * Math.sin(lon),
  });

  for (let i = 0; i < heightSegs; i++) {
    const lat0 = (i * Math.PI) / heightSegs;
    const lat1 = ((i + 1) * Math.PI) / heightSegs;
    for (let j = 0; j < widthSegs; j++) {
      const lon0 = (j * Math.PI * 2) / widthSegs;
      const lon1 = ((j + 1) * Math.PI * 2) / widthSegs;
      const p00 = pt(lat0, lon0);
      const p01 = pt(lat0, lon1);
      const p10 = pt(lat1, lon0);
      const p11 = pt(lat1, lon1);
      if (i > 0) pushTri(positions, normals, p00, p11, p01);
      if (i < heightSegs - 1) pushTri(positions, normals, p00, p10, p11);
    }
  }
  return { positions, normals };
}

export function createTorusMeshData(
  majorRadius: number,
  tubeRadius: number,
  radialSegs = 28,
  tubularSegs = 16,
): CadTriangleMeshData {
  const positions: number[] = [];
  const normals: number[] = [];
  const pt = (u: number, v: number): Vec3Obj => ({
    x: (majorRadius + tubeRadius * Math.cos(v)) * Math.cos(u),
    y: tubeRadius + tubeRadius * Math.sin(v),
    z: (majorRadius + tubeRadius * Math.cos(v)) * Math.sin(u),
  });

  for (let i = 0; i < radialSegs; i++) {
    const u0 = (i * Math.PI * 2) / radialSegs;
    const u1 = ((i + 1) * Math.PI * 2) / radialSegs;
    for (let j = 0; j < tubularSegs; j++) {
      const v0 = (j * Math.PI * 2) / tubularSegs;
      const v1 = ((j + 1) * Math.PI * 2) / tubularSegs;
      const p00 = pt(u0, v0);
      const p10 = pt(u1, v0);
      const p11 = pt(u1, v1);
      const p01 = pt(u0, v1);
      pushTri(positions, normals, p00, p10, p11);
      pushTri(positions, normals, p00, p11, p01);
    }
  }
  return { positions, normals };
}

/**
 * Extrudes a 2D closed polygon (in XZ CAD ground plane) along +Y by `height`.
 * Supports optional `taperScale` (1.0 = vertical walls, <1 = tapered pyramid/frustum).
 */
export function extrudePolygon2DToMesh(
  rawPts: Vec2[],
  height: number,
  taperScale = 1,
): CadTriangleMeshData {
  const basePts =
    polygonSignedArea2D(rawPts) >= 0 ? [...rawPts] : [...rawPts].reverse();
  if (basePts.length < 3) return { positions: [], normals: [] };

  let cx = 0;
  let cy = 0;
  for (const p of basePts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= basePts.length;
  cy /= basePts.length;

  // Map 2D (x, y) -> 3D (x, height_Y, -y) so +Y in 2D maps nicely to -Z in 3D right-handed space
  const bot3: Vec3Obj[] = basePts.map((p) => ({ x: p.x, y: 0, z: -p.y }));
  const top3: Vec3Obj[] = basePts.map((p) => ({
    x: cx + (p.x - cx) * taperScale,
    y: height,
    z: -(cy + (p.y - cy) * taperScale),
  }));

  const tris = triangulatePolygon2D(basePts);
  const positions: number[] = [];
  const normals: number[] = [];

  // Bottom cap (facing -Y in right-handed (x, height, -y) coordinates)
  for (let i = 0; i < tris.length; i += 3) {
    pushTri(positions, normals, bot3[tris[i]], bot3[tris[i + 2]], bot3[tris[i + 1]]);
  }
  // Top cap (facing +Y)
  for (let i = 0; i < tris.length; i += 3) {
    pushTri(positions, normals, top3[tris[i]], top3[tris[i + 1]], top3[tris[i + 2]]);
  }
  // Side walls
  for (let i = 0; i < basePts.length; i++) {
    const j = (i + 1) % basePts.length;
    pushTri(positions, normals, bot3[i], bot3[j], top3[j]);
    pushTri(positions, normals, bot3[i], top3[j], top3[i]);
  }

  return { positions, normals };
}

/**
 * Revolves a 2D profile (x = radial distance from Y axis, y = elevation) around Y axis.
 */
export function revolveProfile2DToMesh(
  profile: Vec2[],
  angleDeg = 360,
  segments = 28,
): CadTriangleMeshData {
  if (profile.length < 2) return { positions: [], normals: [] };
  const positions: number[] = [];
  const normals: number[] = [];
  const fullCircle = Math.abs(angleDeg - 360) < 1e-3;
  const maxRad = (Math.max(10, Math.min(360, angleDeg)) * Math.PI) / 180;

  // Ensure radial coordinates are positive and offset if centered near 0
  const minX = Math.min(...profile.map((p) => p.x));
  const shiftX = minX < 0 ? -minX + 2 : 0;
  const pts = profile.map((p) => ({ r: Math.max(0.05, p.x + shiftX), y: p.y }));
  const minY = Math.min(...pts.map((p) => p.y));

  const ringAt = (theta: number): Vec3Obj[] =>
    pts.map((p) => ({
      x: Math.cos(theta) * p.r,
      y: p.y - minY,
      z: Math.sin(theta) * p.r,
    }));

  const rings: Vec3Obj[][] = [];
  for (let s = 0; s <= segments; s++) {
    const th = (s * maxRad) / segments;
    rings.push(ringAt(th));
  }

  for (let s = 0; s < segments; s++) {
    const r0 = rings[s];
    const r1 = rings[s + 1];
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      pushTri(positions, normals, r0[i], r1[i], r1[j]);
      pushTri(positions, normals, r0[i], r1[j], r0[j]);
    }
  }

  if (!fullCircle && pts.length >= 3) {
    const tris = triangulatePolygon2D(pts.map((p) => ({ x: p.r, y: p.y })));
    for (let i = 0; i < tris.length; i += 3) {
      pushTri(
        positions,
        normals,
        rings[0][tris[i]],
        rings[0][tris[i + 2]],
        rings[0][tris[i + 1]],
      );
      pushTri(
        positions,
        normals,
        rings[segments][tris[i]],
        rings[segments][tris[i + 1]],
        rings[segments][tris[i + 2]],
      );
    }
  }

  return { positions, normals };
}

/**
 * Sweeps a 2D closed section along a 3D path using parallel transport frames.
 */
export function sweepProfileAlongPath(
  section2D: Vec2[],
  path3D: Vec3Obj[],
): CadTriangleMeshData {
  if (section2D.length < 3 || path3D.length < 2) {
    return { positions: [], normals: [] };
  }
  const sec =
    polygonSignedArea2D(section2D) >= 0 ? [...section2D] : [...section2D].reverse();
  let cx = 0;
  let cy = 0;
  for (const p of sec) {
    cx += p.x;
    cy += p.y;
  }
  cx /= sec.length;
  cy /= sec.length;
  const localSec = sec.map((p) => ({ x: p.x - cx, y: p.y - cy }));

  const rings: Vec3Obj[][] = [];
  for (let i = 0; i < path3D.length; i++) {
    const prev = path3D[Math.max(0, i - 1)];
    const next = path3D[Math.min(path3D.length - 1, i + 1)];
    const tangent = normV3(subV3(next, prev));
    const upRef: Vec3Obj =
      Math.abs(tangent.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const right = normV3(crossV3(upRef, tangent));
    const binorm = normV3(crossV3(tangent, right));
    const center = path3D[i];
    rings.push(
      localSec.map((lp) => ({
        x: center.x + right.x * lp.x + binorm.x * lp.y,
        y: center.y + right.y * lp.x + binorm.y * lp.y,
        z: center.z + right.z * lp.x + binorm.z * lp.y,
      })),
    );
  }

  const positions: number[] = [];
  const normals: number[] = [];
  for (let s = 0; s < rings.length - 1; s++) {
    const r0 = rings[s];
    const r1 = rings[s + 1];
    for (let i = 0; i < localSec.length; i++) {
      const j = (i + 1) % localSec.length;
      pushTri(positions, normals, r0[i], r0[j], r1[j]);
      pushTri(positions, normals, r0[i], r1[j], r1[i]);
    }
  }

  const tris = triangulatePolygon2D(localSec);
  const startRing = rings[0];
  const endRing = rings[rings.length - 1];
  for (let i = 0; i < tris.length; i += 3) {
    pushTri(
      positions,
      normals,
      startRing[tris[i]],
      startRing[tris[i + 2]],
      startRing[tris[i + 1]],
    );
    pushTri(
      positions,
      normals,
      endRing[tris[i]],
      endRing[tris[i + 1]],
      endRing[tris[i + 2]],
    );
  }

  return { positions, normals };
}

/**
 * Lofts a solid smoothly between 2+ closed 2D profiles placed at ascending Y elevations.
 */
export function loftProfiles2DToMesh(
  profiles: Array<{ points: Vec2[]; y: number }>,
  samplesPerRing = 32,
): CadTriangleMeshData {
  if (profiles.length < 2) return { positions: [], normals: [] };
  const resample = (raw: Vec2[], n: number): Vec2[] => {
    const ccw = polygonSignedArea2D(raw) >= 0 ? [...raw] : [...raw].reverse();
    const out: Vec2[] = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * ccw.length;
      const idx = Math.floor(t) % ccw.length;
      const next = (idx + 1) % ccw.length;
      const f = t - Math.floor(t);
      out.push({
        x: ccw[idx].x + (ccw[next].x - ccw[idx].x) * f,
        y: ccw[idx].y + (ccw[next].y - ccw[idx].y) * f,
      });
    }
    return out;
  };

  const sorted = [...profiles].sort((a, b) => a.y - b.y);
  const rings: Vec3Obj[][] = sorted.map((pr) =>
    resample(pr.points, samplesPerRing).map((p) => ({
      x: p.x,
      y: pr.y,
      z: -p.y,
    })),
  );

  const positions: number[] = [];
  const normals: number[] = [];
  for (let r = 0; r < rings.length - 1; r++) {
    const r0 = rings[r];
    const r1 = rings[r + 1];
    for (let i = 0; i < samplesPerRing; i++) {
      const j = (i + 1) % samplesPerRing;
      pushTri(positions, normals, r0[i], r0[j], r1[j]);
      pushTri(positions, normals, r0[i], r1[j], r1[i]);
    }
  }

  const bot2 = resample(sorted[0].points, samplesPerRing);
  const top2 = resample(sorted[sorted.length - 1].points, samplesPerRing);
  const botTris = triangulatePolygon2D(bot2);
  const topTris = triangulatePolygon2D(top2);
  for (let i = 0; i < botTris.length; i += 3) {
    pushTri(
      positions,
      normals,
      rings[0][botTris[i]],
      rings[0][botTris[i + 2]],
      rings[0][botTris[i + 1]],
    );
  }
  const last = rings[rings.length - 1];
  for (let i = 0; i < topTris.length; i += 3) {
    pushTri(
      positions,
      normals,
      last[topTris[i]],
      last[topTris[i + 1]],
      last[topTris[i + 2]],
    );
  }

  return { positions, normals };
}

/**
 * Computes exact signed mesh volume, surface area, vertex count, and triangle count.
 */
export function computeMeshMetrics(mesh: CadTriangleMeshData): {
  volume: number;
  surfaceArea: number;
  triangleCount: number;
  vertexCount: number;
  bounds: { min: Vec3Obj; max: Vec3Obj };
} {
  const pos = mesh.positions;
  let signedVol = 0;
  let area = 0;
  const min: Vec3Obj = { x: Infinity, y: Infinity, z: Infinity };
  const max: Vec3Obj = { x: -Infinity, y: -Infinity, z: -Infinity };

  for (let i = 0; i < pos.length; i += 9) {
    const x0 = pos[i], y0 = pos[i + 1], z0 = pos[i + 2];
    const x1 = pos[i + 3], y1 = pos[i + 4], z1 = pos[i + 5];
    const x2 = pos[i + 6], y2 = pos[i + 7], z2 = pos[i + 8];

    min.x = Math.min(min.x, x0, x1, x2);
    min.y = Math.min(min.y, y0, y1, y2);
    min.z = Math.min(min.z, z0, z1, z2);
    max.x = Math.max(max.x, x0, x1, x2);
    max.y = Math.max(max.y, y0, y1, y2);
    max.z = Math.max(max.z, z0, z1, z2);

    // Signed tetrahedron volume: (1/6) * v0 . (v1 x v2)
    const cx = y1 * z2 - z1 * y2;
    const cy = z1 * x2 - x1 * z2;
    const cz = x1 * y2 - y1 * x2;
    signedVol += (x0 * cx + y0 * cy + z0 * cz) / 6;

    // Triangle area: 0.5 * |(v1 - v0) x (v2 - v0)|
    const ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
    const bx = x2 - x0, by = y2 - y0, bz = z2 - z0;
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    area += 0.5 * Math.hypot(nx, ny, nz);
  }

  return {
    volume: Math.abs(signedVol),
    surfaceArea: area,
    triangleCount: Math.floor(pos.length / 9),
    vertexCount: Math.floor(pos.length / 3),
    bounds: {
      min: Number.isFinite(min.x) ? min : { x: 0, y: 0, z: 0 },
      max: Number.isFinite(max.x) ? max : { x: 0, y: 0, z: 0 },
    },
  };
}

/**
 * Translates all vertices matching a clicked vertex/edge/face position within tolerance
 * for real sub-object 3D mesh editing.
 */
export function translateMeshSubRegion(
  mesh: CadTriangleMeshData,
  anchorPoints: Vec3Obj[],
  delta: Vec3Obj,
  tolerance = 0.05,
): CadTriangleMeshData {
  const nextPos = [...mesh.positions];
  for (let i = 0; i < nextPos.length; i += 3) {
    const vx = nextPos[i];
    const vy = nextPos[i + 1];
    const vz = nextPos[i + 2];
    const matches = anchorPoints.some(
      (a) => Math.hypot(vx - a.x, vy - a.y, vz - a.z) <= tolerance,
    );
    if (matches) {
      nextPos[i] = vx + delta.x;
      nextPos[i + 1] = vy + delta.y;
      nextPos[i + 2] = vz + delta.z;
    }
  }
  const nextNormals = new Array<number>(nextPos.length);
  for (let i = 0; i < nextPos.length; i += 9) {
    const a = { x: nextPos[i], y: nextPos[i + 1], z: nextPos[i + 2] };
    const b = { x: nextPos[i + 3], y: nextPos[i + 4], z: nextPos[i + 5] };
    const c = { x: nextPos[i + 6], y: nextPos[i + 7], z: nextPos[i + 8] };
    const n = normV3(crossV3(subV3(b, a), subV3(c, a)));
    nextNormals[i] = nextNormals[i + 3] = nextNormals[i + 6] = n.x;
    nextNormals[i + 1] = nextNormals[i + 4] = nextNormals[i + 7] = n.y;
    nextNormals[i + 2] = nextNormals[i + 5] = nextNormals[i + 8] = n.z;
  }
  return { positions: nextPos, normals: nextNormals };
}
