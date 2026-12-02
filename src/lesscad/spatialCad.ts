import {
  AcDbArc,
  AcDbCircle,
  AcDbDatabase,
  AcDbEllipse,
  AcDbEntity,
  AcDbLine,
  AcDbMText,
  AcDbPolyline,
  AcDbText,
} from '@mlightcad/data-model';
import type { WorldBox2D } from './types';

export type SnapKind = 'endpoint' | 'midpoint' | 'center' | 'intersection';

export interface SnapPoint {
  x: number;
  y: number;
  kind: SnapKind;
}

export interface IndexedSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  entityId: string;
}

export interface IndexedCircle {
  cx: number;
  cy: number;
  r: number;
  startAngle?: number;
  endAngle?: number;
  isArc: boolean;
  entityId: string;
}

export interface InspectedEntityInfo {
  id: string;
  type: string;
  layer: string;
  colorName: string;
  bounds: WorldBox2D;
  length?: number;
  area?: number;
  radius?: number;
  diameter?: number;
  angleDeg?: number;
  startPoint?: { x: number; y: number };
  endPoint?: { x: number; y: number };
  center?: { x: number; y: number };
  textContent?: string;
}

interface GridCell {
  snaps: SnapPoint[];
  segments: IndexedSegment[];
  circles: IndexedCircle[];
  entities: InspectedEntityInfo[];
}

const CELL_SIZE = 120;

function cellKey(cx: number, cy: number): string {
  return `${cx}:${cy}`;
}

export function distance2D(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

export function segmentPointDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function lineSegmentIntersection(
  a: IndexedSegment,
  b: IndexedSegment
): { x: number; y: number } | null {
  const x1 = a.x1, y1 = a.y1, x2 = a.x2, y2 = a.y2;
  const x3 = b.x1, y3 = b.y1, x4 = b.x2, y4 = b.y2;
  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      x: x1 + t * (x2 - x1),
      y: y1 + t * (y2 - y1),
    };
  }
  return null;
}

export function polylineSegmentLength(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bulge: number
): number {
  const chord = Math.hypot(x2 - x1, y2 - y1);
  if (Math.abs(bulge) < 1e-7 || chord < 1e-9) return chord;
  const theta = 4 * Math.atan(Math.abs(bulge));
  const r = chord / (2 * Math.sin(theta / 2));
  return r * theta;
}

/**
 * Spatial grid index over Model Space entities for O(1) Object Snap,
 * entity inspection, and geometric queries across 38,000+ entities.
 */
export class CadSpatialIndex {
  private cells = new Map<string, GridCell>();
  private entityMap = new Map<string, InspectedEntityInfo>();

  private getOrCreateCell(cx: number, cy: number): GridCell {
    const key = cellKey(cx, cy);
    let cell = this.cells.get(key);
    if (!cell) {
      cell = { snaps: [], segments: [], circles: [], entities: [] };
      this.cells.set(key, cell);
    }
    return cell;
  }

