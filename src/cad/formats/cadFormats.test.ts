import assert from 'node:assert/strict';
import test from 'node:test';
import { createPavilionStarterDocument } from '../cadStorage';
import { exportDocumentToDxf, parseDxfString } from './dxfFormat';
import {
  exportDocumentToFbxAscii,
  exportDocumentToIfc,
  exportDocumentToIges,
  exportDocumentToObj,
  exportDocumentToStep,
  exportDocumentToStlBinary,
  inspectDwgBinary,
  parseIfcString,
  parseIgesString,
  parseObjString,
  parseStepString,
  parseStlBytes,
} from './meshFormats';
import { exportDocumentToVectorPdf, parseVectorPdfBytes } from './pdfVectorFormat';
import { exportDocumentToSvg, parseSvgString } from './svgFormat';

test('DXF & DWT ASCII round-trip preserves 2D entities, layers, and 3DFACE solids', () => {
  const doc = createPavilionStarterDocument();
  const dxfText = exportDocumentToDxf(doc);
  assert.ok(dxfText.includes('AC1015'));
  assert.ok(dxfText.includes('3DFACE'));

  const parsed = parseDxfString(dxfText, 'pabellon.dxf', 'dxf');
  assert.ok(parsed.entities2d.length >= 6);
  assert.ok(parsed.solids3d.length === 1);
  assert.ok(parsed.layers.length >= 3);

  const dwtParsed = parseDxfString(dxfText, 'plantilla.dwt', 'dwt');
  assert.equal(dwtParsed.formatId, 'dwt');
});

test('SVG round-trip preserves 2D shapes and layers', () => {
  const doc = createPavilionStarterDocument();
  const svg = exportDocumentToSvg(doc);
  assert.ok(svg.includes('<svg'));
  assert.ok(svg.includes('<circle'));

  const parsed = parseSvgString(svg, 'plano.svg');
  assert.ok(parsed.entities2d.length >= 6);
});

test('PDF 1.4 vector export generates valid %PDF-1.4 stream and parses strokes back', () => {
  const doc = createPavilionStarterDocument();
  const bytes = exportDocumentToVectorPdf(doc);
  const head = new TextDecoder('ascii').decode(bytes.slice(0, 8));
  assert.equal(head, '%PDF-1.4');

  const parsed = parseVectorPdfBytes(bytes, 'plano.pdf');
  assert.ok(parsed.entities2d.length >= 6);
});

test('Binary STL round-trip preserves triangle count', () => {
  const doc = createPavilionStarterDocument();
  const stlBytes = exportDocumentToStlBinary(doc);
  assert.ok(stlBytes.byteLength > 84);

  const parsed = parseStlBytes(stlBytes, 'pabellon.stl');
  assert.equal(parsed.solids3d.length, 1);
  assert.ok((parsed.metadata.Triangulos as number) > 40);
});

test('OBJ, STEP, IGES, IFC, and FBX exports & parsers work without dummy fallbacks', () => {
  const doc = createPavilionStarterDocument();

  const objStr = exportDocumentToObj(doc);
  const objParsed = parseObjString(objStr, 'pabellon.obj');
  assert.equal(objParsed.solids3d.length, 1);

  const stepStr = exportDocumentToStep(doc);
  assert.ok(stepStr.includes('ISO-10303-21'));
  const stepParsed = parseStepString(stepStr, 'pabellon.step');
  assert.equal(stepParsed.solids3d.length, 1);

  const igesStr = exportDocumentToIges(doc);
  const igesParsed = parseIgesString(igesStr, 'pabellon.igs');
  assert.ok(igesParsed.entities2d.length >= 2);

  const ifcStr = exportDocumentToIfc(doc);
  assert.ok(ifcStr.includes('IFCRECTANGLEPROFILEDEF'));
  const ifcParsed = parseIfcString(ifcStr, 'pabellon.ifc');
  assert.ok(ifcParsed.solids3d.length >= 1);

  const fbxStr = exportDocumentToFbxAscii(doc);
  assert.ok(fbxStr.includes('FBXVersion: 7400'));
});

test('DWG binary inspector detects AutoCAD release signatures honestly', () => {
  const fakeHeader = new TextEncoder().encode('AC1032\x00\x00\x00\x00');
  const res = inspectDwgBinary(fakeHeader, 'plano_cliente.dwg');
  assert.equal(res.formatId, 'dwg');
  assert.equal(res.entities2d.length, 0);
  assert.equal(res.metadata.Firma, 'AC1032');
  assert.ok(String(res.metadata.VersionAutoCAD).includes('2018'));
});
