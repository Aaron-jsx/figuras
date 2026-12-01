import { polygonSignedArea2D } from './geometry2d';
import type { Vec2 } from './types';

export type BooleanOp2D = 'union' | 'intersect' | 'subtract';

function ensureCCW(poly: Vec2[]): Vec2[] {
  if (poly.length < 3) return poly;
  return polygonSignedArea2D(poly) >= 0 ? [...poly] : [...poly].reverse();
}

export function pointInPolygon2D(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-18) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function segIntersectParam(
  a: Vec2,
  b: Vec2,
  c: Vec2,
  d: Vec2,
): { t: number } | null {
  const dx1 = b.x - a.x;
  const dy1 = b.y - a.y;
  const dx2 = d.x - c.x;
  const dy2 = d.y - c.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-10) {
    // Collinear overlap: project endpoints of c,d onto segment a->b
    const lenSq = dx1 * dx1 + dy1 * dy1;
    if (lenSq < 1e-12) return null;
    const cross = Math.abs((c.x - a.x) * dy1 - (c.y - a.y) * dx1) / Math.sqrt(lenSq);
    if (cross > 1e-4) return null;
    const tc = ((c.x - a.x) * dx1 + (c.y - a.y) * dy1) / lenSq;
    if (tc > 1e-5 && tc < 1 - 1e-5) return { t: tc };
    const td = ((d.x - a.x) * dx1 + (d.y - a.y) * dy1) / lenSq;
    if (td > 1e-5 && td < 1 - 1e-5) return { t: td };
    return null;
  }
  const rx = c.x - a.x;
  const ry = c.y - a.y;
  const t = (rx * dy2 - ry * dx2) / denom;
  const u = (rx * dy1 - ry * dx1) / denom;
  if (t > 1e-5 && t < 1 - 1e-5 && u >= -1e-5 && u <= 1 + 1e-5) {
    return { t };
  }
  return null;
}

interface SubSeg {
  a: Vec2;
  b: Vec2;
}

function splitPolygonAgainstOther(poly: Vec2[], other: Vec2[]): SubSeg[] {
  const segs: SubSeg[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ts: number[] = [0, 1];
    for (let j = 0; j < other.length; j++) {
      const c = other[j];
      const d = other[(j + 1) % other.length];
      const dx1 = b.x - a.x;
      const dy1 = b.y - a.y;
      const lenSq = dx1 * dx1 + dy1 * dy1;
      if (lenSq > 1e-12) {
        const crossC = Math.abs((c.x - a.x) * dy1 - (c.y - a.y) * dx1) / Math.sqrt(lenSq);
        if (crossC < 1e-4) {
          const tc = ((c.x - a.x) * dx1 + (c.y - a.y) * dy1) / lenSq;
          if (tc > 1e-5 && tc < 1 - 1e-5) ts.push(tc);
        }
        const crossD = Math.abs((d.x - a.x) * dy1 - (d.y - a.y) * dx1) / Math.sqrt(lenSq);
        if (crossD < 1e-4) {
          const td = ((d.x - a.x) * dx1 + (d.y - a.y) * dy1) / lenSq;
          if (td > 1e-5 && td < 1 - 1e-5) ts.push(td);
        }
      }
      const hit = segIntersectParam(a, b, c, d);
      if (hit) ts.push(hit.t);
    }
    ts.sort((x, y) => x - y);
    for (let k = 0; k < ts.length - 1; k++) {
      if (ts[k + 1] - ts[k] < 1e-5) continue;
      const p0 = { x: a.x + (b.x - a.x) * ts[k], y: a.y + (b.y - a.y) * ts[k] };
      const p1 = { x: a.x + (b.x - a.x) * ts[k + 1], y: a.y + (b.y - a.y) * ts[k + 1] };
      segs.push({ a: p0, b: p1 });
    }
  }
  return segs;
}

