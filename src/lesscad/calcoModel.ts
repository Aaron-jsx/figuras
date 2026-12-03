import {
  AcDb2dPolyline,
  AcDb3dPolyline,
  AcDbArc,
  AcDbBlockReference,
  AcDbCircle,
  AcDbDatabase,
  AcDbDimension,
  AcDbEllipse,
  AcDbEntity,
  AcDbLine,
  AcDbMText,
  AcDbPolyline,
  AcDbRay,
  AcDbSpline,
  AcDbText,
  AcDbXline,
} from '@mlightcad/data-model';
import { getUnitMeta } from './measurements';
import type { WorldBox2D } from './types';

export type CalcoCategory =
  | 'principal'
  | 'auxiliar'
  | 'visibilidad'
  | 'cotas'
  | 'textos'
  | 'marco';

export type CalcoStagePreset = 'all' | 'step1' | 'step2' | 'step3';

export type CalcoDrawable = (
  | {
      kind: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  | {
      kind: 'polyline';
      points: Array<{ x: number; y: number }>;
      closed: boolean;
    }
  | {
      kind: 'circle';
      cx: number;
      cy: number;
      r: number;
    }
  | {
      kind: 'arc';
      cx: number;
      cy: number;
      r: number;
      startAngle: number;
      endAngle: number;
    }
  | {
      kind: 'ellipse';
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      rotation: number;
      startAngle: number;
      endAngle: number;
    }
  | {
      kind: 'text';
      x: number;
      y: number;
      height: number;
      rotation: number;
      text: string;
    }
) & {
  category: CalcoCategory;
  layer: string;
  color?: string;
};

export interface CalcoLayerInfo {
  name: string;
  count: number;
}

export interface CalcoSceneData {
  id: string;
  title: string;
  bounds: WorldBox2D;
  geometryBounds: WorldBox2D;
  drawables: CalcoDrawable[];
  rasterImageUrl?: string;
  insunits: number;
  categoryCounts: Record<CalcoCategory, number>;
  layers: CalcoLayerInfo[];
  extractTimeMs: number;
}

export interface ScreenCalibration {
  pxPerCm: number;
  screenWidth: number;
  screenHeight: number;
  dpr: number;
  calibratedAt: number;
}

export interface CalcoTileRegion {
  id: string;
  label: string;
  row: number;
  col: number;
  bounds: WorldBox2D;
}

const CALIBRATION_KEY = 'lesscad:calco-calibration';

export function loadCalibration(): ScreenCalibration | null {
  try {
    const raw = localStorage.getItem(CALIBRATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ScreenCalibration;
    if (typeof parsed.pxPerCm === 'number' && parsed.pxPerCm > 10 && parsed.pxPerCm < 200) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCalibration(pxPerCm: number): ScreenCalibration {
  const cal: ScreenCalibration = {
    pxPerCm,
    screenWidth: typeof window !== 'undefined' ? window.screen.width : 1440,
    screenHeight: typeof window !== 'undefined' ? window.screen.height : 900,
    dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    calibratedAt: Date.now(),
  };
  try {
    localStorage.setItem(CALIBRATION_KEY, JSON.stringify(cal));
  } catch {
    // Ignore storage error
  }
  return cal;
}

export function isCalibrationStale(cal: ScreenCalibration | null): boolean {
  if (!cal || typeof window === 'undefined') return false;
  const dprChanged = Math.abs((window.devicePixelRatio || 1) - cal.dpr) > 0.08;
  const screenChanged =
    window.screen.width !== cal.screenWidth || window.screen.height !== cal.screenHeight;
  return dprChanged || screenChanged;
}

/**
 * Converts a physical architectural scale (e.g. 1:10 -> denominator = 10)
 * into canvas pixels per 1 DWG drawing unit using calibrated pxPerCm.
 */
export function computePixelsPerDrawingUnit(
  pxPerCm: number,
  insunits: number,
  scaleDenominator: number
): number {
  const { toMm } = getUnitMeta(insunits);
  const cmPerDrawingUnit = toMm / 10;
  return (cmPerDrawingUnit / Math.max(0.01, scaleDenominator)) * pxPerCm;
}

function classifyEntity(entity: AcDbEntity): CalcoCategory {
  if (entity instanceof AcDbText || entity instanceof AcDbMText) {
    return 'textos';
  }
  const typeUpper = (entity.type || '').toUpperCase();
  if (typeUpper.includes('DIMENSION') || entity instanceof AcDbDimension) {
    return 'cotas';
  }
  const layer = (entity.layer || '').toLowerCase();
  if (layer.includes('marco') || layer.includes('rotulo') || layer.includes('rótulo') || layer.includes('formato') || layer.includes('cajetin') || layer.includes('cajetín')) {
    return 'marco';
  }
  if (layer.includes('visib')) {
    return 'visibilidad';
  }
  if (
    layer.includes('referen') ||
    layer.includes('proyect') ||
    layer.includes('operativ') ||
    layer.includes('0perativ') ||
    layer.includes('layer1') ||
    layer.includes('aux') ||
    layer.includes('ejes') ||
    layer.includes('ocult')
  ) {
    return 'auxiliar';
  }
  return 'principal';
}

function cleanText(raw: string): string {
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\{\\[^;]*;/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%c/gi, 'Ø')
    .replace(/%%d/gi, '°')
    .replace(/%%p/gi, '±')
    .replace(/\s+/g, ' ')
    .trim();
}

function boxesOverlap(a: WorldBox2D, b: WorldBox2D, pad = 0): boolean {
  return (
    a.minX <= b.maxX + pad &&
    a.maxX >= b.minX - pad &&
    a.minY <= b.maxY + pad &&
    a.maxY >= b.minY - pad
  );
}

function pointInsideBox(x: number, y: number, box: WorldBox2D, pad = 0): boolean {
  return (
    x >= box.minX - pad &&
    x <= box.maxX + pad &&
    y >= box.minY - pad &&
    y <= box.maxY + pad
  );
}

/**
 * Liang-Barsky 2D line segment clipping against an axis-aligned box.
 * Returns null if the segment lies completely outside the box.
 */
export function clipLineToBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: WorldBox2D,
  pad = 0.05
): { x1: number; y1: number; x2: number; y2: number } | null {
  const minX = box.minX - pad;
  const maxX = box.maxX + pad;
  const minY = box.minY - pad;
  const maxY = box.maxY + pad;

  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (
    clip(-dx, x1 - minX) &&
    clip(dx, maxX - x1) &&
    clip(-dy, y1 - minY) &&
    clip(dy, maxY - y1)
  ) {
    return {
      x1: x1 + t0 * dx,
      y1: y1 + t0 * dy,
      x2: x1 + t1 * dx,
      y2: y1 + t1 * dy,
    };
  }
  return null;
}

/**
 * Tessellates an AcDbPolyline including bulge (arc) segments into smooth 2D points.
 */
export function tessellateBulgeSegment(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  bulge: number
): Array<{ x: number; y: number }> {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-5) {
    return [p2];
  }
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-8) return [p2];

  const theta = 4 * Math.atan(bulge);
  const sinHalf = Math.sin(theta / 2);
  if (Math.abs(sinHalf) < 1e-8) return [p2];

  const radius = Math.abs(chord / (2 * sinHalf));
  const sagitta = Math.abs(bulge) * (chord / 2);
  const distToCenter = radius - sagitta;
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  // Normal to chord
  const nx = -dy / chord;
  const ny = dx / chord;
  const sign = bulge > 0 ? 1 : -1;
  // When |bulge| > 1, center is on the opposite side
  const side = Math.abs(bulge) > 1 ? -sign : sign;
  const cx = mx + nx * distToCenter * side;
  const cy = my + ny * distToCenter * side;

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const steps = Math.max(4, Math.min(36, Math.ceil(Math.abs(theta) / (Math.PI / 18))));
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 1; i <= steps; i++) {
    const a = startAngle + (theta * i) / steps;
    pts.push({
      x: cx + radius * Math.cos(a),
      y: cy + radius * Math.sin(a),
    });
  }
  return pts;
}

