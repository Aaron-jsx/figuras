export type MeasurementKind =
  | 'distance'
  | 'area'
  | 'angle'
  | 'radius'
  | 'length'
  | 'coordinate';

export type AreaUnit = 'mm2' | 'cm2' | 'm2';

export interface WorldPoint2D {
  x: number;
  y: number;
}

export interface MeasurementRecord {
  id: string;
  kind: MeasurementKind;
  points: WorldPoint2D[];
  visible: boolean;
  label: string;
  primaryValue: number;
  secondaryValue?: number; // e.g. perimeter for area, diameter for radius
  deltaX?: number;
  deltaY?: number;
  radius?: number;
  center?: WorldPoint2D;
  createdAt: number;
}

/**
 * Computes exact 2D Euclidean distance in drawing units.
 */
export function computeDistance(a: WorldPoint2D, b: WorldPoint2D): {
  distance: number;
  dx: number;
  dy: number;
  angleDeg: number;
} {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  return { distance, dx, dy, angleDeg };
}

/**
 * Computes exact polygon area (Shoelace formula) and closed perimeter.
 */
export function computePolygonAreaAndPerimeter(points: WorldPoint2D[]): {
  area: number;
  perimeter: number;
} {
  if (points.length < 3) {
    let openLen = 0;
    for (let i = 0; i < points.length - 1; i++) {
      openLen += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    }
    return { area: 0, perimeter: openLen };
  }

  let twiceArea = 0;
  let perimeter = 0;
  const n = points.length;

  for (let i = 0; i < n; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    twiceArea += p1.x * p2.y - p2.x * p1.y;
    perimeter += Math.hypot(p2.x - p1.x, p2.y - p1.y);
  }

  return {
    area: Math.abs(twiceArea) / 2,
    perimeter,
  };
}

/**
 * Computes interior angle (0..180 deg) at vertex `v` between rays `v->a` and `v->b`.
 */
export function computeAngleDegrees(
  a: WorldPoint2D,
  vertex: WorldPoint2D,
  b: WorldPoint2D
): number {
  const v1x = a.x - vertex.x;
  const v1y = a.y - vertex.y;
  const v2x = b.x - vertex.x;
  const v2y = b.y - vertex.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-12 || m2 < 1e-12) return 0;
  const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Converts INSUNITS code to unit label & mm factor.
 * DWG INSUNITS: 1=Inches, 2=Feet, 4=Millimeters, 5=Centimeters, 6=Meters.
 */
export function getUnitMeta(insunits: number | undefined): {
  short: string;
  name: string;
  toMm: number;
} {
  switch (insunits) {
    case 1:
      return { short: 'in', name: 'Pulgadas', toMm: 25.4 };
    case 2:
      return { short: 'ft', name: 'Pies', toMm: 304.8 };
    case 5:
      return { short: 'cm', name: 'Centímetros', toMm: 10 };
    case 6:
      return { short: 'm', name: 'Metros', toMm: 1000 };
    case 4:
    default:
      return { short: 'mm', name: 'Milímetros', toMm: 1 };
  }
}

export function formatAreaInUnit(
  areaDrawingUnits: number,
  insunits: number | undefined,
  targetUnit: AreaUnit
): string {
  const { toMm } = getUnitMeta(insunits);
  const areaMm2 = areaDrawingUnits * toMm * toMm;
  if (targetUnit === 'mm2') {
    return `${areaMm2.toLocaleString('es-ES', { maximumFractionDigits: 2 })} mm²`;
  }
  if (targetUnit === 'cm2') {
    return `${(areaMm2 / 100).toLocaleString('es-ES', { maximumFractionDigits: 2 })} cm²`;
  }
  return `${(areaMm2 / 1_000_000).toLocaleString('es-ES', { maximumFractionDigits: 4 })} m²`;
}

export function formatLength(value: number, insunits: number | undefined): string {
  const { short } = getUnitMeta(insunits);
  return `${value.toLocaleString('es-ES', { maximumFractionDigits: 2 })} ${short}`;
}
