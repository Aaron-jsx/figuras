import { acexPdfCreateGlyphProvider } from '@mlightcad/cad-pdf-core';
import { AcDbDatabase } from '@mlightcad/data-model';
import { type AcPdfExportOptions, exportDatabaseToPdf } from '@mlightcad/pdf-renderer';
import { degrees, PDFDocument, PageSizes, rgb, StandardFonts } from 'pdf-lib';
import { extractCalcoScene } from './calcoModel';
import type { MeasurementRecord } from './measurements';
import type {
  CadLayoutInfo,
  ExerciseSheet,
  PdfExportConfig,
  PdfOrientation,
  PdfPaperSize,
  PdfScalePreset,
  WorldBox2D,
} from './types';

const MM_TO_PT = 72 / 25.4;

const PAPER_MM: Record<Exclude<PdfPaperSize, 'extents'>, { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  A3: { w: 297, h: 420 },
  A2: { w: 420, h: 594 },
  A1: { w: 594, h: 841 },
  A0: { w: 841, h: 1189 },
};

const SCALE_FACTORS: Record<Exclude<PdfScalePreset, 'fit'>, number> = {
  '1:1': 1,
  '1:2': 0.5,
  '1:5': 0.2,
  '1:10': 0.1,
  '1:20': 0.05,
  '1:50': 0.02,
  '1:100': 0.01,
  '1:200': 0.005,
};

function resolvePaperMm(
  paperSize: PdfPaperSize,
  orientation: PdfOrientation,
  box?: WorldBox2D | null
): { widthMm: number; heightMm: number } | 'extents' {
  if (paperSize === 'extents') return 'extents';
  const base = PAPER_MM[paperSize];
  let landscape = orientation === 'landscape';
  if (orientation === 'auto') {
    if (box) {
      landscape = box.maxX - box.minX >= box.maxY - box.minY;
    } else {
      landscape = true;
    }
  }
  return landscape
    ? { widthMm: Math.max(base.w, base.h), heightMm: Math.min(base.w, base.h) }
    : { widthMm: Math.min(base.w, base.h), heightMm: Math.max(base.w, base.h) };
}

function getScaleAdjustmentFitBox(
  box: WorldBox2D,
  paper: { widthMm: number; heightMm: number } | 'extents',
  marginMm: number,
  scalePreset: PdfScalePreset
): WorldBox2D {
  if (scalePreset === 'fit' || paper === 'extents') {
    return box;
  }
  const factor = SCALE_FACTORS[scalePreset];
  const printableW = Math.max(20, paper.widthMm - marginMm * 2);
  const printableH = Math.max(20, paper.heightMm - marginMm * 2);

  // Target world span so that (worldSpan * factor === printableMm)
  const targetWorldW = printableW / factor;
  const targetWorldH = printableH / factor;

  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;

  return {
    minX: cx - targetWorldW / 2,
    minY: cy - targetWorldH / 2,
    maxX: cx + targetWorldW / 2,
    maxY: cy + targetWorldH / 2,
  };
}

function createBasePdfOptions(
  db: AcDbDatabase,
  config: PdfExportConfig,
  title: string
): AcPdfExportOptions {
  return {
    title,
    ltscale: db.ltscale,
    celtscale: db.celtscale,
    showLineWeight: !!db.lwdisplay,
    background: 'none',
    colorMode: config.colorMode,
    textMode: 'vector',
    glyphProvider: acexPdfCreateGlyphProvider(),
    marginMm: config.marginMm,
    includeHiddenLayers: false,
  };
}

async function mergePdfPages(byteChunks: Uint8Array[], title: string): Promise<Uint8Array> {
  if (byteChunks.length === 1) {
    return byteChunks[0];
  }
  const merged = await PDFDocument.create();
  merged.setTitle(title);
  merged.setProducer('LessCAD Vector PDF Engine');
  merged.setCreator('LessCAD');

  for (const chunk of byteChunks) {
    const src = await PDFDocument.load(chunk);
    const copied = await merged.copyPages(src, src.getPageIndices());
    for (const page of copied) {
      merged.addPage(page);
    }
  }
  return merged.save({ useObjectStreams: true });
}

