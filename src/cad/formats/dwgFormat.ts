import type {
  DwgAlignedDimensionEntity,
  DwgArcEdge,
  DwgArcEntity,
  DwgBlockRecordTableEntry,
  DwgCircleEntity,
  DwgDatabase,
  DwgDimensionEntity,
  DwgEdgeBoundaryPath,
  DwgEllipseEdge,
  DwgEllipseEntity,
  DwgEntity,
  DwgHatchEntity,
  DwgInsertEntity,
  DwgLWPolylineEntity,
  DwgLineEdge,
  DwgLineEntity,
  DwgMTextEntity,
  DwgMeshEntity,
  DwgPolyline2dEntity,
  DwgPolyline3dEntity,
  DwgPolylineBoundaryPath,
  DwgSolidEntity,
  DwgSplineEdge,
  DwgSplineEntity,
  DwgTextEntity,
  Dwg3dFaceEntity,
} from '@mlightcad/libredwg-web';
import { uid } from '../geometry2d';
import type {
  CadEntity2D,
  CadImportResult,
  CadLayer,
  CadSolid3D,
  CadUnit,
  Vec2,
} from '../types';

const ACI_PALETTE: Record<number, string> = {
  1: '#DC2626',
  2: '#CA8A04',
  3: '#16A34A',
  4: '#0891B2',
  5: '#1E40AF',
  6: '#9333EA',
  7: '#0B0F19',
  8: '#64748B',
  9: '#94A3B8',
};

function aciToHex(aci?: number): string {
  if (!aci || aci === 256 || aci === 0) return '#0B0F19';
  return ACI_PALETTE[Math.abs(aci)] ?? '#0B0F19';
}

function rgbIntToHex(rgb?: number): string | undefined {
  if (typeof rgb !== 'number' || !Number.isFinite(rgb) || rgb <= 0) return undefined;
  const r = (rgb >> 16) & 0xff;
  const g = (rgb >> 8) & 0xff;
  const b = rgb & 0xff;
  if (r === 255 && g === 255 && b === 255) {
    // Keep high contrast on LessCAD light drafting canvas
    return '#0B0F19';
  }
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function resolveDwgColor(
  color?: number,
  colorIndex?: number,
  inheritedColor?: string,
): string | undefined {
  const trueHex = rgbIntToHex(color);
  if (trueHex) return trueHex;
  if (typeof colorIndex === 'number') {
    if (colorIndex === 0 && inheritedColor) return inheritedColor; // BYBLOCK
    if (colorIndex !== 256 && colorIndex !== 0) return aciToHex(colorIndex);
  }
  return undefined;
}

export function mapInsUnitsToCadUnit(insunits?: number): {
  unit: CadUnit;
  label: string;
} {
  switch (insunits) {
    case 1:
      return { unit: 'in', label: 'Pulgadas (in)' };
    case 4:
      return { unit: 'mm', label: 'Milímetros (mm)' };
    case 5:
      return { unit: 'cm', label: 'Centímetros (cm)' };
    case 6:
      return { unit: 'm', label: 'Metros (m)' };
    default:
      return { unit: 'mm', label: 'Sin unidad / mm por defecto' };
  }
}

export function cleanMTextString(raw: string): string {
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\\~/g, ' ')
    .replace(/\{\\[^;{}]*;([^{}]*)\}/g, '$1')
    .replace(/\\[fFcChHwWaAtTqQ][^;]*;/g, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

interface Transform2D {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  rot: number;
}

const IDENTITY_TX: Transform2D = { tx: 0, ty: 0, sx: 1, sy: 1, rot: 0 };

function applyTx2D(p: Vec2, tx: Transform2D): Vec2 {
  const sx = p.x * tx.sx;
  const sy = p.y * tx.sy;
  const c = Math.cos(tx.rot);
  const s = Math.sin(tx.rot);
  return {
    x: tx.tx + sx * c - sy * s,
    y: tx.ty + sx * s + sy * c,
  };
}

function composeTx2D(parent: Transform2D, child: Transform2D): Transform2D {
  const p = applyTx2D({ x: child.tx, y: child.ty }, parent);
  return {
    tx: p.x,
    ty: p.y,
    sx: parent.sx * child.sx,
    sy: parent.sy * child.sy,
    rot: parent.rot + child.rot,
  };
}

/**
 * Tessellates a CAD bulge segment between p0 and p1 into polygonal points (excluding p0, including p1).
 * Bulge = tan(includedAngle / 4).
 */
export function expandBulgeSegment(p0: Vec2, p1: Vec2, bulge: number, maxSegs = 16): Vec2[] {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-4) {
    return [p1];
  }
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-6) return [p1];

  const theta = 4 * Math.atan(bulge);
  const halfTheta = theta / 2;
  const sinHalf = Math.sin(halfTheta);
  if (Math.abs(sinHalf) < 1e-6) return [p1];

  const radius = Math.abs(chord / (2 * sinHalf));
  const sagitta = Math.abs((bulge * chord) / 2);
  const distToCenter = radius - sagitta;

  const mx = (p0.x + p1.x) * 0.5;
  const my = (p0.y + p1.y) * 0.5;
  // Normal left of p0 -> p1
  const nx = -dy / chord;
  const ny = dx / chord;
  const sign = bulge >= 0 ? 1 : -1;
  // If |bulge| > 1, arc > 180 deg, center flips side
  const centerSide = Math.abs(bulge) > 1 ? -sign : sign;
  const cx = mx + nx * distToCenter * centerSide;
  const cy = my + ny * distToCenter * centerSide;

  const a0 = Math.atan2(p0.y - cy, p0.x - cx);
  const segCount = Math.max(4, Math.min(maxSegs, Math.ceil((Math.abs(theta) / (Math.PI * 2)) * 24)));
  const out: Vec2[] = [];
  for (let i = 1; i < segCount; i++) {
    const a = a0 + (theta * i) / segCount;
    out.push({
      x: cx + Math.cos(a) * radius,
      y: cy + Math.sin(a) * radius,
    });
  }
  out.push(p1);
  return out;
}