  private addSnap(x: number, y: number, kind: SnapKind): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const cx = Math.floor(x / CELL_SIZE);
    const cy = Math.floor(y / CELL_SIZE);
    this.getOrCreateCell(cx, cy).snaps.push({ x, y, kind });
  }

  private addSegment(seg: IndexedSegment): void {
    const minCx = Math.floor(Math.min(seg.x1, seg.x2) / CELL_SIZE);
    const maxCx = Math.floor(Math.max(seg.x1, seg.x2) / CELL_SIZE);
    const minCy = Math.floor(Math.min(seg.y1, seg.y2) / CELL_SIZE);
    const maxCy = Math.floor(Math.max(seg.y1, seg.y2) / CELL_SIZE);
    // Guard against huge outlier lines flooding thousands of cells
    if ((maxCx - minCx) * (maxCy - minCy) > 400) {
      this.getOrCreateCell(minCx, minCy).segments.push(seg);
      return;
    }
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        this.getOrCreateCell(cx, cy).segments.push(seg);
      }
    }
  }

  private addCircle(circle: IndexedCircle): void {
    const cx = Math.floor(circle.cx / CELL_SIZE);
    const cy = Math.floor(circle.cy / CELL_SIZE);
    this.getOrCreateCell(cx, cy).circles.push(circle);
  }

  private registerEntity(info: InspectedEntityInfo): void {
    this.entityMap.set(info.id, info);
    const minCx = Math.floor(info.bounds.minX / CELL_SIZE);
    const maxCx = Math.floor(info.bounds.maxX / CELL_SIZE);
    const minCy = Math.floor(info.bounds.minY / CELL_SIZE);
    const maxCy = Math.floor(info.bounds.maxY / CELL_SIZE);
    if ((maxCx - minCx) * (maxCy - minCy) > 400) {
      this.getOrCreateCell(minCx, minCy).entities.push(info);
      return;
    }
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        this.getOrCreateCell(cx, cy).entities.push(info);
      }
    }
  }

  buildFromDatabase(db: AcDbDatabase): void {
    this.cells.clear();
    this.entityMap.clear();
    const modelSpace = db.tables.blockTable.modelSpace;
    if (!modelSpace) return;

    const iterator = modelSpace.newIterator();
    let fallbackIdx = 0;

    for (const entity of iterator as Iterable<AcDbEntity>) {
      fallbackIdx++;
      const id = entity.objectId || `ent-${fallbackIdx}`;
      const layer = entity.layer || '0';
      const colorName = entity.color?.toString() || 'ByLayer';

      if (entity instanceof AcDbLine) {
        const s = entity.startPoint;
        const e = entity.endPoint;
        const len = distance2D(s.x, s.y, e.x, e.y);
        const angleDeg = (Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI;
        this.addSnap(s.x, s.y, 'endpoint');
        this.addSnap(e.x, e.y, 'endpoint');
        this.addSnap((s.x + e.x) / 2, (s.y + e.y) / 2, 'midpoint');
        this.addSegment({ x1: s.x, y1: s.y, x2: e.x, y2: e.y, entityId: id });
        this.registerEntity({
          id,
          type: 'Línea (LINE)',
          layer,
          colorName,
          bounds: {
            minX: Math.min(s.x, e.x),
            minY: Math.min(s.y, e.y),
            maxX: Math.max(s.x, e.x),
            maxY: Math.max(s.y, e.y),
          },
          length: len,
          angleDeg,
          startPoint: { x: s.x, y: s.y },
          endPoint: { x: e.x, y: e.y },
        });
      } else if (entity instanceof AcDbCircle) {
        const c = entity.center;
        const r = entity.radius;
        this.addSnap(c.x, c.y, 'center');
        this.addCircle({ cx: c.x, cy: c.y, r, isArc: false, entityId: id });
        this.registerEntity({
          id,
          type: 'Círculo (CIRCLE)',
          layer,
          colorName,
          bounds: {
            minX: c.x - r,
            minY: c.y - r,
            maxX: c.x + r,
            maxY: c.y + r,
          },
          radius: r,
          diameter: r * 2,
          length: 2 * Math.PI * r,
          area: Math.PI * r * r,
          center: { x: c.x, y: c.y },
        });
      } else if (entity instanceof AcDbArc) {
        const c = entity.center;
        const r = entity.radius;
        let sweep = entity.endAngle - entity.startAngle;
        if (sweep <= 0) sweep += Math.PI * 2;
        const sx = c.x + r * Math.cos(entity.startAngle);
        const sy = c.y + r * Math.sin(entity.startAngle);
        const ex = c.x + r * Math.cos(entity.endAngle);
        const ey = c.y + r * Math.sin(entity.endAngle);
        const midAngle = entity.startAngle + sweep / 2;
        const mx = c.x + r * Math.cos(midAngle);
        const my = c.y + r * Math.sin(midAngle);

        this.addSnap(c.x, c.y, 'center');
        this.addSnap(sx, sy, 'endpoint');
        this.addSnap(ex, ey, 'endpoint');
        this.addSnap(mx, my, 'midpoint');
        this.addCircle({
          cx: c.x,
          cy: c.y,
          r,
          startAngle: entity.startAngle,
          endAngle: entity.endAngle,
          isArc: true,
          entityId: id,
        });
        this.registerEntity({
          id,
          type: 'Arco (ARC)',
          layer,
          colorName,
          bounds: {
            minX: c.x - r,
            minY: c.y - r,
            maxX: c.x + r,
            maxY: c.y + r,
          },
          radius: r,
          diameter: r * 2,
          length: r * sweep,
          angleDeg: (sweep * 180) / Math.PI,
          center: { x: c.x, y: c.y },
          startPoint: { x: sx, y: sy },
          endPoint: { x: ex, y: ey },
        });
      } else if (entity instanceof AcDbPolyline) {
        const n = entity.numberOfVertices;
        if (n >= 2) {
          let totalLen = 0;
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          const pts: Array<{ x: number; y: number; bulge: number }> = [];
          for (let i = 0; i < n; i++) {
            const pt = entity.getPoint2dAt(i);
            const bulge = entity.getBulgeAt(i) || 0;
            pts.push({ x: pt.x, y: pt.y, bulge });
            minX = Math.min(minX, pt.x);
            minY = Math.min(minY, pt.y);
            maxX = Math.max(maxX, pt.x);
            maxY = Math.max(maxY, pt.y);
            this.addSnap(pt.x, pt.y, 'endpoint');
          }
          const segCount = entity.closed ? n : n - 1;
          for (let i = 0; i < segCount; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % n];
            totalLen += polylineSegmentLength(a.x, a.y, b.x, b.y, a.bulge);
            this.addSnap((a.x + b.x) / 2, (a.y + b.y) / 2, 'midpoint');
            this.addSegment({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, entityId: id });
          }

          let area: number | undefined;
          if (entity.closed && n >= 3) {
            let sum = 0;
            for (let i = 0; i < n; i++) {
              const p1 = pts[i];
              const p2 = pts[(i + 1) % n];
              sum += p1.x * p2.y - p2.x * p1.y;
            }
            area = Math.abs(sum) / 2;
          }

          this.registerEntity({
            id,
            type: entity.closed ? 'Polilínea cerrada (LWPOLYLINE)' : 'Polilínea (LWPOLYLINE)',
            layer,
            colorName,
            bounds: { minX, minY, maxX, maxY },
            length: totalLen,
            area,
          });
        }
      } else if (entity instanceof AcDbEllipse) {
        const c = entity.center;
        this.addSnap(c.x, c.y, 'center');
        const ext = entity.geometricExtents;
        this.registerEntity({
          id,
          type: 'Elipse (ELLIPSE)',
          layer,
          colorName,
          bounds: {
            minX: ext.min.x,
            minY: ext.min.y,
            maxX: ext.max.x,
            maxY: ext.max.y,
          },
          center: { x: c.x, y: c.y },
        });
      } else if (entity instanceof AcDbText || entity instanceof AcDbMText) {
        const ext = entity.geometricExtents;
        const content =
          entity instanceof AcDbText ? entity.textString : entity.contents;
        this.registerEntity({
          id,
          type: entity instanceof AcDbText ? 'Texto (TEXT)' : 'Texto múltiple (MTEXT)',
          layer,
          colorName,
          bounds: {
            minX: ext.min.x,
            minY: ext.min.y,
            maxX: ext.max.x,
            maxY: ext.max.y,
          },
          textContent: content,
        });
      }
    }
  }

  findNearestSnap(
    worldX: number,
    worldY: number,
    toleranceWorld: number
  ): SnapPoint | null {
    const cx = Math.floor(worldX / CELL_SIZE);
    const cy = Math.floor(worldY / CELL_SIZE);
    const span = Math.max(1, Math.ceil(toleranceWorld / CELL_SIZE));

    let best: SnapPoint | null = null;
    let bestDist = toleranceWorld;
    const nearbySegments: IndexedSegment[] = [];

    for (let ix = cx - span; ix <= cx + span; ix++) {
      for (let iy = cy - span; iy <= cy + span; iy++) {
        const cell = this.cells.get(cellKey(ix, iy));
        if (!cell) continue;

        for (const s of cell.snaps) {
          const d = distance2D(worldX, worldY, s.x, s.y);
          // Slight priority boost for endpoints & centers over midpoints
          const weight = s.kind === 'midpoint' ? 1.08 : 1.0;
          if (d * weight < bestDist) {
            bestDist = d * weight;
            best = s;
          }
        }

        if (nearbySegments.length < 36) {
          for (const seg of cell.segments) {
            nearbySegments.push(seg);
            if (nearbySegments.length >= 36) break;
          }
        }
      }
    }

    // Check segment intersections near cursor if no direct endpoint/center is closer
    if (nearbySegments.length >= 2) {
      for (let i = 0; i < nearbySegments.length; i++) {
        for (let j = i + 1; j < nearbySegments.length; j++) {
          if (nearbySegments[i].entityId === nearbySegments[j].entityId) continue;
          const inter = lineSegmentIntersection(nearbySegments[i], nearbySegments[j]);
          if (!inter) continue;
          const d = distance2D(worldX, worldY, inter.x, inter.y);
          if (d < bestDist) {
            bestDist = d;
            best = { x: inter.x, y: inter.y, kind: 'intersection' };
          }
        }
      }
    }

    return best;
  }

  findNearestCircleOrArc(
    worldX: number,
    worldY: number,
    toleranceWorld: number
  ): IndexedCircle | null {
    const cx = Math.floor(worldX / CELL_SIZE);
    const cy = Math.floor(worldY / CELL_SIZE);
    const span = Math.max(1, Math.ceil(toleranceWorld / CELL_SIZE) + 1);

    let best: IndexedCircle | null = null;
    let bestDist = toleranceWorld;

    for (let ix = cx - span; ix <= cx + span; ix++) {
      for (let iy = cy - span; iy <= cy + span; iy++) {
        const cell = this.cells.get(cellKey(ix, iy));
        if (!cell) continue;
        for (const c of cell.circles) {
          const distFromEdge = Math.abs(distance2D(worldX, worldY, c.cx, c.cy) - c.r);
          if (distFromEdge < bestDist) {
            bestDist = distFromEdge;
            best = c;
          }
        }
      }
    }
    return best;
  }

  findNearestEntity(
    worldX: number,
    worldY: number,
    toleranceWorld: number
  ): InspectedEntityInfo | null {
    const cx = Math.floor(worldX / CELL_SIZE);
    const cy = Math.floor(worldY / CELL_SIZE);
    const span = Math.max(1, Math.ceil(toleranceWorld / CELL_SIZE));

    let best: InspectedEntityInfo | null = null;
    let bestDist = toleranceWorld;
    const seen = new Set<string>();

    for (let ix = cx - span; ix <= cx + span; ix++) {
      for (let iy = cy - span; iy <= cy + span; iy++) {
        const cell = this.cells.get(cellKey(ix, iy));
        if (!cell) continue;

        for (const seg of cell.segments) {
          const d = segmentPointDistance(worldX, worldY, seg.x1, seg.y1, seg.x2, seg.y2);
          if (d < bestDist) {
            bestDist = d;
            best = this.entityMap.get(seg.entityId) ?? null;
          }
        }

        for (const c of cell.circles) {
          const d = Math.abs(distance2D(worldX, worldY, c.cx, c.cy) - c.r);
          if (d < bestDist) {
            bestDist = d;
            best = this.entityMap.get(c.entityId) ?? null;
          }
        }

        for (const ent of cell.entities) {
          if (seen.has(ent.id)) continue;
          seen.add(ent.id);
          if (
            worldX >= ent.bounds.minX - toleranceWorld &&
            worldX <= ent.bounds.maxX + toleranceWorld &&
            worldY >= ent.bounds.minY - toleranceWorld &&
            worldY <= ent.bounds.maxY + toleranceWorld
          ) {
            if (!best) best = ent;
          }
        }
      }
    }

    return best;
  }
}