export async function generateVectorPdf(
  db: AcDbDatabase,
  config: PdfExportConfig,
  exercises: ExerciseSheet[],
  layouts: CadLayoutInfo[],
  title: string,
  onProgress?: (pct: number, label: string) => void,
  measurements: MeasurementRecord[] = []
): Promise<Uint8Array> {
  const baseOpts = createBasePdfOptions(db, config, title);
  const modelBtrId = db.tables.blockTable.modelSpace.objectId;

  // 1. Selected region in Model Space
  if (config.scope === 'region' && config.regionBox) {
    onProgress?.(25, 'Renderizando región seleccionada en PDF vectorial…');
    const paper = resolvePaperMm(config.paperSize, config.orientation, config.regionBox);
    const fitBox = getScaleAdjustmentFitBox(
      config.regionBox,
      paper,
      config.marginMm,
      config.scalePreset
    );
    const bytes = await exportDatabaseToPdf(db, {
      ...baseOpts,
      blockId: modelBtrId,
      paper,
      fit: 'current',
      fitBox: {
        min: { x: fitBox.minX, y: fitBox.minY },
        max: { x: fitBox.maxX, y: fitBox.maxY },
      },
    });
    onProgress?.(100, 'PDF listo');
    return bytes;
  }

function hexToPdfRgb(hex?: string) {
  if (!hex || !hex.startsWith('#') || (hex.length !== 7 && hex.length !== 4)) {
    return rgb(0.07, 0.09, 0.15);
  }
  const full =
    hex.length === 4
      ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
      : hex;
  const r = Number.parseInt(full.slice(1, 3), 16) / 255;
  const g = Number.parseInt(full.slice(3, 5), 16) / 255;
  const b = Number.parseInt(full.slice(5, 7), 16) / 255;
  // Avoid invisible pure white on white paper
  if (r > 0.92 && g > 0.92 && b > 0.92) return rgb(0.07, 0.09, 0.15);
  return rgb(r, g, b);
}

function sanitizePdfText(raw: string): string {
  // Standard Helvetica WinAnsi supports Latin-1; replace rare symbols cleanly
  return raw.replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

  // 2. Individual exercises (100% independent vector pages from each sheet's own geometry)
  if (config.scope === 'exercises') {
    const chosen = exercises.filter((ex) => config.selectedExerciseIds.includes(ex.id));
    if (chosen.length === 0) {
      throw new Error('Selecciona al menos un ejercicio o lámina para exportar.');
    }

    const pdfDoc = await PDFDocument.create();
    pdfDoc.setTitle(title);
    pdfDoc.setProducer('LessCAD Independent Vector PDF Engine');
    pdfDoc.setCreator('LessCAD');
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

    for (let i = 0; i < chosen.length; i++) {
      const ex = chosen[i];
      onProgress?.(
        Math.round(10 + ((i + 0.5) / chosen.length) * 85),
        `Generando página vectorial ${i + 1}/${chosen.length}: ${ex.code}…`
      );

      const scene = extractCalcoScene(db, `${ex.code} · ${ex.title}`, ex.bounds, ex.id);
      const bw = Math.max(1, ex.bounds.maxX - ex.bounds.minX);
      const bh = Math.max(1, ex.bounds.maxY - ex.bounds.minY);

      const paper = resolvePaperMm(config.paperSize, config.orientation, ex.bounds);
      const pageWmm = paper === 'extents' ? bw + config.marginMm * 2 : paper.widthMm;
      const pageHmm = paper === 'extents' ? bh + config.marginMm * 2 : paper.heightMm;

      const pageW = pageWmm * MM_TO_PT;
      const pageH = pageHmm * MM_TO_PT;
      const page = pdfDoc.addPage([pageW, pageH]);

      const marginPt = config.marginMm * MM_TO_PT;
      const availW = Math.max(20, pageW - marginPt * 2);
      const availH = Math.max(20, pageH - marginPt * 2);

      const ptPerUnit =
        config.scalePreset === 'fit' || paper === 'extents'
          ? Math.min(availW / bw, availH / bh)
          : SCALE_FACTORS[config.scalePreset] * MM_TO_PT;

      const worldCx = (ex.bounds.minX + ex.bounds.maxX) / 2;
      const worldCy = (ex.bounds.minY + ex.bounds.maxY) / 2;
      const toX = (wx: number) => pageW / 2 + (wx - worldCx) * ptPerUnit;
      const toY = (wy: number) => pageH / 2 + (wy - worldCy) * ptPerUnit;

      const mono = config.colorMode === 'monochrome';
      const black = rgb(0, 0, 0);

      for (const d of scene.drawables) {
        const strokeColor = mono ? black : hexToPdfRgb(d.color);
        const thickness = d.category === 'auxiliar' ? 0.35 : 0.65;

        if (d.kind === 'line') {
          page.drawLine({
            start: { x: toX(d.x1), y: toY(d.y1) },
            end: { x: toX(d.x2), y: toY(d.y2) },
            thickness,
            color: strokeColor,
          });
        } else if (d.kind === 'polyline' && d.points.length >= 2) {
          const count = d.closed ? d.points.length : d.points.length - 1;
          for (let j = 0; j < count; j++) {
            const p1 = d.points[j];
            const p2 = d.points[(j + 1) % d.points.length];
            page.drawLine({
              start: { x: toX(p1.x), y: toY(p1.y) },
              end: { x: toX(p2.x), y: toY(p2.y) },
              thickness,
              color: strokeColor,
            });
          }
        } else if (d.kind === 'circle' && d.r > 0) {
          page.drawCircle({
            x: toX(d.cx),
            y: toY(d.cy),
            size: d.r * ptPerUnit,
            borderColor: strokeColor,
            borderWidth: thickness,
          });
        } else if (d.kind === 'arc' && d.r > 0) {
          let sweep = d.endAngle - d.startAngle;
          if (sweep <= 0) sweep += Math.PI * 2;
          const steps = Math.max(8, Math.min(48, Math.ceil((sweep / (Math.PI * 2)) * 36)));
          for (let s = 0; s < steps; s++) {
            const a1 = d.startAngle + (sweep * s) / steps;
            const a2 = d.startAngle + (sweep * (s + 1)) / steps;
            page.drawLine({
              start: { x: toX(d.cx + d.r * Math.cos(a1)), y: toY(d.cy + d.r * Math.sin(a1)) },
              end: { x: toX(d.cx + d.r * Math.cos(a2)), y: toY(d.cy + d.r * Math.sin(a2)) },
              thickness,
              color: strokeColor,
            });
          }
        } else if (d.kind === 'ellipse') {
          let sweep = d.endAngle - d.startAngle;
          if (sweep <= 0) sweep += Math.PI * 2;
          const steps = Math.max(12, Math.min(48, Math.ceil((sweep / (Math.PI * 2)) * 36)));
          const cosR = Math.cos(d.rotation);
          const sinR = Math.sin(d.rotation);
          const ptAt = (a: number) => {
            const lx = d.rx * Math.cos(a);
            const ly = d.ry * Math.sin(a);
            return {
              x: toX(d.cx + lx * cosR - ly * sinR),
              y: toY(d.cy + lx * sinR + ly * cosR),
            };
          };
          for (let s = 0; s < steps; s++) {
            const a1 = d.startAngle + (sweep * s) / steps;
            const a2 = d.startAngle + (sweep * (s + 1)) / steps;
            page.drawLine({
              start: ptAt(a1),
              end: ptAt(a2),
              thickness,
              color: strokeColor,
            });
          }
        } else if (d.kind === 'text' && d.text) {
          const fontSize = Math.max(3.5, Math.min(48, d.height * ptPerUnit));
          page.drawText(sanitizePdfText(d.text), {
            x: toX(d.x),
            y: toY(d.y),
            size: fontSize,
            font,
            color: strokeColor,
            rotate: d.rotation ? degrees((d.rotation * 180) / Math.PI) : undefined,
          });
        }
      }

      if (config.includeTitleBlockMeta) {
        page.drawText(sanitizePdfText(`${ex.code} · ${ex.title}`), {
          x: marginPt,
          y: Math.max(8, marginPt * 0.4),
          size: 7.5,
          font,
          color: rgb(0.35, 0.38, 0.45),
        });
      }
    }

    onProgress?.(100, 'PDF listo');
    return pdfDoc.save({ useObjectStreams: true });
  }

  // 3. Original layouts (Presentaciones)
  if (config.scope === 'layouts') {
    const chosen = layouts.filter((l) => config.selectedLayoutIds.includes(l.id));
    if (chosen.length === 0) {
      onProgress?.(25, 'Exportando todas las presentaciones…');
      const bytes = await exportDatabaseToPdf(db, {
        ...baseOpts,
        layouts: 'all',
        exportEmptyLayouts: false,
        paper: resolvePaperMm(config.paperSize, config.orientation, null),
      });
      onProgress?.(100, 'PDF listo');
      return bytes;
    }

    const pages: Uint8Array[] = [];
    for (let i = 0; i < chosen.length; i++) {
      const lay = chosen[i];
      onProgress?.(
        Math.round(10 + ((i + 0.5) / chosen.length) * 80),
        `Exportando ${lay.name} (${i + 1}/${chosen.length})…`
      );
      const paper = resolvePaperMm(config.paperSize, config.orientation, null);
      const pageBytes = await exportDatabaseToPdf(db, {
        ...baseOpts,
        blockId: lay.blockTableRecordId,
        paper,
        fit: 'extents',
      });
      pages.push(pageBytes);
    }
    onProgress?.(95, 'Ensamblando presentaciones…');
    const merged = await mergePdfPages(pages, title);
    onProgress?.(100, 'PDF listo');
    return merged;
  }

  // 4. Full Model Space drawing
  onProgress?.(30, 'Renderizando plano completo en PDF vectorial…');
  const paper = resolvePaperMm(config.paperSize, config.orientation, null);
  const bytes = await exportDatabaseToPdf(db, {
    ...baseOpts,
    blockId: modelBtrId,
    paper,
    fit: 'extents',
  });
  if (config.includeMeasurements && measurements.some((m) => m.visible)) {
    const annotated = await stampMeasurementsSummary(bytes, measurements);
    onProgress?.(100, 'PDF listo');
    return annotated;
  }
  onProgress?.(100, 'PDF listo');
  return bytes;
}

async function stampMeasurementsSummary(
  pdfBytes: Uint8Array,
  measurements: MeasurementRecord[]
): Promise<Uint8Array> {
  const visible = measurements.filter((m) => m.visible);
  if (visible.length === 0) return pdfBytes;
  const doc = await PDFDocument.load(pdfBytes);
  const page = doc.getPages()[0];
  if (!page) return pdfBytes;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boxW = 210;
  const lineH = 11;
  const boxH = 18 + Math.min(8, visible.length) * lineH;
  const x = 18;
  const y = 18;

  page.drawRectangle({
    x,
    y,
    width: boxW,
    height: boxH,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.12, 0.25, 0.68),
    borderWidth: 0.75,
    opacity: 0.92,
  });

  page.drawText('MEDICIONES REGISTRADAS', {
    x: x + 8,
    y: y + boxH - 12,
    size: 7,
    font,
    color: rgb(0.12, 0.25, 0.68),
  });

  visible.slice(0, 8).forEach((m, idx) => {
    page.drawText(`${idx + 1}. ${m.label}`, {
      x: x + 8,
      y: y + boxH - 23 - idx * lineH,
      size: 6.5,
      font,
      color: rgb(0.08, 0.1, 0.15),
    });
  });

  return doc.save({ useObjectStreams: true });
}

export function getPaperDimensionsDisplay(
  paperSize: PdfPaperSize,
  orientation: PdfOrientation
): string {
  if (paperSize === 'extents') return 'Ajustado a geometría';
  const base = PAPER_MM[paperSize];
  const isLandscape = orientation !== 'portrait';
  const w = isLandscape ? Math.max(base.w, base.h) : Math.min(base.w, base.h);
  const h = isLandscape ? Math.min(base.w, base.h) : Math.max(base.w, base.h);
  return `${paperSize} · ${w} × ${h} mm`;
}

export function downloadPdfBytes(bytes: Uint8Array, fileName: string): void {
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy.buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

void MM_TO_PT;
void PageSizes;