function isFrameOrBorderPolyline(
  pts: Array<{ x: number; y: number }>,
  closed: boolean,
  targetBounds: WorldBox2D
): boolean {
  const bw = targetBounds.maxX - targetBounds.minX;
  const bh = targetBounds.maxY - targetBounds.minY;
  if (bw <= 0 || bh <= 0) return false;

  let pMinX = Infinity,
    pMinY = Infinity,
    pMaxX = -Infinity,
    pMaxY = -Infinity;
  for (const p of pts) {
    if (p.x < pMinX) pMinX = p.x;
    if (p.y < pMinY) pMinY = p.y;
    if (p.x > pMaxX) pMaxX = p.x;
    if (p.y > pMaxY) pMaxY = p.y;
  }
  const pw = pMaxX - pMinX;
  const ph = pMaxY - pMinY;

  // Outer frame or inner border rectangle spanning most of the sheet
  if (closed && pts.length <= 8 && pw > bw * 0.85 && ph > bh * 0.85) {
    return true;
  }
  // Title block / cajetín border box along bottom or top edge
  if (
    closed &&
    pts.length <= 8 &&
    pw > bw * 0.45 &&
    ph < bh * 0.22 &&
    (Math.abs(pMinY - targetBounds.minY) < bh * 0.08 ||
      Math.abs(pMaxY - targetBounds.maxY) < bh * 0.08)
  ) {
    return true;
  }
  return false;
}

function isFrameOrBorderLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  targetBounds: WorldBox2D
): boolean {
  const bw = targetBounds.maxX - targetBounds.minX;
  const bh = targetBounds.maxY - targetBounds.minY;
  if (bw <= 0 || bh <= 0) return false;

  const len = Math.hypot(x2 - x1, y2 - y1);
  const tol = Math.max(1.2, Math.min(bw, bh) * 0.015);
  const isHoriz = Math.abs(y1 - y2) < 0.25;
  const isVert = Math.abs(x1 - x2) < 0.25;

  if (isHoriz && len > bw * 0.8) {
    if (
      Math.abs(y1 - targetBounds.minY) < tol ||
      Math.abs(y1 - targetBounds.maxY) < tol ||
      Math.abs(y1 - (targetBounds.minY + bh * 0.1)) < bh * 0.06
    ) {
      return true;
    }
  }
  if (isVert && len > bh * 0.8) {
    if (
      Math.abs(x1 - targetBounds.minX) < tol ||
      Math.abs(x1 - targetBounds.maxX) < tol
    ) {
      return true;
    }
  }
  return false;
}

interface Matrix2D {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  rot: number;
}

const IDENTITY_MATRIX: Matrix2D = { tx: 0, ty: 0, sx: 1, sy: 1, rot: 0 };

function transformPoint(p: { x: number; y: number }, m: Matrix2D): { x: number; y: number } {
  if (m === IDENTITY_MATRIX) return p;
  const sx = p.x * m.sx;
  const sy = p.y * m.sy;
  const cos = Math.cos(m.rot);
  const sin = Math.sin(m.rot);
  return {
    x: m.tx + sx * cos - sy * sin,
    y: m.ty + sx * sin + sy * cos,
  };
}

function composeMatrix(parent: Matrix2D, child: Matrix2D): Matrix2D {
  const origin = transformPoint({ x: child.tx, y: child.ty }, parent);
  return {
    tx: origin.x,
    ty: origin.y,
    sx: parent.sx * child.sx,
    sy: parent.sy * child.sy,
    rot: parent.rot + child.rot,
  };
}

const ACI_COLORS: Record<number, string> = {
  1: '#EF4444',
  2: '#D97706',
  3: '#16A34A',
  4: '#0891B2',
  5: '#2563EB',
  6: '#C026D3',
  7: '#111827',
  8: '#64748B',
  9: '#94A3B8',
};

function resolveEntityColor(
  entity: AcDbEntity,
  layer: string,
  layerColors: Map<string, string>
): string {
  const aci = entity.color?.colorIndex;
  if (aci && aci !== 256 && aci !== 0 && ACI_COLORS[aci]) {
    return ACI_COLORS[aci];
  }
  return layerColors.get(layer) ?? '#111827';
}

// Per-exercise extracted geometry cache (keyed by id + bounds)
const calcoSceneCache = new Map<string, CalcoSceneData>();
const calcoThumbCache = new Map<string, string>();

