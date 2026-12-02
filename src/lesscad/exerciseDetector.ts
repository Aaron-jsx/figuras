import { AcDbDatabase, AcDbEntity, AcDbMText, AcDbPolyline, AcDbText } from '@mlightcad/data-model';
import type { ExerciseSheet, WorldBox2D } from './types';

interface TextSample {
  text: string;
  x: number;
  y: number;
  height: number;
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

function boxContainsPoint(box: WorldBox2D, x: number, y: number, pad = 2): boolean {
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
 * Detects individual architectural/descriptive geometry exercise sheets (Láminas)
 * inside Model Space by combining closed sheet frames (LWPOLYLINE) with nearby
 * sheet title texts (`LAMINA ...`, `VISTAS ...`, `EL CUBO ...`, etc.).
 */
export function detectExerciseSheets(db: AcDbDatabase): ExerciseSheet[] {
  const modelSpace = db.tables.blockTable.modelSpace;
  if (!modelSpace) return [];

  const texts: TextSample[] = [];
  const candidateFrames: WorldBox2D[] = [];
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
    } else if (entity instanceof AcDbPolyline) {
      if (entity.numberOfVertices >= 4) {
        const ext = entity.geometricExtents;
        const w = ext.max.x - ext.min.x;
        const h = ext.max.y - ext.min.y;
        // Sheet borders in architectural descriptive geometry drawings are typically 150..1200 units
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
          isLongSpan: ew > 115 && eh > 95,
        });
      }
    } catch {
      // Some entities might not expose geometricExtents
    }
  }

  // Deduplicate nested/overlapping frames (keep outer sheet border)
  const sortedFrames = [...candidateFrames].sort((a, b) => getBoxArea(b) - getBoxArea(a));
  const uniqueFrames: WorldBox2D[] = [];
  for (const frame of sortedFrames) {
    const isDuplicate = uniqueFrames.some((existing) => {
      if (!boxesOverlap(existing, frame)) return false;
      const ix = Math.max(0, Math.min(existing.maxX, frame.maxX) - Math.max(existing.minX, frame.minX));
      const iy = Math.max(0, Math.min(existing.maxY, frame.maxY) - Math.max(existing.minY, frame.minY));
      const overlapArea = ix * iy;
      const minArea = Math.min(getBoxArea(existing), getBoxArea(frame));
      return minArea > 0 && overlapArea / minArea > 0.72;
    });
    if (!isDuplicate) {
      uniqueFrames.push(frame);
    }
  }

  // If frames were found, enrich each with its sheet label & title
  if (uniqueFrames.length > 0) {
    const sheets: ExerciseSheet[] = uniqueFrames.map((frame, idx) => {
      const insideTexts = texts.filter((t) => boxContainsPoint(frame, t.x, t.y, 12));
      const laminaText = insideTexts.find((t) => /^(lamina|lámina)\s*\d+/i.test(t.text));
      const titleCandidates = insideTexts
        .filter(
          (t) =>
            t.text.length >= 10 &&
            !/^(lamina|lámina)\s*\d+$/i.test(t.text) &&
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
      // Inner safe margin (excludes outer border rectangles & bottom-right LAMINA label box)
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
      const avgH = (a.bounds.maxY - a.bounds.minY + (b.bounds.maxY - b.bounds.minY)) / 2;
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

  // Fallback: cluster around LAMINA texts if no closed polylines matched
  const laminaTexts = texts.filter((t) => /^(lamina|lámina)\s*\d+/i.test(t.text));
  if (laminaTexts.length > 0) {
    const sheets: ExerciseSheet[] = laminaTexts.map((lt, idx) => {
      const box: WorldBox2D = {
        minX: lt.x - 240,
        minY: lt.y - 40,
        maxX: lt.x + 80,
        maxY: lt.y + 220,
      };
      const nearby = texts.filter(
        (t) =>
          t !== lt &&
          boxContainsPoint(box, t.x, t.y, 10) &&
          t.text.length >= 10
      );
      nearby.sort((a, b) => b.height - a.height || b.y - a.y);

      return {
        id: `sheet-${idx + 1}`,
        index: idx + 1,
        code: lt.text.toUpperCase(),
        title: nearby[0]?.text || `Ejercicio ${idx + 1}`,
        subtitle: nearby[1]?.text,
        bounds: box,
        entityCount: 0,
      };
    });

    sheets.sort((a, b) => {
      const rowDiff = b.bounds.maxY - a.bounds.maxY;
      if (Math.abs(rowDiff) > 150) return rowDiff;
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
