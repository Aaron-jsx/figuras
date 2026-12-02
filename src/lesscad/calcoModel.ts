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
import { getUnitMeta } from './measurements';
import type { WorldBox2D } from './types';

export type CalcoCategory =
  | 'principal'
  | 'auxiliar'
  | 'visibilidad'
  | 'cotas'
  | 'textos';

export type CalcoStagePreset = 'all' | 'step1' | 'step2' | 'step3';

export type CalcoDrawable =
  | {
      kind: 'line';
      category: CalcoCategory;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  | {
      kind: 'polyline';
      category: CalcoCategory;
      points: Array<{ x: number; y: number }>;
      closed: boolean;
    }
  | {
      kind: 'circle';
      category: CalcoCategory;
      cx: number;
      cy: number;
      r: number;
    }
  | {
      kind: 'arc';
      category: CalcoCategory;
      cx: number;
      cy: number;
      r: number;
      startAngle: number;
      endAngle: number;
    }
  | {
      kind: 'text';
      category: CalcoCategory;
      x: number;
      y: number;
      height: number;
      rotation: number;
      text: string;
    };

export interface CalcoSceneData {
  title: string;
  bounds: WorldBox2D;
  drawables: CalcoDrawable[];
  insunits: number;
  categoryCounts: Record<CalcoCategory, number>;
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
  if (typeUpper.includes('DIMENSION')) {
    return 'cotas';
  }
  const layer = (entity.layer || '').toLowerCase();
  if (layer.includes('visib')) {
    return 'visibilidad';
  }
  if (
    layer.includes('referen') ||
    layer.includes('proyect') ||
    layer.includes('operativ') ||
    layer.includes('0perativ') ||
    layer.includes('layer1') ||
    layer.includes('aux')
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

/**
 * Extracts lightweight vector drawables from the real DWG database
 * filtered to the selected exercise/region bounds without altering the database.
 */
export function extractCalcoScene(
  db: AcDbDatabase,
  title: string,
  regionBounds?: WorldBox2D | null
): CalcoSceneData {
  const modelSpace = db.tables.blockTable.modelSpace;
  const drawables: CalcoDrawable[] = [];
  const categoryCounts: Record<CalcoCategory, number> = {
    principal: 0,
    auxiliar: 0,
    visibilidad: 0,
    cotas: 0,
    textos: 0,
  };

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;

  const expand = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  const targetBounds = regionBounds ?? null;
  const pad = 4;

  if (modelSpace) {
    const iterator = modelSpace.newIterator();
    for (const entity of iterator as Iterable<AcDbEntity>) {
      try {
        const ext = entity.geometricExtents;
        if (targetBounds && ext && Number.isFinite(ext.min.x)) {
          const eb: WorldBox2D = {
            minX: ext.min.x,
            minY: ext.min.y,
            maxX: ext.max.x,
            maxY: ext.max.y,
          };
          if (!boxesOverlap(targetBounds, eb, pad)) continue;
        }
      } catch {
        // Proceed to geometry check
      }

      const category = classifyEntity(entity);

      if (entity instanceof AcDbLine) {
        const s = entity.startPoint;
        const e = entity.endPoint;
        if (
          targetBounds &&
          !boxesOverlap(
            targetBounds,
            {
              minX: Math.min(s.x, e.x),
              minY: Math.min(s.y, e.y),
              maxX: Math.max(s.x, e.x),
              maxY: Math.max(s.y, e.y),
            },
            pad
          )
        ) {
          continue;
        }
        drawables.push({ kind: 'line', category, x1: s.x, y1: s.y, x2: e.x, y2: e.y });
        categoryCounts[category]++;
        expand(s.x, s.y);
        expand(e.x, e.y);
      } else if (entity instanceof AcDbPolyline) {
        const n = entity.numberOfVertices;
        if (n < 2) continue;
        const pts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < n; i++) {
          const p = entity.getPoint2dAt(i);
          pts.push({ x: p.x, y: p.y });
          expand(p.x, p.y);
        }
        drawables.push({
          kind: 'polyline',
          category,
          points: pts,
          closed: !!entity.closed,
        });
        categoryCounts[category]++;
      } else if (entity instanceof AcDbCircle) {
        const c = entity.center;
        const r = entity.radius;
        drawables.push({ kind: 'circle', category, cx: c.x, cy: c.y, r });
        categoryCounts[category]++;
        expand(c.x - r, c.y - r);
        expand(c.x + r, c.y + r);
      } else if (entity instanceof AcDbArc) {
        const c = entity.center;
        const r = entity.radius;
        drawables.push({
          kind: 'arc',
          category,
          cx: c.x,
          cy: c.y,
          r,
          startAngle: entity.startAngle,
          endAngle: entity.endAngle,
        });
        categoryCounts[category]++;
        expand(c.x - r, c.y - r);
        expand(c.x + r, c.y + r);
      } else if (entity instanceof AcDbEllipse) {
        const c = entity.center;
        const r = Math.max(
          Math.hypot(entity.majorAxisRadius, 0),
          entity.minorAxisRadius || 1
        );
        drawables.push({ kind: 'circle', category, cx: c.x, cy: c.y, r });
        categoryCounts[category]++;
        expand(c.x - r, c.y - r);
        expand(c.x + r, c.y + r);
      } else if (entity instanceof AcDbText) {
        const txt = cleanText(entity.textString || '');
        if (!txt) continue;
        const p = entity.position;
        drawables.push({
          kind: 'text',
          category,
          x: p.x,
          y: p.y,
          height: entity.height || 4,
          rotation: entity.rotation || 0,
          text: txt,
        });
        categoryCounts[category]++;
        expand(p.x, p.y);
      } else if (entity instanceof AcDbMText) {
        const txt = cleanText(entity.contents || '');
        if (!txt) continue;
        const p = entity.location;
        drawables.push({
          kind: 'text',
          category,
          x: p.x,
          y: p.y,
          height: entity.height || 4,
          rotation: entity.rotation || 0,
          text: txt,
        });
        categoryCounts[category]++;
        expand(p.x, p.y);
      }
    }
  }

  const finalBounds: WorldBox2D =
    targetBounds ??
    (Number.isFinite(minX)
      ? { minX, minY, maxX, maxY }
      : { minX: 0, minY: 0, maxX: 100, maxY: 100 });

  return {
    title,
    bounds: finalBounds,
    drawables,
    insunits: (db as unknown as { insunits?: number }).insunits ?? 4,
    categoryCounts,
  };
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
