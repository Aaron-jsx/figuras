import assert from 'node:assert/strict';
import test from 'node:test';
import type { DwgDatabase } from '@mlightcad/libredwg-web';
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import {
  cleanMTextString,
  convertDwgDatabaseToImportResult,
  expandBulgeSegment,
} from './dwgFormat';

test('cleanMTextString strips AutoCAD MTEXT formatting codes cleanly', () => {
  assert.equal(
    cleanMTextString('{\\fArial|b1;PLANTA BAJA}\\PLOTE 04'),
    'PLANTA BAJA LOTE 04',
  );
});

test('expandBulgeSegment subdivides curved arc segments accurately', () => {
  const pts = expandBulgeSegment({ x: 0, y: 0 }, { x: 10, y: 0 }, 1);
  assert.ok(pts.length > 2, 'Semicircle bulge=1 should subdivide into arc points');
  const mid = pts[Math.floor(pts.length / 2) - 1];
  assert.ok(Math.abs(mid.y) > 3, 'Bulge arc midpoint should deflect away from chord');
  assert.deepEqual(pts[pts.length - 1], { x: 10, y: 0 });
});

test('convertDwgDatabaseToImportResult extracts layers, INSERT blocks, bulges, dimensions, hatches, and 3DFACE', () => {
  const mockDb = {
    header: {
      ACADVER: 'AC1027',
      INSUNITS: 6, // meters
    },
    tables: {
      LAYER: {
        entries: [
          {
            name: 'MUROS',
            colorIndex: 1,
            color: 0xb91c1c,
            off: false,
            frozen: false,
            locked: false,
            lineweight: 35,
          },
          {
            name: 'OCULTA',
            colorIndex: 8,
            color: 0,
            off: true,
            frozen: false,
            locked: true,
            lineweight: 18,
          },
        ],
      },
      BLOCK_RECORD: {
        entries: [
          {
            name: 'PUERTA_90',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [
              {
                type: 'LINE',
                layer: '0',
                startPoint: { x: 0, y: 0, z: 0 },
                endPoint: { x: 0.9, y: 0, z: 0 },
              },
              {
                type: 'ARC',
                layer: '0',
                center: { x: 0, y: 0, z: 0 },
                radius: 0.9,
                startAngle: 0,
                endAngle: Math.PI / 2,
              },
            ],
          },
        ],
      },
    },
    entities: [
      {
        type: 'LWPOLYLINE',
        layer: 'MUROS',
        flag: 1,
        vertices: [
          { id: 0, x: 0, y: 0, bulge: 0 },
          { id: 1, x: 10, y: 0, bulge: 0.5 },
          { id: 2, x: 10, y: 8, bulge: 0 },
          { id: 3, x: 0, y: 8, bulge: 0 },
        ],
      },
      {
        type: 'INSERT',
        layer: 'MUROS',
        name: 'PUERTA_90',
        insertionPoint: { x: 4, y: 0, z: 0 },
        xScale: 1,
        yScale: 1,
        zScale: 1,
        rotation: Math.PI / 2,
        columnCount: 1,
        rowCount: 1,
        columnSpacing: 0,
        rowSpacing: 0,
        attribs: [],
      },
      {
        type: 'MTEXT',
        layer: 'MUROS',
        insertionPoint: { x: 2, y: 4, z: 0 },
        text: '{\\fArial;SALA PRINCIPAL}',
        textHeight: 0.4,
        rotation: 0,
      },
      {
        type: 'DIMENSION',
        layer: 'MUROS',
        subclassMarker: 'AcDbAlignedDimension',
        subDefinitionPoint1: { x: 0, y: 0, z: 0 },
        subDefinitionPoint2: { x: 10, y: 0, z: 0 },
        definitionPoint: { x: 5, y: -1.5, z: 0 },
        text: '10.00 m',
      },
      {
        type: 'HATCH',
        layer: 'MUROS',
        solidFill: 1,
        patternName: 'SOLID',
        boundaryPaths: [
          {
            isClosed: true,
            vertices: [
              { x: 0, y: 0, bulge: 0 },
              { x: 2, y: 0, bulge: 0 },
              { x: 2, y: 2, bulge: 0 },
              { x: 0, y: 2, bulge: 0 },
            ],
          },
        ],
      },
      {
        type: '3DFACE',
        layer: 'MUROS',
        corner1: { x: 0, y: 0, z: 0 },
        corner2: { x: 10, y: 0, z: 0 },
        corner3: { x: 10, y: 0, z: 3 },
        corner4: { x: 0, y: 0, z: 3 },
      },
    ],
  } as unknown as DwgDatabase;

  const res = convertDwgDatabaseToImportResult(mockDb, 'rotonda.dwg');
  assert.equal(res.formatId, 'dwg');
  assert.equal(res.metadata.SuggestedUnit, 'm');
  assert.equal(res.metadata.BloquesExpandidos, 1);

  const layerNames = res.layers.map((l) => l.name);
  assert.ok(layerNames.includes('MUROS'));
  assert.ok(layerNames.includes('OCULTA'));
  const oculta = res.layers.find((l) => l.name === 'OCULTA')!;
  assert.equal(oculta.visible, false);
  assert.equal(oculta.locked, true);

  // Expanded INSERT line should be rotated 90deg from (4,0) -> (4, 0.9)
  const doorLine = res.entities2d.find((e) => e.type === 'line');
  assert.ok(doorLine && doorLine.type === 'line');
  assert.ok(Math.abs(doorLine.b.x - 4) < 1e-4 && Math.abs(doorLine.b.y - 0.9) < 1e-4);

  assert.ok(res.entities2d.some((e) => e.type === 'polyline' && e.points.length > 4));
  assert.ok(res.entities2d.some((e) => e.type === 'arc'));
  assert.ok(res.entities2d.some((e) => e.type === 'text' && e.text === 'SALA PRINCIPAL'));
  assert.ok(res.entities2d.some((e) => e.type === 'dimension'));
  assert.ok(res.entities2d.some((e) => e.type === 'hatch'));
  assert.equal(res.solids3d.length, 1);
  assert.equal(res.solids3d[0].mesh.positions.length, 18); // 2 triangles from quad 3DFACE
});

import { importDwgBytesAsync } from '../dwgWorker';

test('LibreDWG WASM runtime initializes cleanly and importDwgBytesAsync reports binary DWG version safely', async () => {
  const dwg = await LibreDwg.create('./node_modules/@mlightcad/libredwg-web/wasm');
  assert.ok(dwg, 'LibreDwg WASM instance should initialize');
  assert.equal(typeof dwg.dwg_read_data, 'function');
  assert.equal(typeof dwg.convertEx, 'function');
  assert.equal(typeof dwg.dwg_free, 'function');

  // Truncated AC1032 binary signature exercises full worker->WASM DWG read + graceful fallback
  const ac1032Header = new TextEncoder().encode('AC1032\0\0\0\0\0\0\0\0\0\0');
  const res = await importDwgBytesAsync(ac1032Header, 'cabecera-ac1032.dwg');
  assert.equal(res.formatId, 'dwg');
  assert.equal(res.metadata.Firma, 'AC1032');
  assert.ok(String(res.metadata.VersionAutoCAD ?? '').includes('AutoCAD 2018'));
  assert.ok(res.warnings.length >= 1);
  assert.equal(Dwg_File_Type.DWG, 0);
});
