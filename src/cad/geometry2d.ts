import type {
  CadArcEntity,
  CadBezierEntity,
  CadCircleEntity,
  CadEntity2D,
  CadLayer,
  CadLineEntity,
  CadPolygonEntity,
  CadPolylineEntity,
  CadRectEntity,
  CadSnapConfig,
  CadSnapMatch,
  CadUnit,
  Vec2,
} from './types';

export function uid(prefix = 'id'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36).slice(-4)}`;
}

export function dist2(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function lerp2(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function add2(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function sub2(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function unitConversionFactor(from: CadUnit, to: CadUnit): number {
  const toMm: Record<CadUnit, number> = {
    mm: 1,
    cm: 10,
    m: 1000,
    in: 25.4,
  };
  return toMm[from] / toMm[to];
}

/**
 * Parses AutoCAD-style coordinate syntax:
 * - "120,45" (absolute)
 * - "@50,-20" (relative cartesian)
 * - "@80<45" (relative polar: distance < angle deg)
 * - "60" (scalar distance along current pointer direction from basePoint)
 */
export function parseCoordinateInput(
  raw: string,
  basePoint?: Vec2 | null,
  cursorHint?: Vec2 | null,
): Vec2 | null {
  const s = raw.trim().replace(/\s+/g, '');
  if (!s) return null;

  if (s.startsWith('@')) {
    const body = s.slice(1);
    const origin = basePoint ?? { x: 0, y: 0 };
    if (body.includes('<')) {
      const [dStr, aStr] = body.split('<');
      const d = Number(dStr);
      const deg = Number(aStr);
      if (!Number.isFinite(d) || !Number.isFinite(deg)) return null;
      const rad = (deg * Math.PI) / 180;
      return {
        x: origin.x + Math.cos(rad) * d,
        y: origin.y + Math.sin(rad) * d,
      };
    }
    if (body.includes(',')) {
      const [dxStr, dyStr] = body.split(',');
      const dx = Number(dxStr);
      const dy = Number(dyStr);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
      return { x: origin.x + dx, y: origin.y + dy };
    }
    return null;
  }

  if (s.includes(',')) {
    const [xStr, yStr] = s.split(',');
    const x = Number(xStr);
    const y = Number(yStr);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  }

  if (s.includes('<') && basePoint) {
    const [dStr, aStr] = s.split('<');
    const d = Number(dStr);
    const deg = Number(aStr);
    if (!Number.isFinite(d) || !Number.isFinite(deg)) return null;
    const rad = (deg * Math.PI) / 180;
    return {
      x: basePoint.x + Math.cos(rad) * d,
      y: basePoint.y + Math.sin(rad) * d,
    };
  }

  // Scalar length along vector basePoint -> cursorHint
  const scalar = Number(s);
  if (Number.isFinite(scalar) && basePoint && cursorHint) {
    const dx = cursorHint.x - basePoint.x;
    const dy = cursorHint.y - basePoint.y;
    const len = Math.hypot(dx, dy) || 1;
    return {
      x: basePoint.x + (dx / len) * scalar,
      y: basePoint.y + (dy / len) * scalar,
    };
  }

  return null;
}

/**
 * Evaluates a Catmull-Rom / quadratic-cubic spline curve into smooth polyline points.
 */
export function sampleSplinePoints(
  controlPts: Vec2[],
  closed = false,
  samplesPerSeg = 16,
): Vec2[] {
  if (controlPts.length <= 2) return [...controlPts];
  if (controlPts.length === 4 && !closed) {
    // Standard cubic Bezier when 4 control points
    const [p0, p1, p2, p3] = controlPts;
    const out: Vec2[] = [];
    const total = samplesPerSeg * 2;
    for (let i = 0; i <= total; i++) {
      const t = i / total;
      const mt = 1 - t;
      out.push({
        x:
          mt * mt * mt * p0.x +
          3 * mt * mt * t * p1.x +
          3 * mt * t * t * p2.x +
          t * t * t * p3.x,
        y:
          mt * mt * mt * p0.y +
          3 * mt * mt * t * p1.y +
          3 * mt * t * t * p2.y +
          t * t * t * p3.y,
      });
    }
    return out;
  }

  // Catmull-Rom smooth spline through arbitrary N points
  const pts = closed ? [...controlPts] : [controlPts[0], ...controlPts, controlPts[controlPts.length - 1]];
  const out: Vec2[] = [];
  const segCount = closed ? controlPts.length : controlPts.length - 1;

  for (let i = 0; i < segCount; i++) {
    const p0 = closed
      ? pts[(i - 1 + pts.length) % pts.length]
      : pts[i];
    const p1 = closed ? pts[i] : pts[i + 1];
    const p2 = closed ? pts[(i + 1) % pts.length] : pts[i + 2];
    const p3 = closed ? pts[(i + 2) % pts.length] : pts[i + 3];

    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x:
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y:
          0.5 *
          (2 * p1.y +
            (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  if (!closed) out.push(controlPts[controlPts.length - 1]);
  return out;
}

/**
 * Converts any 2D entity into a sampled list of line segments for snapping,
 * intersections, bounding box, and export.
 */
export function entityToSegments(entity: CadEntity2D): Array<[Vec2, Vec2]> {
  switch (entity.type) {
    case 'line':
      return [[entity.a, entity.b]];
    case 'polyline': {
      const segs: Array<[Vec2, Vec2]> = [];
      for (let i = 0; i < entity.points.length - 1; i++) {
        segs.push([entity.points[i], entity.points[i + 1]]);
      }
      if (entity.closed && entity.points.length > 2) {
        segs.push([entity.points[entity.points.length - 1], entity.points[0]]);
      }
      return segs;
    }
    case 'rect': {
      const corners = getRectCorners(entity);
      return [
        [corners[0], corners[1]],
        [corners[1], corners[2]],
        [corners[2], corners[3]],
        [corners[3], corners[0]],
      ];
    }
    case 'polygon': {
      const verts = getPolygonVertices(entity);
      const segs: Array<[Vec2, Vec2]> = [];
      for (let i = 0; i < verts.length; i++) {
        segs.push([verts[i], verts[(i + 1) % verts.length]]);
      }
      return segs;
    }
    case 'circle': {
      const pts = sampleCircle(entity.center, entity.radius, 48);
      const segs: Array<[Vec2, Vec2]> = [];
      for (let i = 0; i < pts.length; i++) {
        segs.push([pts[i], pts[(i + 1) % pts.length]]);
      }
      return segs;
    }
    case 'arc': {
      const pts = sampleArc(entity);
      const segs: Array<[Vec2, Vec2]> = [];
      for (let i = 0; i < pts.length - 1; i++) {
        segs.push([pts[i], pts[i + 1]]);
      }
      return segs;
    }
    case 'ellipse': {
      const pts = sampleEllipse(entity.center, entity.rx, entity.ry, entity.rotation, 48);
      const segs: Array<[Vec2, Vec2]> = [];
      for (let i = 0; i < pts.length; i++) {
        segs.push([pts[i], pts[(i + 1) % pts.length]]);
      }
      return segs;
    }
    case 'bezier': {
      const pts = sampleSplinePoints(entity.points, Boolean(entity.closed), 14);
      const segs: Array<[Vec2, Vec2]> = [];
      for (let i = 0; i < pts.length - 1; i++) {
        segs.push([pts[i], pts[i + 1]]);
      }
      if (entity.closed && pts.length > 2) {
        segs.push([pts[pts.length - 1], pts[0]]);
      }
      return segs;
    }
    case 'hatch': {
      const segs: Array<[Vec2, Vec2]> = [];
      for (let i = 0; i < entity.boundary.length; i++) {
        segs.push([
          entity.boundary[i],
          entity.boundary[(i + 1) % entity.boundary.length],
        ]);
      }
      return segs;
    }
    default:
      return [];
  }
}

export function getRectCorners(r: CadRectEntity): [Vec2, Vec2, Vec2, Vec2] {
  const cx = r.x + r.width * 0.5;
  const cy = r.y + r.height * 0.5;
  const raw: [Vec2, Vec2, Vec2, Vec2] = [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height },
  ];
  const rot = r.rotation ?? 0;
  if (Math.abs(rot) < 1e-8) return raw;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return raw.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
  }) as [Vec2, Vec2, Vec2, Vec2];
}

export function getPolygonVertices(poly: CadPolygonEntity): Vec2[] {
  const out: Vec2[] = [];
  const sides = Math.max(3, Math.round(poly.sides));
  for (let i = 0; i < sides; i++) {
    const ang = poly.rotation + (i * Math.PI * 2) / sides;
    out.push({
      x: poly.center.x + Math.cos(ang) * poly.radius,
      y: poly.center.y + Math.sin(ang) * poly.radius,
    });
  }
  return out;
}

export function sampleCircle(center: Vec2, radius: number, segments = 48): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < segments; i++) {
    const ang = (i * Math.PI * 2) / segments;
    out.push({
      x: center.x + Math.cos(ang) * radius,
      y: center.y + Math.sin(ang) * radius,
    });
  }
  return out;
}

export function sampleArc(arc: CadArcEntity, segments = 32): Vec2[] {
  let sweep = arc.endAngle - arc.startAngle;
  while (sweep <= 0) sweep += Math.PI * 2;
  const out: Vec2[] = [];
  for (let i = 0; i <= segments; i++) {
    const ang = arc.startAngle + (sweep * i) / segments;
    out.push({
      x: arc.center.x + Math.cos(ang) * arc.radius,
      y: arc.center.y + Math.sin(ang) * arc.radius,
    });
  }
  return out;
}

export function sampleEllipse(
  center: Vec2,
  rx: number,
  ry: number,
  rotation: number,
  segments = 48,
): Vec2[] {
  const cosR = Math.cos(rotation);
  const sinR = Math.sin(rotation);
  const out: Vec2[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i * Math.PI * 2) / segments;
    const lx = Math.cos(t) * rx;
    const ly = Math.sin(t) * ry;
    out.push({
      x: center.x + lx * cosR - ly * sinR,
      y: center.y + lx * sinR + ly * cosR,
    });
  }
  return out;
}

/**
 * Extracts a closed polygon ring from any 2D entity (used for extrusion,
 * hatch fills, area calculation, and 2D boolean operations).
 */
export function entityToClosedPolygon(entity: CadEntity2D): Vec2[] | null {
  switch (entity.type) {
    case 'rect':
      return getRectCorners(entity);
    case 'polygon':
      return getPolygonVertices(entity);
    case 'circle':
      return sampleCircle(entity.center, entity.radius, 48);
    case 'ellipse':
      return sampleEllipse(
        entity.center,
        entity.rx,
        entity.ry,
        entity.rotation,
        48,
      );
    case 'polyline':
      return entity.points.length >= 3 ? [...entity.points] : null;
    case 'bezier':
      return entity.points.length >= 3
        ? sampleSplinePoints(entity.points, true, 12)
        : null;
    case 'hatch':
      return entity.boundary.length >= 3 ? [...entity.boundary] : null;
    default:
      return null;
  }
}

export function polygonArea2D(pts: Vec2[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

export function polygonSignedArea2D(pts: Vec2[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

export function entityLengthAndArea(entity: CadEntity2D): {
  length: number;
  area: number;
} {
  if (entity.type === 'circle') {
    return {
      length: 2 * Math.PI * entity.radius,
      area: Math.PI * entity.radius * entity.radius,
    };
  }
  if (entity.type === 'ellipse') {
    const a = entity.rx;
    const b = entity.ry;
    const h = Math.pow(a - b, 2) / Math.max(1e-8, Math.pow(a + b, 2));
    return {
      length: Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h))),
      area: Math.PI * a * b,
    };
  }
  const segs = entityToSegments(entity);
  const length = segs.reduce((acc, [a, b]) => acc + dist2(a, b), 0);
  const poly = entityToClosedPolygon(entity);
  const area = poly ? polygonArea2D(poly) : 0;
  return { length, area };
}

export function segmentIntersection2D(
  a1: Vec2,
  a2: Vec2,
  b1: Vec2,
  b2: Vec2,
): { point: Vec2; t: number; u: number } | null {
  const dx1 = a2.x - a1.x;
  const dy1 = a2.y - a1.y;
  const dx2 = b2.x - b1.x;
  const dy2 = b2.y - b1.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-9) return null;
  const rx = b1.x - a1.x;
  const ry = b1.y - a1.y;
  const t = (rx * dy2 - ry * dx2) / denom;
  const u = (rx * dy1 - ry * dx1) / denom;
  if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
    return {
      point: { x: a1.x + t * dx1, y: a1.y + t * dy1 },
      t: Math.max(0, Math.min(1, t)),
      u: Math.max(0, Math.min(1, u)),
    };
  }
  return null;
}

export function lineIntersectionInfinite(
  a1: Vec2,
  a2: Vec2,
  b1: Vec2,
  b2: Vec2,
): { point: Vec2; t: number; u: number } | null {
  const dx1 = a2.x - a1.x;
  const dy1 = a2.y - a1.y;
  const dx2 = b2.x - b1.x;
  const dy2 = b2.y - b1.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-9) return null;
  const rx = b1.x - a1.x;
  const ry = b1.y - a1.y;
  const t = (rx * dy2 - ry * dx2) / denom;
  const u = (rx * dy1 - ry * dx1) / denom;
  return {
    point: { x: a1.x + t * dx1, y: a1.y + t * dy1 },
    t,
    u,
  };
}

export function pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): {
  dist: number;
  closest: Vec2;
  t: number;
} {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return { dist: dist2(p, a), closest: { ...a }, t: 0 };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const closest = { x: a.x + t * dx, y: a.y + t * dy };
  return { dist: dist2(p, closest), closest, t };
}

/**
 * Finds the best OSNAP / Grid snap candidate near `worldPt` within `toleranceWorld`.
 */
export function findBestSnap(
  worldPt: Vec2,
  entities: CadEntity2D[],
  layers: CadLayer[],
  snap: CadSnapConfig,
  gridSpacing: number,
  toleranceWorld: number,
  activeBasePoint?: Vec2 | null,
): CadSnapMatch | null {
  let working = { ...worldPt };
  if (snap.ortho && activeBasePoint) {
    const dx = Math.abs(working.x - activeBasePoint.x);
    const dy = Math.abs(working.y - activeBasePoint.y);
    if (dx >= dy) working = { x: working.x, y: activeBasePoint.y };
    else working = { x: activeBasePoint.x, y: working.y };
  }

  if (!snap.enabled) {
    return snap.ortho && activeBasePoint
      ? { point: working, kind: 'grid', label: 'Orto' }
      : null;
  }

  const visibleLayerIds = new Set(layers.filter((l) => l.visible).map((l) => l.id));
  const candidates: Array<{ match: CadSnapMatch; d: number; priority: number }> = [];

  const pushCand = (
    point: Vec2,
    kind: CadSnapMatch['kind'],
    label: string,
    priority: number,
  ) => {
    const d = dist2(working, point);
    if (d <= toleranceWorld) {
      candidates.push({ match: { point, kind, label }, d, priority });
    }
  };

  const allSegs: Array<[Vec2, Vec2]> = [];

  for (const ent of entities) {
    if (!visibleLayerIds.has(ent.layerId)) continue;

    if (ent.type === 'circle' || ent.type === 'arc' || ent.type === 'ellipse') {
      if (snap.center) pushCand(ent.center, 'center', 'Centro', 1);
      if (snap.quadrant && ent.type === 'circle') {
        pushCand({ x: ent.center.x + ent.radius, y: ent.center.y }, 'quadrant', 'Cuadrante', 2);
        pushCand({ x: ent.center.x - ent.radius, y: ent.center.y }, 'quadrant', 'Cuadrante', 2);
        pushCand({ x: ent.center.x, y: ent.center.y + ent.radius }, 'quadrant', 'Cuadrante', 2);
        pushCand({ x: ent.center.x, y: ent.center.y - ent.radius }, 'quadrant', 'Cuadrante', 2);
      }
    }

    const segs = entityToSegments(ent);
    for (const [a, b] of segs) {
      allSegs.push([a, b]);
      if (snap.endpoint && ent.type !== 'circle' && ent.type !== 'ellipse') {
        pushCand(a, 'endpoint', 'Punto final', 0);
        pushCand(b, 'endpoint', 'Punto final', 0);
      }
      if (snap.midpoint && ent.type !== 'circle' && ent.type !== 'ellipse') {
        pushCand(lerp2(a, b, 0.5), 'midpoint', 'Punto medio', 1);
      }
      if (snap.perpendicular && activeBasePoint) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const lenSq = dx * dx + dy * dy;
        if (lenSq > 1e-9) {
          const t = ((activeBasePoint.x - a.x) * dx + (activeBasePoint.y - a.y) * dy) / lenSq;
          if (t >= 0 && t <= 1) {
            pushCand(
              { x: a.x + t * dx, y: a.y + t * dy },
              'perpendicular',
              'Perpendicular',
              2,
            );
          }
        }
      }
    }
  }

  // Segment-segment intersections (bounded for interactive speed)
  if (snap.intersection && allSegs.length <= 160) {
    for (let i = 0; i < allSegs.length; i++) {
      for (let j = i + 1; j < allSegs.length; j++) {
        const hit = segmentIntersection2D(
          allSegs[i][0],
          allSegs[i][1],
          allSegs[j][0],
          allSegs[j][1],
        );
        if (hit && hit.t > 0.01 && hit.t < 0.99 && hit.u > 0.01 && hit.u < 0.99) {
          pushCand(hit.point, 'intersection', 'Intersección', 0);
        }
      }
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.d - b.d;
    });
    return candidates[0].match;
  }

  if (snap.grid && gridSpacing > 0) {
    const gx = Math.round(working.x / gridSpacing) * gridSpacing;
    const gy = Math.round(working.y / gridSpacing) * gridSpacing;
    return { point: { x: gx, y: gy }, kind: 'grid', label: 'Cuadrícula' };
  }

  return snap.ortho && activeBasePoint
    ? { point: working, kind: 'grid', label: 'Orto' }
    : null;
}

export function hitTestEntity2D(
  entity: CadEntity2D,
  pt: Vec2,
  tolerance: number,
): boolean {
  if (entity.type === 'text') {
    return dist2(pt, entity.position) <= Math.max(tolerance * 2.2, entity.fontSize);
  }
  if (entity.type === 'dimension') {
    return pointToSegmentDist(pt, entity.a, entity.b).dist <= tolerance * 1.6;
  }
  const segs = entityToSegments(entity);
  for (const [a, b] of segs) {
    if (pointToSegmentDist(pt, a, b).dist <= tolerance) return true;
  }
  return false;
}

export function transformEntity2D(
  entity: CadEntity2D,
  fn: (p: Vec2) => Vec2,
  scaleRadiusFactor = 1,
  rotateDeltaRad = 0,
): CadEntity2D {
  switch (entity.type) {
    case 'line':
      return { ...entity, a: fn(entity.a), b: fn(entity.b) };
    case 'polyline':
      return { ...entity, points: entity.points.map(fn) };
    case 'circle':
      return {
        ...entity,
        center: fn(entity.center),
        radius: entity.radius * scaleRadiusFactor,
      };
    case 'arc':
      return {
        ...entity,
        center: fn(entity.center),
        radius: entity.radius * scaleRadiusFactor,
        startAngle: entity.startAngle + rotateDeltaRad,
        endAngle: entity.endAngle + rotateDeltaRad,
      };
    case 'ellipse':
      return {
        ...entity,
        center: fn(entity.center),
        rx: entity.rx * scaleRadiusFactor,
        ry: entity.ry * scaleRadiusFactor,
        rotation: entity.rotation + rotateDeltaRad,
      };
    case 'rect': {
      // Convert to polyline if non-axis-aligned or simply transform corners
      const corners = getRectCorners(entity).map(fn);
      if (Math.abs(rotateDeltaRad) < 1e-8) {
        const minX = Math.min(...corners.map((c) => c.x));
        const maxX = Math.max(...corners.map((c) => c.x));
        const minY = Math.min(...corners.map((c) => c.y));
        const maxY = Math.max(...corners.map((c) => c.y));
        return {
          ...entity,
          x: minX,
          y: minY,
          width: maxX - minX,
          height: maxY - minY,
        };
      }
      return {
        id: entity.id,
        type: 'polyline',
        layerId: entity.layerId,
        color: entity.color,
        lineWidth: entity.lineWidth,
        points: corners,
        closed: true,
        selected: entity.selected,
      };
    }
    case 'polygon':
      return {
        ...entity,
        center: fn(entity.center),
        radius: entity.radius * scaleRadiusFactor,
        rotation: entity.rotation + rotateDeltaRad,
      };
    case 'bezier':
      return { ...entity, points: entity.points.map(fn) };
    case 'dimension':
      return { ...entity, a: fn(entity.a), b: fn(entity.b) };
    case 'text':
      return {
        ...entity,
        position: fn(entity.position),
        rotation: (entity.rotation ?? 0) + rotateDeltaRad,
      };
    case 'hatch':
      return { ...entity, boundary: entity.boundary.map(fn) };
  }
}

export function moveEntity2D(entity: CadEntity2D, delta: Vec2): CadEntity2D {
  return transformEntity2D(entity, (p) => ({ x: p.x + delta.x, y: p.y + delta.y }));
}

export function rotateEntity2D(
  entity: CadEntity2D,
  origin: Vec2,
  angleRad: number,
): CadEntity2D {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return transformEntity2D(
    entity,
    (p) => {
      const dx = p.x - origin.x;
      const dy = p.y - origin.y;
      return {
        x: origin.x + dx * c - dy * s,
        y: origin.y + dx * s + dy * c,
      };
    },
    1,
    angleRad,
  );
}

export function scaleEntity2D(
  entity: CadEntity2D,
  origin: Vec2,
  factor: number,
): CadEntity2D {
  return transformEntity2D(
    entity,
    (p) => ({
      x: origin.x + (p.x - origin.x) * factor,
      y: origin.y + (p.y - origin.y) * factor,
    }),
    Math.abs(factor),
    0,
  );
}

export function mirrorEntity2D(
  entity: CadEntity2D,
  axisA: Vec2,
  axisB: Vec2,
): CadEntity2D {
  const dx = axisB.x - axisA.x;
  const dy = axisB.y - axisA.y;
  const lenSq = dx * dx + dy * dy || 1;
  const reflect = (p: Vec2): Vec2 => {
    const t = ((p.x - axisA.x) * dx + (p.y - axisA.y) * dy) / lenSq;
    const projX = axisA.x + t * dx;
    const projY = axisA.y + t * dy;
    return { x: 2 * projX - p.x, y: 2 * projY - p.y };
  };
  return transformEntity2D(entity, reflect, 1, 0);
}

/**
 * Trims a line entity at `clickPt` against intersections with `others`.
 * Returns replacement entities (0, 1, or 2 lines), or null if no intersection splits it.
 */
export function trimLineWithBoundaries(
  target: CadLineEntity,
  clickPt: Vec2,
  others: CadEntity2D[],
): CadEntity2D[] | null {
  const ts: number[] = [];
  for (const other of others) {
    if (other.id === target.id) continue;
    for (const [b1, b2] of entityToSegments(other)) {
      const hit = segmentIntersection2D(target.a, target.b, b1, b2);
      if (hit && hit.t > 1e-4 && hit.t < 1 - 1e-4) {
        ts.push(hit.t);
      }
    }
  }
  if (ts.length === 0) return null;
  ts.sort((a, b) => a - b);
  const uniqueTs = [0];
  for (const t of ts) {
    if (t - uniqueTs[uniqueTs.length - 1] > 1e-4) uniqueTs.push(t);
  }
  if (1 - uniqueTs[uniqueTs.length - 1] > 1e-4) uniqueTs.push(1);

  const clickInfo = pointToSegmentDist(clickPt, target.a, target.b);
  const clickT = clickInfo.t;

  const out: CadEntity2D[] = [];
  for (let i = 0; i < uniqueTs.length - 1; i++) {
    const t0 = uniqueTs[i];
    const t1 = uniqueTs[i + 1];
    if (clickT >= t0 - 1e-4 && clickT <= t1 + 1e-4) {
      // Remove this clicked sub-segment!
      continue;
    }
    out.push({
      ...target,
      id: out.length === 0 ? target.id : uid('line'),
      a: lerp2(target.a, target.b, t0),
      b: lerp2(target.a, target.b, t1),
    });
  }
  return out;
}

/**
 * Extends the closest endpoint of `target` line to the nearest boundary entity.
 */
export function extendLineToBoundaries(
  target: CadLineEntity,
  clickPt: Vec2,
  others: CadEntity2D[],
): CadLineEntity | null {
  const dA = dist2(clickPt, target.a);
  const dB = dist2(clickPt, target.b);
  const extendB = dB <= dA;
  const origin = extendB ? target.a : target.b;
  const tip = extendB ? target.b : target.a;

  let bestT = Infinity;
  let bestPt: Vec2 | null = null;

  for (const other of others) {
    if (other.id === target.id) continue;
    for (const [b1, b2] of entityToSegments(other)) {
      const hit = lineIntersectionInfinite(origin, tip, b1, b2);
      if (hit && hit.t > 1 + 1e-4 && hit.u >= -1e-4 && hit.u <= 1 + 1e-4) {
        if (hit.t < bestT) {
          bestT = hit.t;
          bestPt = hit.point;
        }
      }
    }
  }

  if (!bestPt) return null;
  return extendB
    ? { ...target, b: bestPt }
    : { ...target, a: bestPt };
}

export function getEntitiesBounds2D(entities: CadEntity2D[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;

  const expand = (p: Vec2) => {
    found = true;
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };

  for (const ent of entities) {
    for (const [a, b] of entityToSegments(ent)) {
      expand(a);
      expand(b);
    }
    if (ent.type === 'text') expand(ent.position);
    if (ent.type === 'dimension') {
      expand(ent.a);
      expand(ent.b);
    }
  }

  return found ? { minX, minY, maxX, maxY } : null;
}
