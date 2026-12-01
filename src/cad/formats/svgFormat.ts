import {
  getEntitiesBounds2D,
  getPolygonVertices,
  getRectCorners,
  sampleArc,
  sampleEllipse,
  sampleSplinePoints,
  uid,
} from '../geometry2d';
import type { CadDocument, CadEntity2D, CadImportResult, CadLayer, Vec2 } from '../types';

function parseSvgPathData(d: string): Vec2[][] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
  const subpaths: Vec2[][] = [];
  let cur: Vec2[] = [];
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let cmd = '';
  let i = 0;

  const num = () => Number(tokens[i++] ?? 0);

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        if (cur.length > 0) {
          cur.push({ x: startX, y: startY });
          subpaths.push(cur);
          cur = [];
        }
        cx = startX;
        cy = startY;
      }
      continue;
    }

    switch (cmd) {
      case 'M': {
        if (cur.length > 0) subpaths.push(cur);
        cx = num();
        cy = -num();
        startX = cx;
        startY = cy;
        cur = [{ x: cx, y: cy }];
        cmd = 'L';
        break;
      }
      case 'm': {
        if (cur.length > 0) subpaths.push(cur);
        cx += num();
        cy -= num();
        startX = cx;
        startY = cy;
        cur = [{ x: cx, y: cy }];
        cmd = 'l';
        break;
      }
      case 'L': {
        cx = num();
        cy = -num();
        cur.push({ x: cx, y: cy });
        break;
      }
      case 'l': {
        cx += num();
        cy -= num();
        cur.push({ x: cx, y: cy });
        break;
      }
      case 'H': {
        cx = num();
        cur.push({ x: cx, y: cy });
        break;
      }
      case 'h': {
        cx += num();
        cur.push({ x: cx, y: cy });
        break;
      }
      case 'V': {
        cy = -num();
        cur.push({ x: cx, y: cy });
        break;
      }
      case 'v': {
        cy -= num();
        cur.push({ x: cx, y: cy });
        break;
      }
      case 'C': {
        const p0 = { x: cx, y: cy };
        const p1 = { x: num(), y: -num() };
        const p2 = { x: num(), y: -num() };
        const p3 = { x: num(), y: -num() };
        for (let s = 1; s <= 12; s++) {
          const t = s / 12;
          const mt = 1 - t;
          cur.push({
            x: mt ** 3 * p0.x + 3 * mt ** 2 * t * p1.x + 3 * mt * t ** 2 * p2.x + t ** 3 * p3.x,
            y: mt ** 3 * p0.y + 3 * mt ** 2 * t * p1.y + 3 * mt * t ** 2 * p2.y + t ** 3 * p3.y,
          });
        }
        cx = p3.x;
        cy = p3.y;
        break;
      }
      case 'c': {
        const p0 = { x: cx, y: cy };
        const p1 = { x: cx + num(), y: cy - num() };
        const p2 = { x: cx + num(), y: cy - num() };
        const p3 = { x: cx + num(), y: cy - num() };
        for (let s = 1; s <= 12; s++) {
          const t = s / 12;
          const mt = 1 - t;
          cur.push({
            x: mt ** 3 * p0.x + 3 * mt ** 2 * t * p1.x + 3 * mt * t ** 2 * p2.x + t ** 3 * p3.x,
            y: mt ** 3 * p0.y + 3 * mt ** 2 * t * p1.y + 3 * mt * t ** 2 * p2.y + t ** 3 * p3.y,
          });
        }
        cx = p3.x;
        cy = p3.y;
        break;
      }
      default:
        i++;
        break;
    }
  }
  if (cur.length >= 2) subpaths.push(cur);
  return subpaths;
}

function getAttr(tag: string, name: string): string | null {
  const re = new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = tag.match(re);
  return m ? m[1] : null;
}

/**
 * Pure TypeScript SVG parser (works both in browser and Node tests without DOMParser).
 */
