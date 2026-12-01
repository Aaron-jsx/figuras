import { entityToSegments, getEntitiesBounds2D, uid } from '../geometry2d';
import type { CadDocument, CadEntity2D, CadImportResult, CadLayer } from '../types';

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [0.05, 0.06, 0.1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Generates a genuine PDF 1.4 vector file (A4 landscape architectural sheet)
 * with exact PDF vector move/line operators (`m`, `l`, `S`), title block, and scale bar.
 */
export function exportDocumentToVectorPdf(doc: CadDocument): Uint8Array {
  const pageW = 842; // A4 landscape pt
  const pageH = 595;
  const margin = 36;
  const drawW = pageW - margin * 2;
  const drawH = pageH - margin * 2 - 44;

  const bounds = getEntitiesBounds2D(doc.entities2d) ?? {
    minX: -100,
    minY: -100,
    maxX: 100,
    maxY: 100,
  };
  const spanX = Math.max(10, bounds.maxX - bounds.minX);
  const spanY = Math.max(10, bounds.maxY - bounds.minY);
  const scale = Math.min((drawW * 0.86) / spanX, (drawH * 0.86) / spanY);
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const originX = pageW * 0.5;
  const originY = margin + 44 + drawH * 0.5;

  const mapX = (wx: number) => originX + (wx - cx) * scale;
  const mapY = (wy: number) => originY + (wy - cy) * scale;

  const cmds: string[] = [];
  // Border frame
  cmds.push('0.07 0.09 0.14 RG 0.8 w');
  cmds.push(`${margin} ${margin} ${pageW - margin * 2} ${pageH - margin * 2} re S`);
  // Title block bar at bottom
  cmds.push(`${margin} ${margin} ${pageW - margin * 2} 36 re S`);

  const escPdf = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  cmds.push('BT /F1 10 Tf 0.05 0.06 0.1 rg');
  cmds.push(`1 0 0 1 ${margin + 12} ${margin + 20} Tm (${escPdf(doc.name)} · LessCAD Vectorial) Tj`);
  cmds.push('0.35 0.42 0.52 rg /F1 8 Tf');
  cmds.push(
    `1 0 0 1 ${margin + 12} ${margin + 8} Tm (Unidades: ${doc.units} | Escala aprox 1:${(1 / Math.max(1e-4, scale)).toFixed(2)} | Entidades: ${doc.entities2d.length}) Tj ET`,
  );

  // Layer geometries
  const layerMap = new Map(doc.layers.map((l) => [l.id, l]));
  for (const ent of doc.entities2d) {
    const layer = layerMap.get(ent.layerId);
    if (layer && !layer.visible) continue;
    const [r, g, b] = hexToRgb01(ent.color ?? layer?.color ?? '#0B0F19');
    cmds.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG ${((ent.lineWidth ?? layer?.lineWidth ?? 1) * 0.65).toFixed(2)} w`);

    if (ent.type === 'text') {
      cmds.push(`BT /F1 ${Math.max(7, Math.min(24, ent.fontSize * scale * 0.8)).toFixed(1)} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
      cmds.push(`1 0 0 1 ${mapX(ent.position.x).toFixed(2)} ${mapY(ent.position.y).toFixed(2)} Tm (${escPdf(ent.text)}) Tj ET`);
      continue;
    }

    const segs = entityToSegments(ent);
    for (const [a, bPt] of segs) {
      cmds.push(
        `${mapX(a.x).toFixed(2)} ${mapY(a.y).toFixed(2)} m ${mapX(bPt.x).toFixed(2)} ${mapY(bPt.y).toFixed(2)} l S`,
      );
    }
  }

  const streamBody = cmds.join('\n');
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${streamBody.length} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}

/**
 * Extracts uncompressed vector `m`/`l` line operators from a PDF file.
 */
export function parseVectorPdfBytes(
  bytes: Uint8Array,
  fileName = 'plano.pdf',
): CadImportResult {
  const text = new TextDecoder('latin1').decode(bytes);
  const layer: CadLayer = {
    id: 'layer-pdf',
    name: 'PDF Vectorial',
    color: '#1E40AF',
    visible: true,
    locked: false,
    lineWidth: 1.2,
  };
  const entities2d: CadEntity2D[] = [];
  const warnings: string[] = [];

  const lineRegex = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+m\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+l/g;
  let m: RegExpExecArray | null;
  while ((m = lineRegex.exec(text)) !== null) {
    entities2d.push({
      id: uid('pdf-ln'),
      type: 'line',
      layerId: layer.id,
      a: { x: Number(m[1]), y: Number(m[2]) },
      b: { x: Number(m[3]), y: Number(m[4]) },
    });
  }

  if (entities2d.length === 0) {
    warnings.push(
      'No se hallaron trazos vectoriales sin comprimir (los flujos FlateDecode comprimidos requieren descompresión previa o conversión a DXF/SVG).',
    );
  }

  return {
    formatId: 'pdf',
    fileName,
    entities2d,
    solids3d: [],
    layers: [layer],
    summary: `PDF vectorial inspeccionado: ${entities2d.length} trazos extraídos.`,
    warnings,
    metadata: { Formato: 'PDF Vectorial', Trazos: entities2d.length },
  };
}
