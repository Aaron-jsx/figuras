import {
  AcDbDatabase,
  AcDbEntity,
  AcDbLine,
  AcDbMText,
  AcDbPolyline,
  AcDbText,
} from '@mlightcad/data-model';
import type { ExerciseSheet, WorldBox2D } from './types';

interface TextSample {
  text: string;
  x: number;
  y: number;
  height: number;
}

interface HorizSeg {
  x1: number;
  x2: number;
  y: number;
  len: number;
}

interface VertSeg {
  x: number;
  y1: number;
  y2: number;
  len: number;
}

function cleanCadText(raw: string): string {
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\{\\[^;]*;/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%[cdu]/gi, (m) => {
      const code = m.toLowerCase();
      if (code === '%%c') return 'Ø';
      if (code === '%%d') return '°';
      if (code === '%%p') return '±';
      return '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function getBoxArea(box: WorldBox2D): number {
  return Math.max(0, box.maxX - box.minX) * Math.max(0, box.maxY - box.minY);
}

function boxContainsPoint(box: WorldBox2D, x: number, y: number, pad = 1): boolean {
  return (
    x >= box.minX - pad &&
    x <= box.maxX + pad &&
    y >= box.minY - pad &&
    y <= box.maxY + pad
  );
}

function boxesOverlap(a: WorldBox2D, b: WorldBox2D): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

/**
 * Reconstructs exact rectangular sheet frames from 4-LINE borders (used in
 * architectural descriptive geometry DWGs like 297x210 mm A4 sheets) as well
 * as closed LWPOLYLINE borders.
 */
export function detectExerciseSheets(db: AcDbDatabase): ExerciseSheet[] {
  const modelSpace = db.tables.blockTable.modelSpace;
  if (!modelSpace) return [];

  const texts: TextSample[] = [];
  const candidateFrames: WorldBox2D[] = [];
  const horizLines: HorizSeg[] = [];
  const vertLines: VertSeg[] = [];
  const allEntities: Array<{ box: WorldBox2D; isText: boolean; isLongSpan: boolean }> = [];

  const iterator = modelSpace.newIterator();
  for (const entity of iterator as Iterable<AcDbEntity>) {
    const isText = entity instanceof AcDbText || entity instanceof AcDbMText;

    if (entity instanceof AcDbText) {
      const content = cleanCadText(entity.textString || '');
      if (content) {
        const pos = entity.position;
        texts.push({
          text: content,
          x: pos.x,
          y: pos.y,
          height: entity.height || 5,
        });
      }
    } else if (entity instanceof AcDbMText) {
      const content = cleanCadText(entity.contents || '');
      if (content) {
        const pos = entity.location;
        texts.push({
          text: content,
          x: pos.x,
          y: pos.y,
          height: entity.height || 5,
        });
      }
    } else if (entity instanceof AcDbLine) {
      const s = entity.startPoint;
      const e = entity.endPoint;
      const dx = Math.abs(e.x - s.x);
      const dy = Math.abs(e.y - s.y);
      if (dy < 0.15 && dx >= 120 && dx <= 3000) {
        horizLines.push({
          x1: Math.min(s.x, e.x),
          x2: Math.max(s.x, e.x),
          y: (s.y + e.y) / 2,
          len: dx,
        });
      } else if (dx < 0.15 && dy >= 100 && dy <= 3000) {
        vertLines.push({
          x: (s.x + e.x) / 2,
          y1: Math.min(s.y, e.y),
          y2: Math.max(s.y, e.y),
          len: dy,
        });
      }
    } else if (entity instanceof AcDbPolyline) {
      if (entity.numberOfVertices >= 4) {
        const ext = entity.geometricExtents;
        const w = ext.max.x - ext.min.x;
        const h = ext.max.y - ext.min.y;
        if (w >= 120 && h >= 100 && w <= 3000 && h <= 3000) {
          candidateFrames.push({
            minX: ext.min.x,
            minY: ext.min.y,
            maxX: ext.max.x,
            maxY: ext.max.y,
          });
        }
      }
    }

    try {
      const ext = entity.geometricExtents;
      if (ext && Number.isFinite(ext.min.x) && Number.isFinite(ext.max.x)) {
        const ew = ext.max.x - ext.min.x;
        const eh = ext.max.y - ext.min.y;
        allEntities.push({
          box: {
            minX: ext.min.x,
            minY: ext.min.y,
            maxX: ext.max.x,
            maxY: ext.max.y,
          },
          isText,
          isLongSpan: ew > 115 || eh > 95,
        });
      }
    } catch {
      // Ignore entities without extents
    }
  }

  // Reconstruct exact LINE-based rectangles anchored by LAMINA texts
  const laminaTexts = texts.filter((t) => /^(lamina|lámina)\s*[\dA-Za-z-]+/i.test(t.text));
  const tol = 3.5;

  for (const lt of laminaTexts) {
    // Find bottom (or enclosing) horizontal border line near this LAMINA label
    const bottomCandidates = horizLines
      .filter(
        (h) =>
          h.y <= lt.y + 6 &&
          lt.y - h.y <= 50 &&
          lt.x >= h.x1 - 8 &&
          lt.x <= h.x2 + 8
      )
      .sort((a, b) => b.len - a.len || a.y - b.y);

    const bot = bottomCandidates[0];
    if (!bot) continue;

    // Find matching vertical border line at left or right edge (preferring ~210 height)
    const vMatch = vertLines
      .filter(
        (v) =>
          (Math.abs(v.x - bot.x1) < tol || Math.abs(v.x - bot.x2) < tol) &&
          v.y1 - tol <= bot.y &&
          v.y2 + tol >= bot.y &&
          v.len <= 320
      )
      .sort((a, b) => Math.abs(a.len - 210) - Math.abs(b.len - 210))[0];

    if (vMatch) {
      candidateFrames.push({
        minX: bot.x1,
        minY: vMatch.y1,
        maxX: bot.x2,
        maxY: vMatch.y2,
      });
    } else {
      // Check if there is a top horizontal border line within normal sheet height (150..260)
      const topMatch = horizLines
        .filter(
          (t) =>
            t.y >= bot.y + 150 &&
            t.y <= bot.y + 260 &&
            Math.abs(t.x1 - bot.x1) < tol &&
            Math.abs(t.x2 - bot.x2) < tol
        )
        .sort((a, b) => b.y - a.y)[0];

      if (topMatch) {
        candidateFrames.push({
          minX: bot.x1,
          minY: bot.y,
          maxX: bot.x2,
          maxY: topMatch.y,
        });
      } else {
        // Exact aspect fallback based on standard 297x210 proportion of bot.len
        const estH = Math.round(bot.len * (210 / 297));
        candidateFrames.push({
          minX: bot.x1,
          minY: bot.y,
          maxX: bot.x2,
          maxY: bot.y + estH,
        });
      }
    }
  }

  // Also reconstruct closed 4-LINE sheet frames directly (catches sheets whose
  // LAMINA text is outside the border, missing, or inside a block).
  for (const bot of horizLines) {
    if (bot.len < 180 || bot.len > 450) continue;
    const vm = vertLines.find(
      (v) =>
        (Math.abs(v.x - bot.x1) < tol || Math.abs(v.x - bot.x2) < tol) &&
        Math.abs(v.y1 - bot.y) < tol &&
        v.len >= 130 &&
        v.len <= 350
    );
    if (!vm) continue;
    const top = horizLines.find(
      (t) =>
        Math.abs(t.y - vm.y2) < tol &&
        Math.abs(t.x1 - bot.x1) < tol &&
        Math.abs(t.x2 - bot.x2) < tol
    );
    if (top) {
      candidateFrames.push({
        minX: bot.x1,
        minY: bot.y,
        maxX: bot.x2,
        maxY: top.y,
      });
    }
  }

  // Deduplicate nested/overlapping frames (always keep outermost sheet border)
  const sortedFrames = [...candidateFrames].sort((a, b) => getBoxArea(b) - getBoxArea(a));
  const uniqueFrames: WorldBox2D[] = [];
  for (const frame of sortedFrames) {
    const isDuplicate = uniqueFrames.some((existing) => {
      if (!boxesOverlap(existing, frame)) return false;
      const ix = Math.max(
        0,
        Math.min(existing.maxX, frame.maxX) - Math.max(existing.minX, frame.minX)
      );
      const iy = Math.max(
        0,
        Math.min(existing.maxY, frame.maxY) - Math.max(existing.minY, frame.minY)
      );
      const overlapArea = ix * iy;
      const minArea = Math.min(getBoxArea(existing), getBoxArea(frame));
      return minArea > 0 && overlapArea / minArea > 0.82;
    });
    if (!isDuplicate) {
      uniqueFrames.push(frame);
    }
  }

  if (uniqueFrames.length > 0) {
    const sheets: ExerciseSheet[] = uniqueFrames.map((frame, idx) => {
      const insideTexts = texts.filter((t) => boxContainsPoint(frame, t.x, t.y, 1));
      const laminaText = insideTexts.find((t) => /^(lamina|lámina)\s*\d+/i.test(t.text));
      const titleCandidates = insideTexts
        .filter(
          (t) =>
            t.text.length >= 10 &&
            !/^(lamina|lámina)\s*\d+/i.test(t.text) &&
            !/^\d+([.,]\d+)?$/.test(t.text)
        )
        .sort((a, b) => b.height - a.height || b.y - a.y);

      const code = laminaText?.text.toUpperCase() || `LÁMINA ${idx + 1}`;
      const title = titleCandidates[0]?.text || `Ejercicio ${idx + 1}`;
      const subtitle = titleCandidates[1]?.text;

      let entityCount = 0;
      let geometryCount = 0;
      const fw = frame.maxX - frame.minX;
      const fh = frame.maxY - frame.minY;
      const innerMinX = frame.minX + fw * 0.03;
      const innerMaxX = frame.maxX - fw * 0.03;
      const innerMinY = frame.minY + fh * 0.08;
      const innerMaxY = frame.maxY - fh * 0.06;

      for (const item of allEntities) {
        if (boxesOverlap(frame, item.box)) {
          entityCount++;
          const cx = (item.box.minX + item.box.maxX) / 2;
          const cy = (item.box.minY + item.box.maxY) / 2;
          if (
            !item.isText &&
            !item.isLongSpan &&
            cx >= innerMinX &&
            cx <= innerMaxX &&
            cy >= innerMinY &&
            cy <= innerMaxY
          ) {
            geometryCount++;
          }
        }
      }

      return {
        id: `sheet-${idx + 1}`,
        index: idx + 1,
        code,
        title,
        subtitle,
        bounds: frame,
        entityCount,
        geometryCount,
        isEmptyTemplate: geometryCount < 4,
      };
    });

    // Sort top-to-bottom (row-grouped), then left-to-right
    sheets.sort((a, b) => {
      const rowDiff = b.bounds.maxY - a.bounds.maxY;
      const avgH =
        (a.bounds.maxY - a.bounds.minY + (b.bounds.maxY - b.bounds.minY)) / 2;
      if (Math.abs(rowDiff) > avgH * 0.45) {
        return rowDiff;
      }
      return a.bounds.minX - b.bounds.minX;
    });

    return sheets.map((s, idx) => ({
      ...s,
      index: idx + 1,
      id: `sheet-${idx + 1}`,
    }));
  }

  return [];
}