export function clearCalcoSceneCache(): void {
  calcoSceneCache.clear();
  calcoThumbCache.clear();
}

/**
 * Extracts lightweight, precision-clipped vector drawables from the real DWG database
 * strictly confined to the selected exercise/region bounds without altering the database.
 */
export function extractCalcoScene(
  db: AcDbDatabase,
  title: string,
  regionBounds?: WorldBox2D | null,
  cacheKey?: string
): CalcoSceneData {
  const resolvedKey =
    cacheKey ??
    (regionBounds
      ? `${title}:${regionBounds.minX.toFixed(2)},${regionBounds.minY.toFixed(2)},${regionBounds.maxX.toFixed(2)},${regionBounds.maxY.toFixed(2)}`
      : title);

  const cached = calcoSceneCache.get(resolvedKey);
  if (cached) {
    return cached;
  }

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const modelSpace = db.tables.blockTable.modelSpace;
  const drawables: CalcoDrawable[] = [];
  const categoryCounts: Record<CalcoCategory, number> = {
    principal: 0,
    auxiliar: 0,
    visibilidad: 0,
    cotas: 0,
    textos: 0,
    marco: 0,
  };
  const layerMap = new Map<string, number>();

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let geoMinX = Infinity,
    geoMinY = Infinity,
    geoMaxX = -Infinity,
    geoMaxY = -Infinity;

  const expandAll = (x: number, y: number, cat: CalcoCategory) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (cat !== 'marco') {
      if (x < geoMinX) geoMinX = x;
      if (y < geoMinY) geoMinY = y;
      if (x > geoMaxX) geoMaxX = x;
      if (y > geoMaxY) geoMaxY = y;
    }
  };

  const layerColors = new Map<string, string>();
  try {
    const lt = db.tables.layerTable;
    if (lt) {
      for (const l of lt.newIterator() as Iterable<{ name?: string; color?: { colorIndex?: number } }>) {
        if (l.name) {
          const ci = l.color?.colorIndex;
          layerColors.set(l.name, ci && ACI_COLORS[ci] ? ACI_COLORS[ci] : '#111827');
        }
      }
    }
  } catch {
    // Ignore
  }

  const targetBounds = regionBounds ?? null;
  // Tight tolerance (0.08 DWG units) so neighboring sheets NEVER leak in
  const tightPad = 0.08;

  const pushDrawable = (d: CalcoDrawable, ent?: AcDbEntity) => {
    if (ent && !d.color) {
      d.color = resolveEntityColor(ent, d.layer, layerColors);
    }
    drawables.push(d);
    categoryCounts[d.category]++;
    layerMap.set(d.layer, (layerMap.get(d.layer) ?? 0) + 1);
  };

  const processEntity = (entity: AcDbEntity, mat: Matrix2D, depth: number, inheritedLayer?: string) => {
    const layer = (entity.layer && entity.layer !== '0' ? entity.layer : inheritedLayer) || entity.layer || '0';
    const currentEntityColor = resolveEntityColor(entity, layer, layerColors);
    const emit = (d: CalcoDrawable): void =>
      pushDrawable({ ...d, color: d.color ?? currentEntityColor });

    if (mat === IDENTITY_MATRIX && targetBounds) {
      try {
        const ext = entity.geometricExtents;
        if (ext && Number.isFinite(ext.min.x)) {
          const eb: WorldBox2D = {
            minX: ext.min.x,
            minY: ext.min.y,
            maxX: ext.max.x,
            maxY: ext.max.y,
          };
          if (!boxesOverlap(targetBounds, eb, tightPad)) return;
        }
      } catch {
        // Proceed to geometry check
      }
    }

    // Recurse into Block References (INSERT)
    if (entity instanceof AcDbBlockReference) {
      if (depth >= 5) return;
      const blockName = entity.blockName;
      if (!blockName) return;
      const btr = db.tables.blockTable.getAt(blockName);
      if (!btr) return;
      const pos = entity.position;
      const scale = entity.scaleFactors ?? { x: 1, y: 1 };
      const childMat = composeMatrix(mat, {
        tx: pos.x,
        ty: pos.y,
        sx: Number.isFinite(scale.x) && scale.x !== 0 ? scale.x : 1,
        sy: Number.isFinite(scale.y) && scale.y !== 0 ? scale.y : 1,
        rot: entity.rotation || 0,
      });
      const it = btr.newIterator();
      for (const child of it as Iterable<AcDbEntity>) {
        processEntity(child, childMat, depth + 1, layer);
      }
      return;
    }

    // Handle Dimension entities via their associated block if available
    if (entity instanceof AcDbDimension) {
      if (depth < 5) {
        const dimAny = entity as unknown as {
          blockName?: string;
          dimBlockName?: string;
          measurement?: number;
          textPosition?: { x: number; y: number };
        };
        const bName = dimAny.blockName || dimAny.dimBlockName;
        if (bName) {
          const btr = db.tables.blockTable.getAt(bName);
          if (btr) {
            const it = btr.newIterator();
            for (const child of it as Iterable<AcDbEntity>) {
              processEntity(child, mat, depth + 1, layer);
            }
            return;
          }
        }
      }
      return;
    }

    let category = classifyEntity(entity);

    if (entity instanceof AcDbLine) {
      const s = transformPoint(entity.startPoint, mat);
      const e = transformPoint(entity.endPoint, mat);
      const clipped = targetBounds
        ? clipLineToBox(s.x, s.y, e.x, e.y, targetBounds, tightPad)
        : { x1: s.x, y1: s.y, x2: e.x, y2: e.y };
      if (!clipped) return;
      // Ignore degenerate zero-length clipped stubs right on the border
      if (Math.hypot(clipped.x2 - clipped.x1, clipped.y2 - clipped.y1) < 1e-4) return;

      if (
        targetBounds &&
        category === 'principal' &&
        isFrameOrBorderLine(clipped.x1, clipped.y1, clipped.x2, clipped.y2, targetBounds)
      ) {
        category = 'marco';
      }

      emit({
        kind: 'line',
        category,
        layer,
        x1: clipped.x1,
        y1: clipped.y1,
        x2: clipped.x2,
        y2: clipped.y2,
      });
      expandAll(clipped.x1, clipped.y1, category);
      expandAll(clipped.x2, clipped.y2, category);
      return;
    }

    if (entity instanceof AcDbPolyline) {
      const n = entity.numberOfVertices;
      if (n < 2) return;
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < n; i++) {
        const p = entity.getPoint2dAt(i);
        const tp = transformPoint({ x: p.x, y: p.y }, mat);
        if (i === 0) {
          pts.push(tp);
        } else {
          const prevP = entity.getPoint2dAt(i - 1);
          const prevTp = transformPoint({ x: prevP.x, y: prevP.y }, mat);
          const bulge = typeof entity.getBulgeAt === 'function' ? entity.getBulgeAt(i - 1) : 0;
          pts.push(...tessellateBulgeSegment(prevTp, tp, bulge));
        }
      }
      if (entity.closed && n >= 2) {
        const lastP = entity.getPoint2dAt(n - 1);
        const firstP = entity.getPoint2dAt(0);
        const bulge = typeof entity.getBulgeAt === 'function' ? entity.getBulgeAt(n - 1) : 0;
        if (Math.abs(bulge) > 1e-5) {
          pts.push(
            ...tessellateBulgeSegment(
              transformPoint({ x: lastP.x, y: lastP.y }, mat),
              transformPoint({ x: firstP.x, y: firstP.y }, mat),
              bulge
            )
          );
        }
      }

      if (targetBounds) {
        // Check if completely inside targetBounds
        let allInside = true;
        let anyInside = false;
        for (const pt of pts) {
          if (pointInsideBox(pt.x, pt.y, targetBounds, tightPad)) {
            anyInside = true;
          } else {
            allInside = false;
          }
        }
        if (!allInside) {
          // Clip segment-by-segment so no stray edges cross outside the sheet
          const count = entity.closed ? pts.length : pts.length - 1;
          for (let i = 0; i < count; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % pts.length];
            const clipped = clipLineToBox(a.x, a.y, b.x, b.y, targetBounds, tightPad);
            if (clipped && Math.hypot(clipped.x2 - clipped.x1, clipped.y2 - clipped.y1) > 1e-4) {
              emit({
                kind: 'line',
                category,
                layer,
                x1: clipped.x1,
                y1: clipped.y1,
                x2: clipped.x2,
                y2: clipped.y2,
              });
              expandAll(clipped.x1, clipped.y1, category);
              expandAll(clipped.x2, clipped.y2, category);
            }
          }
          return;
        }
        if (!anyInside) return;
        if (category === 'principal' && isFrameOrBorderPolyline(pts, !!entity.closed, targetBounds)) {
          category = 'marco';
        }
      }

      for (const p of pts) expandAll(p.x, p.y, category);
      emit({
        kind: 'polyline',
        category,
        layer,
        points: pts,
        closed: !!entity.closed,
      });
      return;
    }

    if (entity instanceof AcDb2dPolyline || entity instanceof AcDb3dPolyline) {
      const polyAny = entity as unknown as {
        numberOfVertices?: number;
        getPoint2dAt?: (i: number) => { x: number; y: number };
        vertices?: Array<{ position?: { x: number; y: number } }>;
        closed?: boolean;
      };
      const pts: Array<{ x: number; y: number }> = [];
      if (typeof polyAny.numberOfVertices === 'number' && typeof polyAny.getPoint2dAt === 'function') {
        for (let i = 0; i < polyAny.numberOfVertices; i++) {
          const p = polyAny.getPoint2dAt(i);
          pts.push(transformPoint({ x: p.x, y: p.y }, mat));
        }
      } else if (Array.isArray(polyAny.vertices)) {
        for (const v of polyAny.vertices) {
          if (v.position) pts.push(transformPoint({ x: v.position.x, y: v.position.y }, mat));
        }
      }
      if (pts.length < 2) return;
      for (const p of pts) expandAll(p.x, p.y, category);
      emit({
        kind: 'polyline',
        category,
        layer,
        points: pts,
        closed: !!polyAny.closed,
      });
      return;
    }

    if (entity instanceof AcDbSpline) {
      const spAny = entity as unknown as {
        fitPoints?: Array<{ x: number; y: number }>;
        controlPoints?: Array<{ x: number; y: number }>;
        closed?: boolean;
      };
      const rawPts =
        spAny.fitPoints && spAny.fitPoints.length >= 2
          ? spAny.fitPoints
          : spAny.controlPoints ?? [];
      if (rawPts.length < 2) return;
      const pts = rawPts.map((p) => transformPoint({ x: p.x, y: p.y }, mat));
      if (targetBounds) {
        const anyInside = pts.some((p) => pointInsideBox(p.x, p.y, targetBounds, tightPad));
        if (!anyInside) return;
      }
      for (const p of pts) expandAll(p.x, p.y, category);
      emit({
        kind: 'polyline',
        category,
        layer,
        points: pts,
        closed: !!spAny.closed,
      });
      return;
    }

    if (entity instanceof AcDbCircle) {
      const c = transformPoint(entity.center, mat);
      const scale = Math.max(Math.abs(mat.sx), Math.abs(mat.sy));
      const r = entity.radius * scale;
      if (targetBounds && !pointInsideBox(c.x, c.y, targetBounds, Math.min(r * 0.35, 2))) {
        return;
      }
      emit({ kind: 'circle', category, layer, cx: c.x, cy: c.y, r });
      expandAll(c.x - r, c.y - r, category);
      expandAll(c.x + r, c.y + r, category);
      return;
    }

    if (entity instanceof AcDbArc) {
      const c = transformPoint(entity.center, mat);
      const scale = Math.max(Math.abs(mat.sx), Math.abs(mat.sy));
      const r = entity.radius * scale;
      if (targetBounds && !pointInsideBox(c.x, c.y, targetBounds, Math.min(r * 0.35, 2))) {
        return;
      }
      emit({
        kind: 'arc',
        category,
        layer,
        cx: c.x,
        cy: c.y,
        r,
        startAngle: entity.startAngle + mat.rot,
        endAngle: entity.endAngle + mat.rot,
      });
      expandAll(c.x - r, c.y - r, category);
      expandAll(c.x + r, c.y + r, category);
      return;
    }

    if (entity instanceof AcDbEllipse) {
      const c = transformPoint(entity.center, mat);
      const elAny = entity as unknown as {
        majorAxis?: { x: number; y: number };
        majorAxisRadius?: number;
        minorAxisRadius?: number;
        radiusRatio?: number;
        startAngle?: number;
        endAngle?: number;
      };
      const majorVec = elAny.majorAxis ?? { x: elAny.majorAxisRadius || 1, y: 0 };
      const rx = Math.hypot(majorVec.x, majorVec.y) * Math.abs(mat.sx);
      const ry =
        typeof elAny.minorAxisRadius === 'number'
          ? elAny.minorAxisRadius * Math.abs(mat.sy)
          : rx * (elAny.radiusRatio || 1);
      const rot = Math.atan2(majorVec.y, majorVec.x) + mat.rot;
      if (targetBounds && !pointInsideBox(c.x, c.y, targetBounds, Math.min(Math.max(rx, ry) * 0.35, 2))) {
        return;
      }
      emit({
        kind: 'ellipse',
        category,
        layer,
        cx: c.x,
        cy: c.y,
        rx: Math.max(0.01, rx),
        ry: Math.max(0.01, ry),
        rotation: rot,
        startAngle: elAny.startAngle ?? 0,
        endAngle: elAny.endAngle ?? Math.PI * 2,
      });
      const rMax = Math.max(rx, ry);
      expandAll(c.x - rMax, c.y - rMax, category);
      expandAll(c.x + rMax, c.y + rMax, category);
      return;
    }

    if (entity instanceof AcDbRay || entity instanceof AcDbXline) {
      if (!targetBounds) return;
      const rAny = entity as unknown as {
        basePoint?: { x: number; y: number };
        unitDir?: { x: number; y: number };
      };
      if (!rAny.basePoint || !rAny.unitDir) return;
      const bp = transformPoint(rAny.basePoint, mat);
      const far = 10000;
      const dir = rAny.unitDir;
      const start =
        entity instanceof AcDbXline
          ? { x: bp.x - dir.x * far, y: bp.y - dir.y * far }
          : bp;
      const end = { x: bp.x + dir.x * far, y: bp.y + dir.y * far };
      const clipped = clipLineToBox(start.x, start.y, end.x, end.y, targetBounds, tightPad);
      if (clipped) {
        emit({
          kind: 'line',
          category: 'auxiliar',
          layer,
          x1: clipped.x1,
          y1: clipped.y1,
          x2: clipped.x2,
          y2: clipped.y2,
        });
      }
      return;
    }

    if (entity instanceof AcDbText) {
      const txt = cleanText(entity.textString || '');
      if (!txt) return;
      const p = transformPoint(entity.position, mat);
      if (targetBounds && !pointInsideBox(p.x, p.y, targetBounds, 0.25)) return;
      emit({
        kind: 'text',
        category,
        layer,
        x: p.x,
        y: p.y,
        height: (entity.height || 4) * Math.abs(mat.sy),
        rotation: (entity.rotation || 0) + mat.rot,
        text: txt,
      });
      expandAll(p.x, p.y, category);
      return;
    }

    if (entity instanceof AcDbMText) {
      const txt = cleanText(entity.contents || '');
      if (!txt) return;
      const p = transformPoint(entity.location, mat);
      if (targetBounds && !pointInsideBox(p.x, p.y, targetBounds, 0.25)) return;
      emit({
        kind: 'text',
        category,
        layer,
        x: p.x,
        y: p.y,
        height: (entity.height || 4) * Math.abs(mat.sy),
        rotation: (entity.rotation || 0) + mat.rot,
        text: txt,
      });
      expandAll(p.x, p.y, category);
    }
  };

  if (modelSpace) {
    const iterator = modelSpace.newIterator();
    for (const entity of iterator as Iterable<AcDbEntity>) {
      processEntity(entity, IDENTITY_MATRIX, 0);
    }
  }

  const finalBounds: WorldBox2D =
    targetBounds ??
    (Number.isFinite(minX)
      ? { minX, minY, maxX, maxY }
      : { minX: 0, minY: 0, maxX: 100, maxY: 100 });

  const geometryBounds: WorldBox2D = Number.isFinite(geoMinX)
    ? { minX: geoMinX, minY: geoMinY, maxX: geoMaxX, maxY: geoMaxY }
    : finalBounds;

  const layers: CalcoLayerInfo[] = Array.from(layerMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const scene: CalcoSceneData = {
    id: resolvedKey,
    title,
    bounds: finalBounds,
    geometryBounds,
    drawables,
    insunits: (db as unknown as { insunits?: number }).insunits ?? 4,
    categoryCounts,
    layers,
    extractTimeMs: Math.round((t1 - t0) * 10) / 10,
  };

  calcoSceneCache.set(resolvedKey, scene);
  return scene;
}