export function parseSvgString(rawSvg: string, fileName = 'vector.svg'): CadImportResult {
  const layer: CadLayer = {
    id: 'layer-svg',
    name: 'SVG Importado',
    color: '#1E40AF',
    visible: true,
    locked: false,
    lineWidth: 1.5,
  };
  const entities2d: CadEntity2D[] = [];
  const tags = rawSvg.match(/<(line|rect|circle|ellipse|polygon|polyline|path|text)\b[^>]*>/gi) ?? [];

  for (const tag of tags) {
    const tagLower = tag.slice(1, tag.indexOf(' ')).toLowerCase();
    const stroke = getAttr(tag, 'stroke');
    const color = stroke && stroke !== 'none' ? stroke : undefined;

    if (tagLower === 'line') {
      entities2d.push({
        id: uid('svg-ln'),
        type: 'line',
        layerId: layer.id,
        color,
        a: { x: Number(getAttr(tag, 'x1') ?? 0), y: -Number(getAttr(tag, 'y1') ?? 0) },
        b: { x: Number(getAttr(tag, 'x2') ?? 0), y: -Number(getAttr(tag, 'y2') ?? 0) },
      });
    } else if (tagLower === 'rect') {
      const x = Number(getAttr(tag, 'x') ?? 0);
      const yTop = Number(getAttr(tag, 'y') ?? 0);
      const w = Number(getAttr(tag, 'width') ?? 0);
      const h = Number(getAttr(tag, 'height') ?? 0);
      if (w > 0 && h > 0) {
        entities2d.push({
          id: uid('svg-rect'),
          type: 'rect',
          layerId: layer.id,
          color,
          x,
          y: -(yTop + h),
          width: w,
          height: h,
        });
      }
    } else if (tagLower === 'circle') {
      const r = Number(getAttr(tag, 'r') ?? 0);
      if (r > 0) {
        entities2d.push({
          id: uid('svg-circ'),
          type: 'circle',
          layerId: layer.id,
          color,
          center: { x: Number(getAttr(tag, 'cx') ?? 0), y: -Number(getAttr(tag, 'cy') ?? 0) },
          radius: r,
        });
      }
    } else if (tagLower === 'ellipse') {
      const rx = Number(getAttr(tag, 'rx') ?? 0);
      const ry = Number(getAttr(tag, 'ry') ?? 0);
      if (rx > 0 && ry > 0) {
        entities2d.push({
          id: uid('svg-ell'),
          type: 'ellipse',
          layerId: layer.id,
          color,
          center: { x: Number(getAttr(tag, 'cx') ?? 0), y: -Number(getAttr(tag, 'cy') ?? 0) },
          rx,
          ry,
          rotation: 0,
        });
      }
    } else if (tagLower === 'polygon' || tagLower === 'polyline') {
      const ptsRaw = getAttr(tag, 'points') ?? '';
      const nums = ptsRaw.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
      const pts: Vec2[] = [];
      for (let k = 0; k + 1 < nums.length; k += 2) {
        pts.push({ x: nums[k], y: -nums[k + 1] });
      }
      if (pts.length >= 2) {
        entities2d.push({
          id: uid('svg-pl'),
          type: 'polyline',
          layerId: layer.id,
          color,
          points: pts,
          closed: tagLower === 'polygon',
        });
      }
    } else if (tagLower === 'path') {
      const d = getAttr(tag, 'd') ?? '';
      const paths = parseSvgPathData(d);
      for (const pts of paths) {
        if (pts.length >= 2) {
          const first = pts[0];
          const last = pts[pts.length - 1];
          const closed = Math.hypot(last.x - first.x, last.y - first.y) < 1e-3;
          entities2d.push({
            id: uid('svg-path'),
            type: 'polyline',
            layerId: layer.id,
            color,
            points: closed ? pts.slice(0, -1) : pts,
            closed,
          });
        }
      }
    } else if (tagLower === 'text') {
      const innerMatch = rawSvg.slice(rawSvg.indexOf(tag) + tag.length).match(/^([^<]*)<\/text>/i);
      const content = (innerMatch?.[1] ?? '').trim();
      if (content) {
        entities2d.push({
          id: uid('svg-txt'),
          type: 'text',
          layerId: layer.id,
          color,
          position: { x: Number(getAttr(tag, 'x') ?? 0), y: -Number(getAttr(tag, 'y') ?? 0) },
          text: content,
          fontSize: Math.max(2, Number(getAttr(tag, 'font-size') ?? 5)),
        });
      }
    }
  }

  return {
    formatId: 'svg',
    fileName,
    entities2d,
    solids3d: [],
    layers: [layer],
    summary: `Importado SVG vectorial: ${entities2d.length} trazos/formas.`,
    warnings: entities2d.length === 0 ? ['El archivo SVG no contenía primitivas vectoriales reconocidas.'] : [],
    metadata: { Formato: 'SVG 1.1', Entidades2D: entities2d.length },
  };
}

