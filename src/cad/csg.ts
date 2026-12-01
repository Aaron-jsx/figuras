import type { CadTriangleMeshData, Vec3Obj } from './types';

/**
 * Pure TypeScript BSP-tree Constructive Solid Geometry (CSG) engine
 * supporting Union, Subtract, and Intersect on closed CadTriangleMeshData.
 */
const EPSILON = 1e-5;

interface CsgPlane {
  normal: Vec3Obj;
  w: number;
}

interface CsgVertex {
  pos: Vec3Obj;
  normal: Vec3Obj;
}

interface CsgPolygon {
  vertices: CsgVertex[];
  plane: CsgPlane;
}

function add(a: Vec3Obj, b: Vec3Obj): Vec3Obj {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a: Vec3Obj, b: Vec3Obj): Vec3Obj {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale(a: Vec3Obj, s: number): Vec3Obj {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dot(a: Vec3Obj, b: Vec3Obj): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3Obj, b: Vec3Obj): Vec3Obj {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm(v: Vec3Obj): Vec3Obj {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function lerpV(a: CsgVertex, b: CsgVertex, t: number): CsgVertex {
  return {
    pos: {
      x: a.pos.x + (b.pos.x - a.pos.x) * t,
      y: a.pos.y + (b.pos.y - a.pos.y) * t,
      z: a.pos.z + (b.pos.z - a.pos.z) * t,
    },
    normal: norm({
      x: a.normal.x + (b.normal.x - a.normal.x) * t,
      y: a.normal.y + (b.normal.y - a.normal.y) * t,
      z: a.normal.z + (b.normal.z - a.normal.z) * t,
    }),
  };
}

function makePlane(a: Vec3Obj, b: Vec3Obj, c: Vec3Obj): CsgPlane {
  const n = norm(cross(sub(b, a), sub(c, a)));
  return { normal: n, w: dot(n, a) };
}

function flipPlane(p: CsgPlane): CsgPlane {
  return { normal: scale(p.normal, -1), w: -p.w };
}

function flipPolygon(poly: CsgPolygon): CsgPolygon {
  return {
    vertices: [...poly.vertices]
      .reverse()
      .map((v) => ({ pos: { ...v.pos }, normal: scale(v.normal, -1) })),
    plane: flipPlane(poly.plane),
  };
}

function splitPolygon(
  plane: CsgPlane,
  polygon: CsgPolygon,
  coplanarFront: CsgPolygon[],
  coplanarBack: CsgPolygon[],
  front: CsgPolygon[],
  back: CsgPolygon[],
): void {
  const COPLANAR = 0;
  const FRONT = 1;
  const BACK = 2;
  const SPANNING = 3;

  let polygonType = 0;
  const types: number[] = [];
  for (const v of polygon.vertices) {
    const t = dot(plane.normal, v.pos) - plane.w;
    const type = t < -EPSILON ? BACK : t > EPSILON ? FRONT : COPLANAR;
    polygonType |= type;
    types.push(type);
  }

  switch (polygonType) {
    case COPLANAR:
      (dot(plane.normal, polygon.plane.normal) > 0
        ? coplanarFront
        : coplanarBack
      ).push(polygon);
      break;
    case FRONT:
      front.push(polygon);
      break;
    case BACK:
      back.push(polygon);
      break;
    case SPANNING: {
      const f: CsgVertex[] = [];
      const b: CsgVertex[] = [];
      for (let i = 0; i < polygon.vertices.length; i++) {
        const j = (i + 1) % polygon.vertices.length;
        const ti = types[i];
        const tj = types[j];
        const vi = polygon.vertices[i];
        const vj = polygon.vertices[j];
        if (ti !== BACK) f.push(vi);
        if (ti !== FRONT) b.push(vi);
        if ((ti | tj) === SPANNING) {
          const denom = dot(plane.normal, sub(vj.pos, vi.pos));
          const t =
            Math.abs(denom) > 1e-10
              ? (plane.w - dot(plane.normal, vi.pos)) / denom
              : 0.5;
          const v = lerpV(vi, vj, Math.max(0, Math.min(1, t)));
          f.push(v);
          b.push({ pos: { ...v.pos }, normal: { ...v.normal } });
        }
      }
      if (f.length >= 3) {
        front.push({
          vertices: f,
          plane: makePlane(f[0].pos, f[1].pos, f[2].pos),
        });
      }
      if (b.length >= 3) {
        back.push({
          vertices: b,
          plane: makePlane(b[0].pos, b[1].pos, b[2].pos),
        });
      }
      break;
    }
  }
}

class BspNode {
  plane: CsgPlane | null = null;
  front: BspNode | null = null;
  back: BspNode | null = null;
  polygons: CsgPolygon[] = [];

  constructor(polygons?: CsgPolygon[]) {
    if (polygons && polygons.length > 0) this.build(polygons);
  }

  clone(): BspNode {
    const node = new BspNode();
    node.plane = this.plane
      ? { normal: { ...this.plane.normal }, w: this.plane.w }
      : null;
    node.polygons = this.polygons.map((p) => ({
      plane: { normal: { ...p.plane.normal }, w: p.plane.w },
      vertices: p.vertices.map((v) => ({
        pos: { ...v.pos },
        normal: { ...v.normal },
      })),
    }));
    node.front = this.front ? this.front.clone() : null;
    node.back = this.back ? this.back.clone() : null;
    return node;
  }

  invert(): void {
    this.polygons = this.polygons.map(flipPolygon);
    if (this.plane) this.plane = flipPlane(this.plane);
    if (this.front) this.front.invert();
    if (this.back) this.back.invert();
    const tmp = this.front;
    this.front = this.back;
    this.back = tmp;
  }

  clipPolygons(polygons: CsgPolygon[]): CsgPolygon[] {
    if (!this.plane) return [...polygons];
    let front: CsgPolygon[] = [];
    let back: CsgPolygon[] = [];
    for (const p of polygons) {
      splitPolygon(this.plane, p, front, back, front, back);
    }
    if (this.front) front = this.front.clipPolygons(front);
    back = this.back ? this.back.clipPolygons(back) : [];
    return front.concat(back);
  }

  clipTo(bsp: BspNode): void {
    this.polygons = bsp.clipPolygons(this.polygons);
    if (this.front) this.front.clipTo(bsp);
    if (this.back) this.back.clipTo(bsp);
  }

  allPolygons(): CsgPolygon[] {
    let polys = [...this.polygons];
    if (this.front) polys = polys.concat(this.front.allPolygons());
    if (this.back) polys = polys.concat(this.back.allPolygons());
    return polys;
  }

  build(polygons: CsgPolygon[]): void {
    // Iterative stack-based build to prevent call-stack overflow on dense meshes
    const stack: Array<{ node: BspNode; polys: CsgPolygon[] }> = [
      { node: this, polys: polygons },
    ];
    while (stack.length > 0) {
      const { node, polys } = stack.pop()!;
      if (polys.length === 0) continue;
      if (!node.plane) node.plane = polys[0].plane;
      const front: CsgPolygon[] = [];
      const back: CsgPolygon[] = [];
      for (const p of polys) {
        splitPolygon(node.plane, p, node.polygons, node.polygons, front, back);
      }
      if (front.length > 0) {
        if (!node.front) node.front = new BspNode();
        stack.push({ node: node.front, polys: front });
      }
      if (back.length > 0) {
        if (!node.back) node.back = new BspNode();
        stack.push({ node: node.back, polys: back });
      }
    }
  }
}

function applyTransform(
  pos: Vec3Obj,
  translate: Vec3Obj,
  rot: Vec3Obj,
  sc: Vec3Obj,
): Vec3Obj {
  // Scale
  let x = pos.x * sc.x;
  let y = pos.y * sc.y;
  let z = pos.z * sc.z;
  // Euler XYZ
  if (Math.abs(rot.x) > 1e-6) {
    const c = Math.cos(rot.x), s = Math.sin(rot.x);
    const ny = y * c - z * s;
    const nz = y * s + z * c;
    y = ny; z = nz;
  }
  if (Math.abs(rot.y) > 1e-6) {
    const c = Math.cos(rot.y), s = Math.sin(rot.y);
    const nx = x * c + z * s;
    const nz = -x * s + z * c;
    x = nx; z = nz;
  }
  if (Math.abs(rot.z) > 1e-6) {
    const c = Math.cos(rot.z), s = Math.sin(rot.z);
    const nx = x * c - y * s;
    const ny = x * s + y * c;
    x = nx; y = ny;
  }
  return add({ x, y, z }, translate);
}

function meshToPolygons(
  mesh: CadTriangleMeshData,
  pos: Vec3Obj,
  rot: Vec3Obj,
  sc: Vec3Obj,
): CsgPolygon[] {
  const polys: CsgPolygon[] = [];
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 9) {
    const a = applyTransform({ x: p[i], y: p[i + 1], z: p[i + 2] }, pos, rot, sc);
    const b = applyTransform({ x: p[i + 3], y: p[i + 4], z: p[i + 5] }, pos, rot, sc);
    const c = applyTransform({ x: p[i + 6], y: p[i + 7], z: p[i + 8] }, pos, rot, sc);
    const ab = sub(b, a);
    const ac = sub(c, a);
    const cr = cross(ab, ac);
    if (Math.hypot(cr.x, cr.y, cr.z) < 1e-8) continue;
    const n = norm(cr);
    polys.push({
      plane: { normal: n, w: dot(n, a) },
      vertices: [
        { pos: a, normal: n },
        { pos: b, normal: n },
        { pos: c, normal: n },
      ],
    });
  }
  return polys;
}

function polygonsToMesh(polys: CsgPolygon[]): CadTriangleMeshData {
  const positions: number[] = [];
  const normals: number[] = [];
  for (const poly of polys) {
    const vs = poly.vertices;
    if (vs.length < 3) continue;
    for (let i = 2; i < vs.length; i++) {
      const a = vs[0].pos;
      const b = vs[i - 1].pos;
      const c = vs[i].pos;
      const cr = cross(sub(b, a), sub(c, a));
      if (Math.hypot(cr.x, cr.y, cr.z) < 1e-8) continue;
      const n = norm(cr);
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      normals.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
    }
  }
  return { positions, normals };
}

export type CsgOperation = 'union' | 'subtract' | 'intersect';

export function performCsgBoolean(
  meshA: CadTriangleMeshData,
  transformA: { position: Vec3Obj; rotation: Vec3Obj; scale: Vec3Obj },
  meshB: CadTriangleMeshData,
  transformB: { position: Vec3Obj; rotation: Vec3Obj; scale: Vec3Obj },
  op: CsgOperation,
): CadTriangleMeshData {
  const a = new BspNode(
    meshToPolygons(meshA, transformA.position, transformA.rotation, transformA.scale),
  );
  const b = new BspNode(
    meshToPolygons(meshB, transformB.position, transformB.rotation, transformB.scale),
  );

  if (op === 'union') {
    a.clipTo(b);
    b.clipTo(a);
    b.invert();
    b.clipTo(a);
    b.invert();
    a.build(b.allPolygons());
    return polygonsToMesh(a.allPolygons());
  }

  if (op === 'subtract') {
    a.invert();
    a.clipTo(b);
    b.clipTo(a);
    b.invert();
    b.clipTo(a);
    b.invert();
    a.build(b.allPolygons());
    a.invert();
    return polygonsToMesh(a.allPolygons());
  }

  // intersect
  a.invert();
  b.clipTo(a);
  b.invert();
  a.clipTo(b);
  b.clipTo(a);
  a.build(b.allPolygons());
  a.invert();
  return polygonsToMesh(a.allPolygons());
}
