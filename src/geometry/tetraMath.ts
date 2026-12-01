export type Vec3 = [number, number, number];

export const SQRT2 = Math.SQRT2;
export const SQRT3 = Math.sqrt(3);
export const REGULAR_TET_HEIGHT_RATIO = Math.sqrt(2 / 3); // ~0.81649658
export const REGULAR_TET_OPP_EDGE_DIST_RATIO = 1 / Math.SQRT2; // ~0.70710678
export const REGULAR_TET_DIHEDRAL_DEG = (Math.acos(1 / 3) * 180) / Math.PI; // ~70.528779 deg

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale3(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

export function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function len3(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

export function dist3(a: Vec3, b: Vec3): number {
  return len3(sub3(a, b));
}

export function norm3(v: Vec3): Vec3 {
  const l = len3(v);
  if (l < 1e-12) return [0, 0, 0];
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function midpoint3(a: Vec3, b: Vec3): Vec3 {
  return [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
}

export function centroid3(pts: Vec3[]): Vec3 {
  const n = pts.length || 1;
  let x = 0;
  let y = 0;
  let z = 0;
  for (const p of pts) {
    x += p[0];
    y += p[1];
    z += p[2];
  }
  return [x / n, y / n, z / n];
}

export function rotateZAround(p: Vec3, pivot: Vec3, angleRad: number): Vec3 {
  const dx = p[0] - pivot[0];
  const dy = p[1] - pivot[1];
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return [
    pivot[0] + dx * c - dy * s,
    pivot[1] + dx * s + dy * c,
    p[2],
  ];
}

/**
 * Builds an exact regular tetrahedron bilaterally symmetric about Z = 0,
 * given a transverse Z-axis edge centered at (cx, cy, 0) spanning z in [-L/2, +L/2],
 * and the direction angle in the XY plane pointing toward the opposite edge midpoint.
 */
export function makeTetraFromTransverseZEdge(
  cx: number,
  cy: number,
  L: number,
  dirAngleRad: number,
): [Vec3, Vec3, Vec3, Vec3] {
  const h = L * REGULAR_TET_OPP_EDGE_DIST_RATIO;
  const half = L * 0.5;
  const ux = Math.cos(dirAngleRad);
  const uy = Math.sin(dirAngleRad);
  const vx = -uy;
  const vy = ux;

  const mx = cx + h * ux;
  const my = cy + h * uy;

  const v0: Vec3 = [mx + half * vx, my + half * vy, 0];
  const v1: Vec3 = [mx - half * vx, my - half * vy, 0];
  const v2: Vec3 = [cx, cy, +half];
  const v3: Vec3 = [cx, cy, -half];
  return [v0, v1, v2, v3];
}

/**
 * Builds an exact regular tetrahedron bilaterally symmetric about Z = 0,
 * given a spine edge pA -> pB on Z = 0 (with |pB - pA| = L),
 * placing the transverse Z-edge on side (+1 or -1 relative to left-normal of pA->pB).
 */
export function makeSymmetricTetFromSpineEdge(
  pA: [number, number],
  pB: [number, number],
  side: 1 | -1,
): [Vec3, Vec3, Vec3, Vec3] {
  const dx = pB[0] - pA[0];
  const dy = pB[1] - pA[1];
  const L = Math.hypot(dx, dy);
  const ux = dx / L;
  const uy = dy / L;
  const nx = -uy * side;
  const ny = ux * side;
  const h = L * REGULAR_TET_OPP_EDGE_DIST_RATIO;
  const mx = (pA[0] + pB[0]) * 0.5 + h * nx;
  const my = (pA[1] + pB[1]) * 0.5 + h * ny;
  const half = L * 0.5;

  return [
    [pA[0], pA[1], 0],
    [pB[0], pB[1], 0],
    [mx, my, +half],
    [mx, my, -half],
  ];
}

/**
 * Builds an exact regular tetrahedron with one equilateral face lying flush on an arbitrary
 * 3D equilateral base plane defined by faceCentroid, unit normal `outNormal`, and unit
 * tangent direction `edgeDir` along one base edge.
 * The base edge center sits at `baseEdgeMid`, and the 3rd base vertex lies toward `inPlaneDir`
 * (orthogonal to `edgeDir` inside the base plane).
 */
export function makeTetraOnPlane(
  edgeMid: Vec3,
  edgeDir: Vec3,
  inPlaneDir: Vec3,
  outNormal: Vec3,
  L: number,
): [Vec3, Vec3, Vec3, Vec3] {
  const half = L * 0.5;
  const triH = L * (SQRT3 / 2);
  const tetH = L * REGULAR_TET_HEIGHT_RATIO;

  const u = norm3(edgeDir);
  const v = norm3(inPlaneDir);
  const n = norm3(outNormal);

  const a = add3(edgeMid, scale3(u, half));
  const b = sub3(edgeMid, scale3(u, half));
  const c = add3(edgeMid, scale3(v, triH));
  const faceCentroid = centroid3([a, b, c]);
  const apex = add3(faceCentroid, scale3(n, tetH));
  return [a, b, c, apex];
}

/**
 * Reflects a regular tetrahedron's apex across an equilateral face (a, b, c)
 * to produce an exact flush face-to-face neighbor.
 */
export function reflectAcrossFace(
  a: Vec3,
  b: Vec3,
  c: Vec3,
  apex: Vec3,
): [Vec3, Vec3, Vec3, Vec3] {
  const n = norm3(cross3(sub3(b, a), sub3(c, a)));
  const d = dot3(sub3(apex, a), n);
  const reflected = sub3(apex, scale3(n, 2 * d));
  return [a, b, c, reflected];
}

/**
 * Computes all 6 edge lengths of a tetrahedron (4 vertices).
 */
export function getTetraEdgeLengths(verts: [Vec3, Vec3, Vec3, Vec3]): number[] {
  const edges: number[] = [];
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      edges.push(dist3(verts[i], verts[j]));
    }
  }
  return edges;
}

/**
 * Ensures consistent outward winding on the 4 triangular faces of a tetrahedron.
 */
export function getOutwardFaces(
  verts: [Vec3, Vec3, Vec3, Vec3],
): Array<[number, number, number]> {
  const center = centroid3(verts);
  const raw: Array<[number, number, number]> = [
    [0, 1, 2],
    [0, 2, 3],
    [0, 3, 1],
    [1, 3, 2],
  ];
  return raw.map(([i0, i1, i2]) => {
    const a = verts[i0];
    const b = verts[i1];
    const c = verts[i2];
    const n = cross3(sub3(b, a), sub3(c, a));
    const faceMid = centroid3([a, b, c]);
    if (dot3(n, sub3(faceMid, center)) < 0) {
      return [i0, i2, i1];
    }
    return [i0, i1, i2];
  });
}