export function exportDocumentToSvg(doc: CadDocument): string {
  const bounds = getEntitiesBounds2D(doc.entities2d) ?? {
    minX: -100,
    minY: -100,
    maxX: 100,
    maxY: 100,
  };
  const pad = Math.max(12, Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * 0.08);
  const vx = bounds.minX - pad;
  const vy = -(bounds.maxY + pad);
  const vw = Math.max(20, bounds.maxX - bounds.minX + pad * 2);
  const vh = Math.max(20, bounds.maxY - bounds.minY + pad * 2);

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}" width="${Math.round(vw)}" height="${Math.round(vh)}">`,
    `  <title>${doc.name} · LessCAD</title>`,
  ];

  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    const layerEnts = doc.entities2d.filter((e) => e.layerId === layer.id);
    if (layerEnts.length === 0) continue;
    lines.push(`  <g id="${layer.name.replace(/"/g, '')}" stroke="${layer.color}" stroke-width="${layer.lineWidth}" fill="none" stroke-linecap="round" stroke-linejoin="round">`);

    for (const ent of layerEnts) {
      const col = ent.color ?? layer.color;
      if (ent.type === 'line') {
        lines.push(`    <line x1="${ent.a.x.toFixed(2)}" y1="${(-ent.a.y).toFixed(2)}" x2="${ent.b.x.toFixed(2)}" y2="${(-ent.b.y).toFixed(2)}" stroke="${col}" />`);
      } else if (ent.type === 'circle') {
        lines.push(`    <circle cx="${ent.center.x.toFixed(2)}" cy="${(-ent.center.y).toFixed(2)}" r="${ent.radius.toFixed(2)}" stroke="${col}" />`);
      } else if (ent.type === 'rect') {
        const corners = getRectCorners(ent);
        const ptsStr = corners.map((c) => `${c.x.toFixed(2)},${(-c.y).toFixed(2)}`).join(' ');
        lines.push(`    <polygon points="${ptsStr}" stroke="${col}" />`);
      } else if (ent.type === 'polygon') {
        const verts = getPolygonVertices(ent);
        const ptsStr = verts.map((c) => `${c.x.toFixed(2)},${(-c.y).toFixed(2)}`).join(' ');
        lines.push(`    <polygon points="${ptsStr}" stroke="${col}" />`);
      } else if (ent.type === 'polyline' || ent.type === 'bezier') {
        const pts =
          ent.type === 'bezier'
            ? sampleSplinePoints(ent.points, Boolean(ent.closed), 12)
            : ent.points;
        const ptsStr = pts.map((c) => `${c.x.toFixed(2)},${(-c.y).toFixed(2)}`).join(' ');
        lines.push(
          ent.closed
            ? `    <polygon points="${ptsStr}" stroke="${col}" />`
            : `    <polyline points="${ptsStr}" stroke="${col}" />`,
        );
      } else if (ent.type === 'arc') {
        const pts = sampleArc(ent);
        const ptsStr = pts.map((c) => `${c.x.toFixed(2)},${(-c.y).toFixed(2)}`).join(' ');
        lines.push(`    <polyline points="${ptsStr}" stroke="${col}" />`);
      } else if (ent.type === 'ellipse') {
        const pts = sampleEllipse(ent.center, ent.rx, ent.ry, ent.rotation);
        const ptsStr = pts.map((c) => `${c.x.toFixed(2)},${(-c.y).toFixed(2)}`).join(' ');
        lines.push(`    <polygon points="${ptsStr}" stroke="${col}" />`);
      } else if (ent.type === 'text') {
        lines.push(`    <text x="${ent.position.x.toFixed(2)}" y="${(-ent.position.y).toFixed(2)}" fill="${col}" stroke="none" font-family="sans-serif" font-size="${ent.fontSize}">${ent.text.replace(/[<&>]/g, '')}</text>`);
      } else if (ent.type === 'dimension') {
        lines.push(`    <line x1="${ent.a.x.toFixed(2)}" y1="${(-ent.a.y).toFixed(2)}" x2="${ent.b.x.toFixed(2)}" y2="${(-ent.b.y).toFixed(2)}" stroke="${col}" stroke-dasharray="2 2" />`);
      }
    }
    lines.push('  </g>');
  }

  lines.push('</svg>');
  return lines.join('\n');
}
