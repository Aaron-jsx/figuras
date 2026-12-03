import fs from 'node:fs';
import path from 'node:path';
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import type {
  CalcoCategory,
  CalcoDrawable,
  CalcoSceneData,
} from '../src/lesscad/calcoModel';
import type { ExerciseSheet, WorldBox2D } from '../src/lesscad/types';

const ACI_HEX: Record<number, string> = {
  1: '#DC2626', // Red
  2: '#D97706', // Yellow/Amber
  3: '#059669', // Green
  4: '#0891B2', // Cyan
  5: '#2563EB', // Blue
  6: '#9333EA', // Magenta
  7: '#111827', // Black/White
  8: '#64748B', // Dark gray
  9: '#94A3B8', // Light gray
};

function aciToHex(aci?: number): string {
  if (!aci || aci === 256 || aci === 0) return '#111827';
  return ACI_HEX[aci] ?? '#1E293B';
}

function classifyEntity(
  layerName: string,
  isText: boolean,
  isBorder: boolean,
  colorHex: string
): CalcoCategory {
  if (isBorder) return 'marco';
  if (isText) return 'textos';
  const low = layerName.toLowerCase();
  if (low.includes('cota') || low.includes('dim')) return 'cotas';
  if (low.includes('aux') || low.includes('proy') || low.includes('cons')) return 'auxiliar';
  if (low.includes('visib') || colorHex === '#DC2626') return 'visibilidad';
  if (colorHex === '#64748B' || colorHex === '#94A3B8') return 'auxiliar';
  return 'principal';
}

function cleanText(raw: string): string {
  return raw
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/\\P/g, ' ')
    .replace(/[{}]/g, '')
    .trim();
}

function clipLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: WorldBox2D
): [number, number, number, number] | null {
  const INSIDE = 0,
    LEFT = 1,
    RIGHT = 2,
    BOTTOM = 4,
    TOP = 8;
  const code = (x: number, y: number) => {
    let c = INSIDE;
    if (x < box.minX) c |= LEFT;
    else if (x > box.maxX) c |= RIGHT;
    if (y < box.minY) c |= BOTTOM;
    else if (y > box.maxY) c |= TOP;
    return c;
  };
  let c1 = code(x1, y1);
  let c2 = code(x2, y2);
  let ax = x1,
    ay = y1,
    bx = x2,
    by = y2;
  for (let i = 0; i < 12; i++) {
    if (!(c1 | c2)) return [ax, ay, bx, by];
    if (c1 & c2) return null;
    const out = c1 ? c1 : c2;
    let x = 0,
      y = 0;
    if (out & TOP) {
      x = ax + ((bx - ax) * (box.maxY - ay)) / (by - ay || 1e-9);
      y = box.maxY;
    } else if (out & BOTTOM) {
      x = ax + ((bx - ax) * (box.minY - ay)) / (by - ay || 1e-9);
      y = box.minY;
    } else if (out & RIGHT) {
      y = ay + ((by - ay) * (box.maxX - ax)) / (bx - ax || 1e-9);
      x = box.maxX;
    } else {
      y = ay + ((by - ay) * (box.minX - ax)) / (bx - ax || 1e-9);
      x = box.minX;
    }
    if (out === c1) {
      ax = x;
      ay = y;
      c1 = code(ax, ay);
    } else {
      bx = x;
      by = y;
      c2 = code(bx, by);
    }
  }
  return null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

async function main() {
  const dwgPath = path.resolve('public/dwg/OPERATIVIDAD DE LA DESCRIPTIVA - copia.dwg');
  const idxPath = path.resolve('public/vision/calco-vision-index.json');
  const outDir = path.resolve('public/sheets');
  const dataDir = path.join(outDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const idxRaw = JSON.parse(fs.readFileSync(idxPath, 'utf8')) as {
    entries: Array<{
      id: string;
      index: number;
      code: string;
      title: string;
      isEmptyTemplate: boolean;
      geometryCount: number;
      bounds: WorldBox2D;
    }>;
  };

  const libredwg = await LibreDwg.create();
  const buf = fs.readFileSync(dwgPath);
  const dwg = libredwg.dwg_read_data(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    Dwg_File_Type.DWG
  );
  if (!dwg) throw new Error('Failed to open DWG');
  const db = libredwg.convert(dwg) as {
    entities?: Array<Record<string, any>>;
  };
  libredwg.dwg_free(dwg);
  const ents = db.entities ?? [];

  const manifestSheets: ExerciseSheet[] = [];

  for (const entry of idxRaw.entries) {
    const b = entry.bounds;
    const bw = Math.max(1, b.maxX - b.minX);
    const bh = Math.max(1, b.maxY - b.minY);
    const clipBox: WorldBox2D = {
      minX: b.minX - 0.5,
      minY: b.minY - 0.5,
      maxX: b.maxX + 0.5,
      maxY: b.maxY + 0.5,
    };

    const drawables: CalcoDrawable[] = [];
    const layerCounts = new Map<string, number>();
    const categoryCounts: Record<CalcoCategory, number> = {
      principal: 0,
      auxiliar: 0,
      visibilidad: 0,
      cotas: 0,
      textos: 0,
      marco: 0,
    };
    let gMinX = Infinity,
      gMinY = Infinity,
      gMaxX = -Infinity,
      gMaxY = -Infinity;

    const addDrawable = (d: CalcoDrawable, isGeom: boolean) => {
      drawables.push(d);
      layerCounts.set(d.layer, (layerCounts.get(d.layer) ?? 0) + 1);
      categoryCounts[d.category]++;
      if (isGeom) {
        if (d.kind === 'line') {
          gMinX = Math.min(gMinX, d.x1, d.x2);
          gMaxX = Math.max(gMaxX, d.x1, d.x2);
          gMinY = Math.min(gMinY, d.y1, d.y2);
          gMaxY = Math.max(gMaxY, d.y1, d.y2);
        } else if (d.kind === 'circle') {
          gMinX = Math.min(gMinX, d.cx - d.r);
          gMaxX = Math.max(gMaxX, d.cx + d.r);
          gMinY = Math.min(gMinY, d.cy - d.r);
          gMaxY = Math.max(gMaxY, d.cy + d.r);
        } else if (d.kind === 'polyline') {
          for (const p of d.points) {
            gMinX = Math.min(gMinX, p.x);
            gMaxX = Math.max(gMaxX, p.x);
            gMinY = Math.min(gMinY, p.y);
            gMaxY = Math.max(gMaxY, p.y);
          }
        }
      }
    };

    for (const e of ents) {
      const layer = String(e.layer || '0');
      const color = aciToHex(e.colorIndex ?? e.color);

      if (e.type === 'LINE' && e.startPoint && e.endPoint) {
        const clipped = clipLine(
          e.startPoint.x,
          e.startPoint.y,
          e.endPoint.x,
          e.endPoint.y,
          clipBox
        );
        if (!clipped) continue;
        const [x1, y1, x2, y2] = clipped;
        const nearBorder =
          (Math.abs(x1 - b.minX) < 3 && Math.abs(x2 - b.minX) < 3) ||
          (Math.abs(x1 - b.maxX) < 3 && Math.abs(x2 - b.maxX) < 3) ||
          (Math.abs(y1 - b.minY) < 3 && Math.abs(y2 - b.minY) < 3) ||
          (Math.abs(y1 - b.maxY) < 3 && Math.abs(y2 - b.maxY) < 3);
        const cat = classifyEntity(layer, false, nearBorder, color);
        addDrawable(
          {
            kind: 'line',
            x1: r2(x1),
            y1: r2(y1),
            x2: r2(x2),
            y2: r2(y2),
            category: cat,
            layer,
            color,
          },
          !nearBorder
        );
      } else if (e.type === 'LWPOLYLINE' && Array.isArray(e.vertices) && e.vertices.length >= 2) {
        const v0 = e.vertices[0];
        if (
          v0.x < clipBox.minX ||
          v0.x > clipBox.maxX ||
          v0.y < clipBox.minY ||
          v0.y > clipBox.maxY
        ) {
          continue;
        }
        const pts = e.vertices.map((v: any) => ({ x: r2(v.x), y: r2(v.y) }));
        const cat = classifyEntity(layer, false, false, color);
        addDrawable(
          {
            kind: 'polyline',
            points: pts,
            closed: Boolean(e.flag && (e.flag & 1) === 1),
            category: cat,
            layer,
            color,
          },
          true
        );
      } else if (e.type === 'CIRCLE' && e.center && e.radius > 0) {
        if (
          e.center.x < clipBox.minX ||
          e.center.x > clipBox.maxX ||
          e.center.y < clipBox.minY ||
          e.center.y > clipBox.maxY
        ) {
          continue;
        }
        const cat = classifyEntity(layer, false, false, color);
        addDrawable(
          {
            kind: 'circle',
            cx: r2(e.center.x),
            cy: r2(e.center.y),
            r: r2(e.radius),
            category: cat,
            layer,
            color,
          },
          true
        );
      } else if (e.type === 'ARC' && e.center && e.radius > 0) {
        if (
          e.center.x < clipBox.minX ||
          e.center.x > clipBox.maxX ||
          e.center.y < clipBox.minY ||
          e.center.y > clipBox.maxY
        ) {
          continue;
        }
        const cat = classifyEntity(layer, false, false, color);
        addDrawable(
          {
            kind: 'arc',
            cx: r2(e.center.x),
            cy: r2(e.center.y),
            r: r2(e.radius),
            startAngle: r2(e.startAngle ?? 0),
            endAngle: r2(e.endAngle ?? Math.PI * 2),
            category: cat,
            layer,
            color,
          },
          true
        );
      } else if ((e.type === 'TEXT' || e.type === 'MTEXT') && (e.startPoint || e.insertionPoint || e.location)) {
        const p = e.startPoint || e.insertionPoint || e.location;
        if (p.x < clipBox.minX || p.x > clipBox.maxX || p.y < clipBox.minY || p.y > clipBox.maxY) {
          continue;
        }
        const txt = cleanText(String(e.text || e.contents || ''));
        if (!txt) continue;
        addDrawable(
          {
            kind: 'text',
            x: r2(p.x),
            y: r2(p.y),
            height: r2(e.textHeight || e.height || 3.5),
            rotation: r2(e.rotation || 0),
            text: txt,
            category: 'textos',
            layer,
            color,
          },
          false
        );
      }
    }

    const geometryBounds: WorldBox2D =
      Number.isFinite(gMinX) && Number.isFinite(gMaxX)
        ? { minX: r2(gMinX), minY: r2(gMinY), maxX: r2(gMaxX), maxY: r2(gMaxY) }
        : {
            minX: r2(b.minX + bw * 0.05),
            minY: r2(b.minY + bh * 0.08),
            maxX: r2(b.maxX - bw * 0.05),
            maxY: r2(b.maxY - bh * 0.06),
          };

    const scene: CalcoSceneData = {
      id: entry.id,
      title: `${entry.code} · ${entry.title}`,
      bounds: b,
      geometryBounds,
      drawables,
      insunits: 4,
      categoryCounts,
      layers: Array.from(layerCounts.entries()).map(([name, count]) => ({ name, count })),
      extractTimeMs: 1,
    };

    fs.writeFileSync(path.join(dataDir, `${entry.id}.json`), JSON.stringify(scene));

    manifestSheets.push({
      id: entry.id,
      index: entry.index,
      code: entry.code,
      title: entry.title,
      bounds: b,
      entityCount: drawables.length,
      geometryCount: entry.geometryCount,
      isEmptyTemplate: entry.isEmptyTemplate,
    });
  }

  const manifest = {
    version: 1,
    dwgFileName: 'OPERATIVIDAD DE LA DESCRIPTIVA - copia.dwg',
    generatedAt: new Date().toISOString(),
    sheetCount: manifestSheets.length,
    totalEntities: ents.length,
    sheets: manifestSheets,
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest));
  const manifestKb = Math.round(fs.statSync(path.join(outDir, 'manifest.json')).size / 1024);
  console.log(
    `Preprocessed ${manifestSheets.length} independent sheets into public/sheets/ (manifest: ${manifestKb} KB)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