/**
 * Generates a crisp miniature thumbnail data URL for an exercise sheet.
 */
export function renderCalcoThumbnail(
  db: AcDbDatabase,
  id: string,
  title: string,
  bounds: WorldBox2D,
  width = 220,
  height = 140
): string {
  const key = `${id}:${width}x${height}`;
  const cached = calcoThumbCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') return '';
  const scene = extractCalcoScene(db, title, bounds, id);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const bw = Math.max(1, scene.bounds.maxX - scene.bounds.minX);
  const bh = Math.max(1, scene.bounds.maxY - scene.bounds.minY);
  const scale = Math.min((width - 14) / bw, (height - 14) / bh);
  const cx = (scene.bounds.minX + scene.bounds.maxX) / 2;
  const cy = (scene.bounds.minY + scene.bounds.maxY) / 2;

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(scale, -scale);
  ctx.translate(-cx, -cy);
  ctx.lineWidth = Math.max(0.8 / scale, 0.01);
  ctx.strokeStyle = '#111827';

  ctx.beginPath();
  for (const d of scene.drawables) {
    if (d.kind === 'line') {
      ctx.moveTo(d.x1, d.y1);
      ctx.lineTo(d.x2, d.y2);
    } else if (d.kind === 'polyline' && d.points.length >= 2) {
      ctx.moveTo(d.points[0].x, d.points[0].y);
      for (let i = 1; i < d.points.length; i++) {
        ctx.lineTo(d.points[i].x, d.points[i].y);
      }
      if (d.closed) ctx.closePath();
    } else if (d.kind === 'circle') {
      ctx.moveTo(d.cx + d.r, d.cy);
      ctx.arc(d.cx, d.cy, d.r, 0, Math.PI * 2);
    } else if (d.kind === 'arc') {
      ctx.moveTo(d.cx + d.r * Math.cos(d.startAngle), d.cy + d.r * Math.sin(d.startAngle));
      ctx.arc(d.cx, d.cy, d.r, d.startAngle, d.endAngle);
    }
  }
  ctx.stroke();
  ctx.restore();

  const url = canvas.toDataURL('image/png');
  calcoThumbCache.set(key, url);
  return url;
}