function classifySegmentOnPolygon(
  seg: SubSeg,
  other: Vec2[],
): 'inside' | 'outside' | 'same_dir' | 'opp_dir' {
  const mx = (seg.a.x + seg.b.x) * 0.5;
  const my = (seg.a.y + seg.b.y) * 0.5;
  const sdx = seg.b.x - seg.a.x;
  const sdy = seg.b.y - seg.a.y;

  for (let i = 0; i < other.length; i++) {
    const c = other[i];
    const d = other[(i + 1) % other.length];
    const odx = d.x - c.x;
    const ody = d.y - c.y;
    const len = Math.hypot(odx, ody);
    if (len < 1e-9) continue;
    const distPerp = Math.abs((mx - c.x) * ody - (my - c.y) * odx) / len;
    if (distPerp < 1e-4) {
      const t = ((mx - c.x) * odx + (my - c.y) * ody) / (len * len);
      if (t >= -1e-4 && t <= 1 + 1e-4) {
        const dot = sdx * odx + sdy * ody;
        return dot >= 0 ? 'same_dir' : 'opp_dir';
      }
    }
  }
  return pointInPolygon2D({ x: mx, y: my }, other) ? 'inside' : 'outside';
}

function keyPt(p: Vec2): string {
  return `${Math.round(p.x * 1e4)}_${Math.round(p.y * 1e4)}`;
}

function stitchSegmentsToLoops(segments: SubSeg[]): Vec2[][] {
  const remaining = [...segments];
  const loops: Vec2[][] = [];

  while (remaining.length > 0) {
    const first = remaining.shift()!;
    const loop: Vec2[] = [first.a, first.b];
    let closed = false;

    for (let guard = 0; guard < 2000; guard++) {
      const tail = loop[loop.length - 1];
      const head = loop[0];
      if (Math.hypot(tail.x - head.x, tail.y - head.y) < 1e-3 && loop.length >= 3) {
        loop.pop();
        closed = true;
        break;
      }

      let bestIdx = -1;
      let bestDist = 1e-2;
      for (let i = 0; i < remaining.length; i++) {
        const d = Math.hypot(remaining[i].a.x - tail.x, remaining[i].a.y - tail.y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      const next = remaining.splice(bestIdx, 1)[0];
      loop.push(next.b);
    }

    if (closed && loop.length >= 3) {
      loops.push(loop);
    } else if (loop.length >= 3) {
      const dedup: Vec2[] = [];
      const seen = new Set<string>();
      for (const p of loop) {
        const k = keyPt(p);
        if (!seen.has(k)) {
          seen.add(k);
          dedup.push(p);
        }
      }
      if (dedup.length >= 3) loops.push(dedup);
    }
  }

  return loops;
}

/**
 * Computes true 2D Polygon Boolean operations (Union, Intersect, Subtract)
 * between two simple polygons (works for convex & concave shapes, circles,
 * rectangles, and regular polygons, including shared/collinear edges).
 */
export function booleanPolygons2D(
  rawA: Vec2[],
  rawB: Vec2[],
  op: BooleanOp2D,
): Vec2[][] {
  if (rawA.length < 3 || rawB.length < 3) return [];
  const polyA = ensureCCW(rawA);
  const polyB = ensureCCW(rawB);

  const segsA = splitPolygonAgainstOther(polyA, polyB);
  const segsB = splitPolygonAgainstOther(polyB, polyA);

  const kept: SubSeg[] = [];

  for (const s of segsA) {
    const cls = classifySegmentOnPolygon(s, polyB);
    if (op === 'union' && (cls === 'outside' || cls === 'same_dir')) kept.push(s);
    else if (op === 'intersect' && (cls === 'inside' || cls === 'same_dir')) kept.push(s);
    else if (op === 'subtract' && (cls === 'outside' || cls === 'opp_dir')) kept.push(s);
  }

  for (const s of segsB) {
    const cls = classifySegmentOnPolygon(s, polyA);
    if (op === 'union' && cls === 'outside') kept.push(s);
    else if (op === 'intersect' && cls === 'inside') kept.push(s);
    else if (op === 'subtract' && cls === 'inside') {
      kept.push({ a: s.b, b: s.a });
    }
  }

  const loops = stitchSegmentsToLoops(kept);
  if (loops.length > 0) return loops;

  // Disjoint or containment edge cases
  const aInB = pointInPolygon2D(polyA[0], polyB);
  const bInA = pointInPolygon2D(polyB[0], polyA);
  if (op === 'union') {
    if (aInB) return [polyB];
    if (bInA) return [polyA];
    return [polyA, polyB];
  }
  if (op === 'intersect') {
    if (aInB) return [polyA];
    if (bInA) return [polyB];
    return [];
  }
  if (op === 'subtract') {
    if (aInB) return [];
    return [polyA];
  }
  return [];
}