function expandBulgePolyline(
  verts: Array<{ x: number; y: number; bulge?: number }>,
  closed: boolean,
): Vec2[] {
  if (verts.length < 2) return verts.map((v) => ({ x: v.x, y: v.y }));
  const pts: Vec2[] = [{ x: verts[0].x, y: verts[0].y }];
  for (let i = 0; i < verts.length - 1; i++) {
    const seg = expandBulgeSegment(verts[i], verts[i + 1], verts[i].bulge ?? 0);
    pts.push(...seg);
  }
  if (closed && Math.abs(verts[verts.length - 1].bulge ?? 0) > 1e-4) {
    const closeArc = expandBulgeSegment(
      verts[verts.length - 1],
      verts[0],
      verts[verts.length - 1].bulge ?? 0,
    );
    // Drop final point (same as pts[0]) so closed polyline doesn't duplicate origin
    pts.push(...closeArc.slice(0, -1));
  }
  return pts;
}

export interface DwgConversionOptions {
  stats?: {
    unknownEntityCount?: number;
    invalidMeshCount?: number;
  };
  version?: string;
}

export function convertDwgDatabaseToImportResult(
  db: DwgDatabase,
  fileName: string,
  options: DwgConversionOptions = {},
): CadImportResult {
  const layersMap = new Map<string, CadLayer>();
  const ensureLayer = (name: string, color = '#0B0F19'): CadLayer => {
    const clean = (name || '0').trim() || '0';
    if (!layersMap.has(clean)) {
      layersMap.set(clean, {
        id: `layer-${clean.toLowerCase().replace(/[^a-z0-9]+/g, '-') || '0'}`,
        name: clean,
        color,
        visible: true,
        locked: false,
        lineWidth: 1.5,
      });
    }
    return layersMap.get(clean)!;
  };

  ensureLayer('0', '#0B0F19');

  for (const entry of db.tables?.LAYER?.entries ?? []) {
    const hex =
      rgbIntToHex(entry.color) ?? aciToHex(entry.colorIndex) ?? '#0B0F19';
    const layer = ensureLayer(entry.name, hex);
    layer.color = hex;
    layer.visible = !(entry.off || entry.frozen || (entry.colorIndex ?? 0) < 0);
    layer.locked = Boolean(entry.locked);
    if (typeof entry.lineweight === 'number' && entry.lineweight > 0) {
      layer.lineWidth = Math.max(0.8, Math.min(3.5, entry.lineweight / 25));
    }
  }

  const blockMap = new Map<string, DwgBlockRecordTableEntry>();
  for (const blk of db.tables?.BLOCK_RECORD?.entries ?? []) {
    if (blk.name) blockMap.set(blk.name, blk);
  }

  const entities2d: CadEntity2D[] = [];
  const faces3dPositions: number[] = [];
  const faces3dNormals: number[] = [];
  const unsupportedCounts = new Map<string, number>();
  let insertExpandedCount = 0;

  const pushTriangle3D = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
  ) => {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    // Map CAD Z-up (x, y, z) -> Three.js Y-up (x, z, -y) consistent with DXF & LessCAD
    faces3dPositions.push(ax, az, -ay, bx, bz, -by, cx, cz, -cy);
    faces3dNormals.push(nx, nz, -ny, nx, nz, -ny, nx, nz, -ny);
  };

  const processEntity = (
    ent: DwgEntity,
    tx: Transform2D,
    inheritedLayerName?: string,
    inheritedColor?: string,
    depth = 0,
  ) => {
    if (!ent || ent.isInPaperSpace) return;
    const rawLayer = ent.layer && ent.layer !== '0' ? ent.layer : inheritedLayerName ?? ent.layer ?? '0';
    const layer = ensureLayer(rawLayer);
    const layerId = layer.id;
    const color = resolveDwgColor(ent.color, ent.colorIndex, inheritedColor);
    const uniformScale = (Math.abs(tx.sx) + Math.abs(tx.sy)) * 0.5;
    const isMirrorX = tx.sx * tx.sy < 0;

    switch (ent.type) {
      case 'LINE': {
        const line = ent as DwgLineEntity;
        if (!line.startPoint || !line.endPoint) break;
        entities2d.push({
          id: uid('dwg-line'),
          type: 'line',
          layerId,
          color,
          a: applyTx2D(line.startPoint, tx),
          b: applyTx2D(line.endPoint, tx),
        });
        break;
      }

      case 'LWPOLYLINE': {
        const lw = ent as DwgLWPolylineEntity;
        const rawVerts = lw.vertices ?? [];
        if (rawVerts.length < 2) break;
        const closed = Boolean((lw.flag ?? 0) & 1);
        const pts = expandBulgePolyline(rawVerts, closed).map((p) => applyTx2D(p, tx));
        entities2d.push({
          id: uid('dwg-lw'),
          type: 'polyline',
          layerId,
          color,
          points: pts,
          closed,
        });
        break;
      }

      case 'POLYLINE2D': {
        const pl = ent as DwgPolyline2dEntity;
        const rawVerts = pl.vertices ?? [];
        if (rawVerts.length < 2) break;
        const closed = Boolean((pl.flag ?? 0) & 1);
        const pts = expandBulgePolyline(
          rawVerts.map((v) => ({ x: v.x, y: v.y, bulge: v.bulge })),
          closed,
        ).map((p) => applyTx2D(p, tx));
        entities2d.push({
          id: uid('dwg-pl2'),
          type: 'polyline',
          layerId,
          color,
          points: pts,
          closed,
        });
        break;
      }

      case 'POLYLINE3D': {
        const pl3 = ent as DwgPolyline3dEntity;
        const verts = pl3.vertices ?? [];
        if (verts.length < 2) break;
        const pts = verts.map((v) => applyTx2D({ x: v.x, y: v.y }, tx));
        entities2d.push({
          id: uid('dwg-pl3'),
          type: 'polyline',
          layerId,
          color,
          points: pts,
          closed: Boolean((pl3.flag ?? 0) & 1),
        });
        break;
      }

      case 'CIRCLE': {
        const circ = ent as DwgCircleEntity;
        if (!circ.center) break;
        const r = Math.max(0.01, (circ.radius || 1) * uniformScale);
        if (Math.abs(Math.abs(tx.sx) - Math.abs(tx.sy)) < 1e-3) {
          entities2d.push({
            id: uid('dwg-circ'),
            type: 'circle',
            layerId,
            color,
            center: applyTx2D(circ.center, tx),
            radius: r,
          });
        } else {
          entities2d.push({
            id: uid('dwg-ell'),
            type: 'ellipse',
            layerId,
            color,
            center: applyTx2D(circ.center, tx),
            rx: Math.max(0.01, circ.radius * Math.abs(tx.sx)),
            ry: Math.max(0.01, circ.radius * Math.abs(tx.sy)),
            rotation: tx.rot,
          });
        }
        break;
      }

      case 'ARC': {
        const arc = ent as DwgArcEntity;
        if (!arc.center) break;
        const r = Math.max(0.01, (arc.radius || 1) * uniformScale);
        // LibreDWG stores ARC startAngle/endAngle in radians (already converted by libredwg-web converter)
        let a0 = arc.startAngle ?? 0;
        let a1 = arc.endAngle ?? Math.PI * 0.5;
        if (isMirrorX) {
          const na0 = -a1;
          const na1 = -a0;
          a0 = na0;
          a1 = na1;
        }
        entities2d.push({
          id: uid('dwg-arc'),
          type: 'arc',
          layerId,
          color,
          center: applyTx2D(arc.center, tx),
          radius: r,
          startAngle: a0 + tx.rot,
          endAngle: a1 + tx.rot,
        });
        break;
      }

      case 'ELLIPSE': {
        const ell = ent as DwgEllipseEntity;
        if (!ell.center || !ell.majorAxisEndPoint) break;
        const mx = ell.majorAxisEndPoint.x;
        const my = ell.majorAxisEndPoint.y;
        const a = Math.hypot(mx, my) || 1;
        const b = Math.max(0.01, a * (ell.axisRatio || 0.5));
        const rot = Math.atan2(my, mx);
        const startA = ell.startAngle ?? 0;
        const endA = ell.endAngle ?? Math.PI * 2;
        const span = Math.abs(endA - startA);
        if (span >= Math.PI * 1.98) {
          entities2d.push({
            id: uid('dwg-ell'),
            type: 'ellipse',
            layerId,
            color,
            center: applyTx2D(ell.center, tx),
            rx: a * Math.abs(tx.sx),
            ry: b * Math.abs(tx.sy),
            rotation: rot + tx.rot,
          });
        } else {
          const segs = 28;
          const pts: Vec2[] = [];
          const cosR = Math.cos(rot);
          const sinR = Math.sin(rot);
          for (let i = 0; i <= segs; i++) {
            const t = startA + ((endA - startA) * i) / segs;
            const lx = Math.cos(t) * a;
            const ly = Math.sin(t) * b;
            pts.push(
              applyTx2D(
                {
                  x: ell.center.x + lx * cosR - ly * sinR,
                  y: ell.center.y + lx * sinR + ly * cosR,
                },
                tx,
              ),
            );
          }
          entities2d.push({
            id: uid('dwg-ellarc'),
            type: 'polyline',
            layerId,
            color,
            points: pts,
            closed: false,
          });
        }
        break;
      }

      case 'SPLINE': {
        const spl = ent as DwgSplineEntity;
        const srcPts =
          (spl.fitPoints && spl.fitPoints.length >= 2
            ? spl.fitPoints
            : spl.controlPoints) ?? [];
        if (srcPts.length < 2) break;
        entities2d.push({
          id: uid('dwg-spl'),
          type: 'bezier',
          layerId,
          color,
          points: srcPts.map((p) => applyTx2D({ x: p.x, y: p.y }, tx)),
          closed: Boolean((spl.flag ?? 0) & 1),
        });
        break;
      }

      case 'TEXT': {
        const t = ent as DwgTextEntity;
        const pt = t.startPoint ?? t.endPoint;
        if (!pt || !t.text?.trim()) break;
        entities2d.push({
          id: uid('dwg-txt'),
          type: 'text',
          layerId,
          color,
          position: applyTx2D(pt, tx),
          text: t.text.trim(),
          fontSize: Math.max(1.5, (t.textHeight || 5) * uniformScale),
          rotation: (t.rotation ?? 0) + tx.rot,
        });
        break;
      }

      case 'MTEXT': {
        const mt = ent as DwgMTextEntity;
        if (!mt.insertionPoint || !mt.text) break;
        const cleaned = cleanMTextString(mt.text);
        if (!cleaned) break;
        const rot =
          typeof mt.rotation === 'number' && Math.abs(mt.rotation) > 1e-5
            ? mt.rotation
            : mt.direction
              ? Math.atan2(mt.direction.y, mt.direction.x)
              : 0;
        entities2d.push({
          id: uid('dwg-mtxt'),
          type: 'text',
          layerId,
          color,
          position: applyTx2D(mt.insertionPoint, tx),
          text: cleaned,
          fontSize: Math.max(1.5, (mt.textHeight || 5) * uniformScale),
          rotation: rot + tx.rot,
        });
        break;
      }

      case 'SOLID': {
        const sol = ent as DwgSolidEntity;
        const corners = [sol.corner1, sol.corner2, sol.corner4, sol.corner3].filter(
          Boolean,
        );
        if (corners.length >= 3) {
          entities2d.push({
            id: uid('dwg-solid2d'),
            type: 'hatch',
            layerId,
            color,
            boundary: corners.map((c) => applyTx2D({ x: c!.x, y: c!.y }, tx)),
            pattern: 'solid',
            spacing: 4,
            opacity: 0.45,
          });
        }
        break;
      }

      case 'HATCH': {
        const h = ent as DwgHatchEntity;
        const pattern =
          h.solidFill === 1
            ? 'solid'
            : (h.patternName ?? '').toUpperCase().includes('NET')
              ? 'cross'
              : 'diagonal';
        for (const path of h.boundaryPaths ?? []) {
          let boundary: Vec2[] = [];
          if ('vertices' in path) {
            const polyPath = path as DwgPolylineBoundaryPath;
            boundary = expandBulgePolyline(
              polyPath.vertices ?? [],
              Boolean(polyPath.isClosed),
            ).map((p) => applyTx2D(p, tx));
          } else if ('edges' in path) {
            const edgePath = path as DwgEdgeBoundaryPath<
              DwgLineEdge | DwgArcEdge | DwgEllipseEdge | DwgSplineEdge
            >;
            for (const edge of edgePath.edges ?? []) {
              if ('start' in edge && 'end' in edge && !('center' in edge)) {
                const le = edge as DwgLineEdge;
                boundary.push(applyTx2D(le.start, tx), applyTx2D(le.end, tx));
              } else if ('radius' in edge && 'center' in edge) {
                const ae = edge as DwgArcEdge;
                const steps = 12;
                for (let k = 0; k <= steps; k++) {
                  const a =
                    ae.startAngle + ((ae.endAngle - ae.startAngle) * k) / steps;
                  boundary.push(
                    applyTx2D(
                      {
                        x: ae.center.x + Math.cos(a) * ae.radius,
                        y: ae.center.y + Math.sin(a) * ae.radius,
                      },
                      tx,
                    ),
                  );
                }
              } else if ('lengthOfMinorAxis' in edge && 'center' in edge) {
                const ee = edge as DwgEllipseEdge;
                const a = Math.hypot(ee.end.x, ee.end.y) || 1;
                const b = ee.lengthOfMinorAxis || a * 0.5;
                const rot = Math.atan2(ee.end.y, ee.end.x);
                const steps = 14;
                for (let k = 0; k <= steps; k++) {
                  const t = ee.startAngle + ((ee.endAngle - ee.startAngle) * k) / steps;
                  const lx = Math.cos(t) * a;
                  const ly = Math.sin(t) * b;
                  boundary.push(
                    applyTx2D(
                      {
                        x: ee.center.x + lx * Math.cos(rot) - ly * Math.sin(rot),
                        y: ee.center.y + lx * Math.sin(rot) + ly * Math.cos(rot),
                      },
                      tx,
                    ),
                  );
                }
              } else if ('controlPoints' in edge) {
                const se = edge as DwgSplineEdge;
                for (const cp of se.controlPoints ?? []) {
                  boundary.push(applyTx2D(cp, tx));
                }
              }
            }
          }
          if (boundary.length >= 3) {
            entities2d.push({
              id: uid('dwg-hatch'),
              type: 'hatch',
              layerId,
              color,
              boundary,
              pattern,
              spacing: 5,
              opacity: h.solidFill === 1 ? 0.28 : 0.35,
            });
          }
        }
        break;
      }

      case 'DIMENSION': {
        const dim = ent as DwgDimensionEntity;
        const aligned = dim as Partial<DwgAlignedDimensionEntity>;
        if (aligned.subDefinitionPoint1 && aligned.subDefinitionPoint2) {
          const p1 = applyTx2D(aligned.subDefinitionPoint1, tx);
          const p2 = applyTx2D(aligned.subDefinitionPoint2, tx);
          const defPt = dim.definitionPoint
            ? applyTx2D(dim.definitionPoint, tx)
            : p2;
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len;
          const ny = dx / len;
          const offset =
            (defPt.x - p1.x) * nx + (defPt.y - p1.y) * ny || 8;
          entities2d.push({
            id: uid('dwg-dim'),
            type: 'dimension',
            layerId,
            color,
            a: p1,
            b: p2,
            offset,
            labelOverride:
              dim.text && dim.text !== '<>'
                ? cleanMTextString(dim.text)
                : undefined,
          });
        } else if (dim.name && depth < 4) {
          const dimBlk = blockMap.get(dim.name);
          if (dimBlk?.entities?.length) {
            for (const sub of dimBlk.entities) {
              processEntity(sub, tx, rawLayer, color, depth + 1);
            }
          }
        }
        break;
      }

      case 'INSERT': {
        if (depth >= 10) break;
        const ins = ent as DwgInsertEntity;
        const blk = blockMap.get(ins.name);
        if (!blk || !blk.entities?.length) {
          unsupportedCounts.set(`INSERT(${ins.name || '?'})`, (unsupportedCounts.get(`INSERT(${ins.name || '?'})`) ?? 0) + 1);
          break;
        }
        const cols = Math.max(1, Math.min(20, ins.columnCount || 1));
        const rows = Math.max(1, Math.min(20, ins.rowCount || 1));
        const baseX = blk.basePoint?.x ?? 0;
        const baseY = blk.basePoint?.y ?? 0;
        const sx = ins.xScale || 1;
        const sy = ins.yScale || 1;
        const rot = ins.rotation || 0;
        const nextColor = color ?? inheritedColor;

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const ox = (ins.insertionPoint?.x ?? 0) + c * (ins.columnSpacing || 0);
            const oy = (ins.insertionPoint?.y ?? 0) + r * (ins.rowSpacing || 0);
            const localTx: Transform2D = {
              tx: ox - (baseX * sx * Math.cos(rot) - baseY * sy * Math.sin(rot)),
              ty: oy - (baseX * sx * Math.sin(rot) + baseY * sy * Math.cos(rot)),
              sx,
              sy,
              rot,
            };
            const composed = composeTx2D(tx, localTx);
            insertExpandedCount++;
            for (const child of blk.entities) {
              processEntity(child, composed, rawLayer, nextColor, depth + 1);
            }
          }
        }
        break;
      }

      case '3DFACE': {
        const f = ent as Dwg3dFaceEntity;
        if (!f.corner1 || !f.corner2 || !f.corner3) break;
        const c1 = applyTx2D(f.corner1, tx);
        const c2 = applyTx2D(f.corner2, tx);
        const c3 = applyTx2D(f.corner3, tx);
        pushTriangle3D(
          c1.x, c1.y, f.corner1.z ?? 0,
          c2.x, c2.y, f.corner2.z ?? 0,
          c3.x, c3.y, f.corner3.z ?? 0,
        );
        if (f.corner4) {
          const d = Math.hypot(
            f.corner4.x - f.corner3.x,
            f.corner4.y - f.corner3.y,
            (f.corner4.z ?? 0) - (f.corner3.z ?? 0),
          );
          if (d > 1e-5) {
            const c4 = applyTx2D(f.corner4, tx);
            pushTriangle3D(
              c1.x, c1.y, f.corner1.z ?? 0,
              c3.x, c3.y, f.corner3.z ?? 0,
              c4.x, c4.y, f.corner4.z ?? 0,
            );
          }
        }
        break;
      }

      case 'MESH': {
        const m = ent as DwgMeshEntity;
        const verts = m.vertices;
        const faces = m.faces;
        if (!verts || !faces || verts.length < 9 || faces.length < 4) break;
        let ptr = 0;
        while (ptr < faces.length) {
          const vCount = faces[ptr++];
          if (vCount < 3 || ptr + vCount > faces.length) break;
          const i0 = faces[ptr];
          for (let k = 1; k + 1 < vCount; k++) {
            const i1 = faces[ptr + k];
            const i2 = faces[ptr + k + 1];
            if (i0 * 3 + 2 < verts.length && i1 * 3 + 2 < verts.length && i2 * 3 + 2 < verts.length) {
              const p0 = applyTx2D({ x: verts[i0 * 3], y: verts[i0 * 3 + 1] }, tx);
              const p1 = applyTx2D({ x: verts[i1 * 3], y: verts[i1 * 3 + 1] }, tx);
              const p2 = applyTx2D({ x: verts[i2 * 3], y: verts[i2 * 3 + 1] }, tx);
              pushTriangle3D(
                p0.x, p0.y, verts[i0 * 3 + 2],
                p1.x, p1.y, verts[i1 * 3 + 2],
                p2.x, p2.y, verts[i2 * 3 + 2],
              );
            }
          }
          ptr += vCount;
        }
        break;
      }

      default: {
        unsupportedCounts.set(
          ent.type || 'UNKNOWN',
          (unsupportedCounts.get(ent.type || 'UNKNOWN') ?? 0) + 1,
        );
      }
    }
  };

  for (const ent of db.entities ?? []) {
    processEntity(ent, IDENTITY_TX);
  }

  const solids3d: CadSolid3D[] = [];
  if (faces3dPositions.length > 0) {
    solids3d.push({
      id: uid('dwg-mesh'),
      name: `${fileName.replace(/\.[^.]+$/, '')} (Malla 3D DWG)`,
      kind: 'imported',
      layerId: Array.from(layersMap.values())[0]?.id ?? 'layer-0',
      color: '#475569',
      opacity: 1,
      metalness: 0.16,
      roughness: 0.62,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      mesh: { positions: faces3dPositions, normals: faces3dNormals },
    });
  }

  const insUnits = mapInsUnitsToCadUnit(db.header?.INSUNITS);
  const warnings: string[] = [];

  if (unsupportedCounts.size > 0) {
    const breakdown = Array.from(unsupportedCounts.entries())
      .slice(0, 6)
      .map(([k, v]) => `${k} (${v})`)
      .join(', ');
    warnings.push(
      `Entidades propietarias o no vectoriales omitidas: ${breakdown}.`,
    );
  }
  if ((options.stats?.unknownEntityCount ?? 0) > 0) {
    warnings.push(
      `${options.stats!.unknownEntityCount} objetos internos DWG desconocidos omitidos por LibreDWG.`,
    );
  }
  if ((options.stats?.invalidMeshCount ?? 0) > 0) {
    warnings.push(
      `${options.stats!.invalidMeshCount} mallas con índices inválidos reparadas o saltadas.`,
    );
  }
  if (entities2d.length === 0 && solids3d.length === 0) {
    warnings.push(
      'El archivo DWG se decodificó sin geometría en espacio Modelo (revisa si contiene solo Presentaciones/PaperSpace o sólidos ACIS 3DSOLID propietarios).',
    );
  }

  const layers = Array.from(layersMap.values());
  const acadVer = db.header?.ACADVER ?? options.version ?? 'DWG';

  return {
    formatId: 'dwg',
    fileName,
    entities2d,
    solids3d,
    layers,
    summary: `Importado DWG (${acadVer}): ${entities2d.length} entidades 2D, ${layers.length} capas${insertExpandedCount ? `, ${insertExpandedCount} bloques` : ''}${solids3d.length ? `, ${Math.floor(faces3dPositions.length / 9)} caras 3D` : ''}.`,
    warnings,
    metadata: {
      Formato: `AutoCAD DWG (${acadVer})`,
      Unidades: insUnits.label,
      SuggestedUnit: insUnits.unit,
      Capas: layers.length,
      BloquesExpandidos: insertExpandedCount,
      Entidades2D: entities2d.length,
      Caras3D: Math.floor(faces3dPositions.length / 9),
    },
  };
}