/**
 * Splits a large drawing into overlapping tile regions (15% overlap)
 * so the user can trace large sheets section by section at exact physical scale.
 */
export function computeCalcoTiles(
  bounds: WorldBox2D,
  viewportWorldW: number,
  viewportWorldH: number,
  overlapRatio = 0.15
): CalcoTileRegion[] {
  const totalW = Math.max(1, bounds.maxX - bounds.minX);
  const totalH = Math.max(1, bounds.maxY - bounds.minY);
  const stepW = Math.max(1, viewportWorldW * (1 - overlapRatio));
  const stepH = Math.max(1, viewportWorldH * (1 - overlapRatio));

  const cols = Math.max(1, Math.min(6, Math.ceil(totalW / stepW)));
  const rows = Math.max(1, Math.min(6, Math.ceil(totalH / stepH)));

  const tiles: CalcoTileRegion[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const minX = bounds.minX + c * stepW;
      const maxY = bounds.maxY - r * stepH;
      const maxX = Math.min(bounds.maxX + viewportWorldW * 0.05, minX + viewportWorldW);
      const minY = Math.max(bounds.minY - viewportWorldH * 0.05, maxY - viewportWorldH);
      tiles.push({
        id: `tile-${r}-${c}`,
        label: `${String.fromCharCode(65 + r)}${c + 1}`,
        row: r,
        col: c,
        bounds: { minX, minY, maxX, maxY },
      });
    }
  }
  return tiles;
}
