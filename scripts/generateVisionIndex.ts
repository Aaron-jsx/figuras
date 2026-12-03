import fs from 'node:fs';
import path from 'node:path';
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import {
  computeOrientedEdgeDescriptor,
  extractPencilStrokeMap,
  extractRectifiedDescriptor,
  quantizeDescriptor,
  VISION_RECT_H,
  VISION_RECT_W,
  type NormSegment,
} from '../src/lesscad/visionFeatures';
import type { WorldBox2D } from '../src/lesscad/types';

export interface VisionIndexEntry {
  id: string;
  index: number;
  code: string;
  title: string;
  isEmptyTemplate: boolean;
  geometryCount: number;
  bounds: WorldBox2D;
  edgeGrid: number[];
  densityGrid: number[];
  topology: number[];
  orientGrid: number[];
  segments: number[]; // flat [x1, y1, x2, y2, ...] quantized 0..255
  keywords: string[];
}

export interface VisionIndexFile {
  version: number;
  dwgFileName: string;
  generatedAt: string;
  sheetCount: number;
  entries: VisionIndexEntry[];
}

function drawBresenham(
  buf: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
) {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;

  for (let steps = 0; steps < 600; steps++) {
    if (ix0 >= 0 && ix0 < w && iy0 >= 0 && iy0 < h) {
      buf[iy0 * w + ix0] = 20;
    }
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

function cleanText(raw: string): string {
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\{\\[^;]*;/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractKeywords(code: string, title: string): string[] {
  const combined = `${code} ${title}`
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const tokens = combined.split(/[^A-Z0-9]+/).filter((t) => t.length >= 2);
  return Array.from(new Set(tokens));
}

async function main() {
  const dwgPath = path.resolve(
    'public/dwg/OPERATIVIDAD DE LA DESCRIPTIVA - copia.dwg'
  );
  const outDir = path.resolve('public/vision');
  fs.mkdirSync(outDir, { recursive: true });

  const buf = fs.readFileSync(dwgPath);
  const dwg = await LibreDwg.create(
    path.resolve('node_modules/@mlightcad/libredwg-web/wasm/') + '/'
  );
  const ptr = dwg.dwg_read_data(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    Dwg_File_Type.DWG
  );
  if (ptr === undefined) {
    throw new Error('Failed to parse DWG for vision index');
  }
  const db: any = dwg.convert(ptr);
  dwg.dwg_free(ptr);

  const ents: any[] = db.entities || [];
  const horiz: Array<{ x1: number; x2: number; y: number; len: number }> = [];
  const vert: Array<{ x: number; y1: number; y2: number; len: number }> = [];
  const texts: Array<{ text: string; x: number; y: number; h: number }> = [];

  for (const e of ents) {
    if (e.type === 'LINE' && e.startPoint && e.endPoint) {
      const dx = Math.abs(e.endPoint.x - e.startPoint.x);
      const dy = Math.abs(e.endPoint.y - e.startPoint.y);
      if (dy < 0.15 && dx >= 120 && dx <= 3000) {
        horiz.push({
          x1: Math.min(e.startPoint.x, e.endPoint.x),
          x2: Math.max(e.startPoint.x, e.endPoint.x),
          y: (e.startPoint.y + e.endPoint.y) / 2,
          len: dx,
        });
      } else if (dx < 0.15 && dy >= 100 && dy <= 3000) {
        vert.push({
          x: (e.startPoint.x + e.endPoint.x) / 2,
          y1: Math.min(e.startPoint.y, e.endPoint.y),
          y2: Math.max(e.startPoint.y, e.endPoint.y),
          len: dy,
        });
      }
    } else if (e.type === 'TEXT' || e.type === 'MTEXT') {
      const txt = cleanText(e.text || e.textString || '');
      const p = e.startPoint || e.insertionPoint || e.location;
      if (txt && p) {
        texts.push({ text: txt, x: p.x, y: p.y, h: e.textHeight || e.height || 5 });
      }
    }
  }

  const laminaTexts = texts.filter((t) => /^(lamina|l[aá]mina)\s*[\dA-Za-z-]+/i.test(t.text));
  const tol = 3.5;
  const candidateFrames: WorldBox2D[] = [];

  for (const lt of laminaTexts) {
    const bot = horiz
      .filter(
        (h) =>
          h.y <= lt.y + 6 &&
          lt.y - h.y <= 50 &&
          lt.x >= h.x1 - 8 &&
          lt.x <= h.x2 + 8
      )
      .sort((a, b) => b.len - a.len || a.y - b.y)[0];
    if (!bot) continue;

    const vMatch = vert
      .filter(
        (v) =>
          (Math.abs(v.x - bot.x1) < tol || Math.abs(v.x - bot.x2) < tol) &&
          v.y1 - tol <= bot.y &&
          v.y2 + tol >= bot.y &&
          v.len <= 320
      )
      .sort((a, b) => Math.abs(a.len - 210) - Math.abs(b.len - 210))[0];

    if (vMatch) {
      candidateFrames.push({ minX: bot.x1, minY: vMatch.y1, maxX: bot.x2, maxY: vMatch.y2 });
    } else {
      const topMatch = horiz
        .filter(
          (t) =>
            t.y >= bot.y + 150 &&
            t.y <= bot.y + 260 &&
            Math.abs(t.x1 - bot.x1) < tol &&
            Math.abs(t.x2 - bot.x2) < tol
        )
        .sort((a, b) => b.y - a.y)[0];
      if (topMatch) {
        candidateFrames.push({ minX: bot.x1, minY: bot.y, maxX: bot.x2, maxY: topMatch.y });
      } else {
        const estH = Math.round(bot.len * (210 / 297));
        candidateFrames.push({ minX: bot.x1, minY: bot.y, maxX: bot.x2, maxY: bot.y + estH });
      }
    }
  }

  // Also reconstruct closed 4-LINE sheet frames directly (catches sheets whose
  // LAMINA text is outside the border, missing, or inside a block).
  for (const bot of horiz) {
    if (bot.len < 180 || bot.len > 450) continue;
    const vm = vert.find(
      (v) =>
        (Math.abs(v.x - bot.x1) < tol || Math.abs(v.x - bot.x2) < tol) &&
        Math.abs(v.y1 - bot.y) < tol &&
        v.len >= 130 &&
        v.len <= 350
    );
    if (!vm) continue;
    const top = horiz.find(
      (t) =>
        Math.abs(t.y - vm.y2) < tol &&
        Math.abs(t.x1 - bot.x1) < tol &&
        Math.abs(t.x2 - bot.x2) < tol
    );
    if (top) {
      candidateFrames.push({ minX: bot.x1, minY: bot.y, maxX: bot.x2, maxY: top.y });
    }
  }

  const area = (b: WorldBox2D) => Math.max(0, b.maxX - b.minX) * Math.max(0, b.maxY - b.minY);
  const sorted = [...candidateFrames].sort((a, b) => area(b) - area(a));
  const uniqueFrames: WorldBox2D[] = [];
  for (const f of sorted) {
    const dup = uniqueFrames.some((u) => {
      if (!(u.minX <= f.maxX && u.maxX >= f.minX && u.minY <= f.maxY && u.maxY >= f.minY)) {
        return false;
      }
      const ix = Math.max(0, Math.min(u.maxX, f.maxX) - Math.max(u.minX, f.minX));
      const iy = Math.max(0, Math.min(u.maxY, f.maxY) - Math.max(u.minY, f.minY));
      const minA = Math.min(area(u), area(f));
      return minA > 0 && (ix * iy) / minA > 0.82;
    });
    if (!dup) uniqueFrames.push(f);
  }

  // Sort top-to-bottom, left-to-right (matching exerciseDetector.ts)
  uniqueFrames.sort((a, b) => {
    const rowDiff = b.maxY - a.maxY;
    const avgH = (a.maxY - a.minY + (b.maxY - b.minY)) / 2;
    if (Math.abs(rowDiff) > avgH * 0.45) return rowDiff;
    return a.minX - b.minX;
  });

  const entries: VisionIndexEntry[] = [];

  for (let idx = 0; idx < uniqueFrames.length; idx++) {
    const frame = uniqueFrames[idx];
    const insideTexts = texts.filter(
      (t) =>
        t.x >= frame.minX - 1 &&
        t.x <= frame.maxX + 1 &&
        t.y >= frame.minY - 1 &&
        t.y <= frame.maxY + 1
    );
    const laminaText = insideTexts.find((t) => /^(lamina|l[aá]mina)\s*\d+/i.test(t.text));
    const titleCandidates = insideTexts
      .filter(
        (t) =>
          t.text.length >= 10 &&
          !/^(lamina|l[aá]mina)\s*\d+$/i.test(t.text) &&
          !/^\d+([.,]\d+)?$/.test(t.text)
      )
      .sort((a, b) => b.h - a.h || b.y - a.y);

    const code = laminaText?.text.toUpperCase() || `LÁMINA ${idx + 1}`;
    const title = titleCandidates[0]?.text || `Ejercicio ${idx + 1}`;

    // Rasterize sheet geometry onto 192x136 white buffer
    const gray = new Uint8Array(VISION_RECT_W * VISION_RECT_H);
    gray.fill(255);

    const bw = Math.max(1, frame.maxX - frame.minX);
    const bh = Math.max(1, frame.maxY - frame.minY);
    const scale = Math.min((VISION_RECT_W - 6) / bw, (VISION_RECT_H - 6) / bh);
    const cx = (frame.minX + frame.maxX) / 2;
    const cy = (frame.minY + frame.maxY) / 2;
    const toX = (wx: number) => VISION_RECT_W / 2 + (wx - cx) * scale;
    const toY = (wy: number) => VISION_RECT_H / 2 - (wy - cy) * scale;

    const innerMinX = frame.minX + bw * 0.03;
    const innerMaxX = frame.maxX - bw * 0.03;
    const innerMinY = frame.minY + bh * 0.08;
    const innerMaxY = frame.maxY - bh * 0.06;
    let geometryCount = 0;
    const normSegs: NormSegment[] = [];
    const pushSeg = (wx1: number, wy1: number, wx2: number, wy2: number) => {
      const nx1 = Math.max(0, Math.min(1, toX(wx1) / VISION_RECT_W));
      const ny1 = Math.max(0, Math.min(1, toY(wy1) / VISION_RECT_H));
      const nx2 = Math.max(0, Math.min(1, toX(wx2) / VISION_RECT_W));
      const ny2 = Math.max(0, Math.min(1, toY(wy2) / VISION_RECT_H));
      const nearLR = (nx1 < 0.04 && nx2 < 0.04) || (nx1 > 0.96 && nx2 > 0.96);
      const nearTB = (ny1 < 0.05 && ny2 < 0.05) || (ny1 > 0.95 && ny2 > 0.95);
      if (nearLR || nearTB) return;
      if (Math.hypot(nx2 - nx1, ny2 - ny1) < 0.025) return;
      normSegs.push([nx1, ny1, nx2, ny2]);
    };

    for (const e of ents) {
      if (e.type === 'LINE' && e.startPoint && e.endPoint) {
        const mx = (e.startPoint.x + e.endPoint.x) / 2;
        const my = (e.startPoint.y + e.endPoint.y) / 2;
        if (mx < frame.minX - 0.1 || mx > frame.maxX + 0.1 || my < frame.minY - 0.1 || my > frame.maxY + 0.1) {
          continue;
        }
        const span = Math.max(
          Math.abs(e.endPoint.x - e.startPoint.x),
          Math.abs(e.endPoint.y - e.startPoint.y)
        );
        if (span <= 115 && mx >= innerMinX && mx <= innerMaxX && my >= innerMinY && my <= innerMaxY) {
          geometryCount++;
        }
        pushSeg(e.startPoint.x, e.startPoint.y, e.endPoint.x, e.endPoint.y);
        drawBresenham(
          gray,
          VISION_RECT_W,
          VISION_RECT_H,
          toX(e.startPoint.x),
          toY(e.startPoint.y),
          toX(e.endPoint.x),
          toY(e.endPoint.y)
        );
      } else if (e.type === 'LWPOLYLINE' && Array.isArray(e.vertices) && e.vertices.length >= 2) {
        const v0 = e.vertices[0];
        if (v0.x < frame.minX - 0.1 || v0.x > frame.maxX + 0.1 || v0.y < frame.minY - 0.1 || v0.y > frame.maxY + 0.1) {
          continue;
        }
        geometryCount++;
        for (let i = 0; i < e.vertices.length - 1; i++) {
          pushSeg(e.vertices[i].x, e.vertices[i].y, e.vertices[i + 1].x, e.vertices[i + 1].y);
          drawBresenham(
            gray,
            VISION_RECT_W,
            VISION_RECT_H,
            toX(e.vertices[i].x),
            toY(e.vertices[i].y),
            toX(e.vertices[i + 1].x),
            toY(e.vertices[i + 1].y)
          );
        }
      } else if (e.type === 'CIRCLE' && e.center && e.radius > 0) {
        const c = e.center;
        if (c.x < frame.minX || c.x > frame.maxX || c.y < frame.minY || c.y > frame.maxY) continue;
        geometryCount++;
        const steps = 24;
        for (let s = 0; s < steps; s++) {
          const a1 = (s / steps) * Math.PI * 2;
          const a2 = ((s + 1) / steps) * Math.PI * 2;
          drawBresenham(
            gray,
            VISION_RECT_W,
            VISION_RECT_H,
            toX(c.x + e.radius * Math.cos(a1)),
            toY(c.y + e.radius * Math.sin(a1)),
            toX(c.x + e.radius * Math.cos(a2)),
            toY(c.y + e.radius * Math.sin(a2))
          );
        }
      } else if (e.type === 'ARC' && e.center && e.radius > 0) {
        const c = e.center;
        if (c.x < frame.minX || c.x > frame.maxX || c.y < frame.minY || c.y > frame.maxY) continue;
        geometryCount++;
        let sweep = (e.endAngle ?? Math.PI * 2) - (e.startAngle ?? 0);
        if (sweep <= 0) sweep += Math.PI * 2;
        const steps = 16;
        for (let s = 0; s < steps; s++) {
          const a1 = (e.startAngle ?? 0) + (sweep * s) / steps;
          const a2 = (e.startAngle ?? 0) + (sweep * (s + 1)) / steps;
          drawBresenham(
            gray,
            VISION_RECT_W,
            VISION_RECT_H,
            toX(c.x + e.radius * Math.cos(a1)),
            toY(c.y + e.radius * Math.sin(a1)),
            toX(c.x + e.radius * Math.cos(a2)),
            toY(c.y + e.radius * Math.sin(a2))
          );
        }
      }
    }

    const allInnerText = insideTexts.map((t) => t.text).join(' ');
    const desc = extractRectifiedDescriptor(gray, VISION_RECT_W, VISION_RECT_H);
    const sortedSegs = [...normSegs]
      .sort((a, b) => Math.hypot(b[2] - b[0], b[3] - b[1]) - Math.hypot(a[2] - a[0], a[3] - a[1]))
      .slice(0, 80);
    const flatSegs: number[] = [];
    for (const s of sortedSegs) {
      flatSegs.push(
        Math.round(s[0] * 255),
        Math.round(s[1] * 255),
        Math.round(s[2] * 255),
        Math.round(s[3] * 255)
      );
    }
    const strokeMap = extractPencilStrokeMap(gray, VISION_RECT_W, VISION_RECT_H);
    const orientVec = computeOrientedEdgeDescriptor(strokeMap, VISION_RECT_W, VISION_RECT_H);
    entries.push({
      id: `sheet-${idx + 1}`,
      index: idx + 1,
      code,
      title,
      isEmptyTemplate: geometryCount < 4,
      geometryCount,
      bounds: frame,
      edgeGrid: quantizeDescriptor(desc.edgeGrid),
      densityGrid: quantizeDescriptor(desc.densityGrid),
      topology: quantizeDescriptor(desc.topology),
      orientGrid: quantizeDescriptor(orientVec),
      segments: flatSegs,
      keywords: extractKeywords(code, `${title} ${allInnerText}`).filter((k) => k.length >= 2),
    });
  }

  const indexData: VisionIndexFile = {
    version: 2,
    dwgFileName: 'OPERATIVIDAD DE LA DESCRIPTIVA - copia.dwg',
    generatedAt: new Date().toISOString(),
    sheetCount: entries.length,
    entries,
  };

  const outPath = path.join(outDir, 'calco-vision-index.json');
  fs.writeFileSync(outPath, JSON.stringify(indexData));
  const sizeKb = Math.round(fs.statSync(outPath).size / 1024);
  console.log(`Generated ${entries.length} vision descriptors at ${outPath} (${sizeKb} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
