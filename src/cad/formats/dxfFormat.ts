import {
  entityToSegments,
  getPolygonVertices,
  getRectCorners,
  sampleArc,
  sampleEllipse,
  sampleSplinePoints,
  uid,
} from '../geometry2d';
import type {
  CadDocument,
  CadEntity2D,
  CadImportResult,
  CadLayer,
  CadSolid3D,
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

function aciToHex(aci: number): string {
  return ACI_PALETTE[Math.abs(aci)] ?? '#0B0F19';
}

function hexToAci(hex?: string): number {
  if (!hex) return 7;
  const norm = hex.toUpperCase();
  if (norm.includes('DC26') || norm.includes('EF44')) return 1;
  if (norm.includes('CA8A') || norm.includes('F59E') || norm.includes('D977')) return 2;
  if (norm.includes('16A3') || norm.includes('0478') || norm.includes('10B9')) return 3;
  if (norm.includes('0891') || norm.includes('0F76')) return 4;
  if (norm.includes('1E40') || norm.includes('2563')) return 5;
  if (norm.includes('9333') || norm.includes('7E22')) return 6;
  return 7;
}

/**
 * Parses an ASCII DXF or ASCII DWT file into LessCAD 2D entities, 3D faces, and layers.
 */
export function parseDxfString(
  rawText: string,
  fileName = 'dibujo.dxf',
  formatId: 'dxf' | 'dwt' = 'dxf',
): CadImportResult {
  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs: Array<{ code: number; val: string }> = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    const val = lines[i + 1].trim();
    if (Number.isFinite(code)) pairs.push({ code, val });
  }

  const layersMap = new Map<string, CadLayer>();
  const ensureLayer = (name: string, color = '#0B0F19'): string => {
    const clean = name || '0';
    if (!layersMap.has(clean)) {
      layersMap.set(clean, {
        id: `layer-${clean.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name: clean,
        color,
        visible: true,
        locked: false,
        lineWidth: 1.5,
      });
    }
    return layersMap.get(clean)!.id;
  };
  ensureLayer('0', '#0B0F19');

  const entities2d: CadEntity2D[] = [];
  const faces3dPositions: number[] = [];
  const faces3dNormals: number[] = [];
  const warnings: string[] = [];

  let section = '';
  let inTable = '';
  let i = 0;

  while (i < pairs.length) {
    const p = pairs[i];
    if (p.code === 0 && p.val === 'SECTION') {
      const next = pairs[i + 1];
      if (next && next.code === 2) {
        section = next.val.toUpperCase();
        i += 2;
        continue;
      }
    }
    if (p.code === 0 && p.val === 'ENDSEC') {
      section = '';
      inTable = '';
      i++;
      continue;
    }

    if (section === 'TABLES') {
      if (p.code === 0 && p.val === 'TABLE') {
        if (pairs[i + 1]?.code === 2) inTable = pairs[i + 1].val.toUpperCase();
        i += 2;
        continue;
      }
      if (p.code === 0 && p.val === 'LAYER' && inTable === 'LAYER') {
        let name = '0';
        let aci = 7;
        let j = i + 1;
        while (j < pairs.length && pairs[j].code !== 0) {
          if (pairs[j].code === 2) name = pairs[j].val;
          if (pairs[j].code === 62) aci = Number(pairs[j].val) || 7;
          j++;
        }
        const layerId = ensureLayer(name, aciToHex(aci));
        const layerObj = layersMap.get(name)!;
        if (aci < 0) layerObj.visible = false;
        layerObj.id = layerId;
        i = j;
        continue;
      }
    }

    if (section === 'ENTITIES' && p.code === 0) {
      const entType = p.val.toUpperCase();
      const props: Array<{ code: number; val: string }> = [];
      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        props.push(pairs[j]);
        j++;
      }
      const getNum = (code: number, def = 0) => {
        const hit = props.find((x) => x.code === code);
        const n = hit ? Number(hit.val) : NaN;
        return Number.isFinite(n) ? n : def;
      };
      const getStr = (code: number, def = '') =>
        props.find((x) => x.code === code)?.val ?? def;

      const layerName = getStr(8, '0');
      const layerId = ensureLayer(layerName);
      const colorAci = getNum(62, 0);
      const color = colorAci !== 0 ? aciToHex(colorAci) : undefined;

      if (entType === 'LINE') {
        entities2d.push({
          id: uid('dxf-line'),
          type: 'line',
          layerId,
          color,
          a: { x: getNum(10), y: getNum(20) },
          b: { x: getNum(11), y: getNum(21) },
        });
      } else if (entType === 'CIRCLE') {
        const r = Math.max(0.01, getNum(40, 10));
        entities2d.push({
          id: uid('dxf-circ'),
          type: 'circle',
          layerId,
          color,
          center: { x: getNum(10), y: getNum(20) },
          radius: r,
        });
      } else if (entType === 'ARC') {
        const r = Math.max(0.01, getNum(40, 10));
        entities2d.push({
          id: uid('dxf-arc'),
          type: 'arc',
          layerId,
          color,
          center: { x: getNum(10), y: getNum(20) },
          radius: r,
          startAngle: (getNum(50, 0) * Math.PI) / 180,
          endAngle: (getNum(51, 90) * Math.PI) / 180,
        });
      } else if (entType === 'ELLIPSE') {
        const cx = getNum(10);
        const cy = getNum(20);
        const mx = getNum(11, 10);
        const my = getNum(21, 0);
        const ratio = Math.max(0.05, getNum(40, 0.5));
        const rx = Math.hypot(mx, my) || 10;
        const ry = rx * ratio;
        entities2d.push({
          id: uid('dxf-ell'),
          type: 'ellipse',
          layerId,
          color,
          center: { x: cx, y: cy },
          rx,
          ry,
          rotation: Math.atan2(my, mx),
        });
      } else if (entType === 'LWPOLYLINE') {
        const pts: Vec2[] = [];
        let pendingX: number | null = null;
        for (const pr of props) {
          if (pr.code === 10) pendingX = Number(pr.val);
          else if (pr.code === 20 && pendingX !== null) {
            pts.push({ x: pendingX, y: Number(pr.val) });
            pendingX = null;
          }
        }
        const flags = getNum(70, 0);
        if (pts.length >= 2) {
          entities2d.push({
            id: uid('dxf-pl'),
            type: 'polyline',
            layerId,
            color,
            points: pts,
            closed: (flags & 1) === 1,
          });
        }
      } else if (entType === 'SPLINE') {
        const pts: Vec2[] = [];
        let pendingX: number | null = null;
        for (const pr of props) {
          if (pr.code === 10) pendingX = Number(pr.val);
          else if (pr.code === 20 && pendingX !== null) {
            pts.push({ x: pendingX, y: Number(pr.val) });
            pendingX = null;
          }
        }
        if (pts.length >= 2) {
          entities2d.push({
            id: uid('dxf-spl'),
            type: 'bezier',
            layerId,
            color,
            points: pts,
          });
        }
      } else if (entType === 'TEXT' || entType === 'MTEXT') {
        const txt = getStr(1, 'Nota');
        entities2d.push({
          id: uid('dxf-txt'),
          type: 'text',
          layerId,
          color,
          position: { x: getNum(10), y: getNum(20) },
          text: txt.replace(/\\P/g, ' '),
          fontSize: Math.max(2, getNum(40, 8)),
          rotation: (getNum(50, 0) * Math.PI) / 180,
        });
      } else if (entType === 'POLYLINE') {
        // Legacy POLYLINE + VERTEX sequence until SEQEND
        const pts: Vec2[] = [];
        const flags = getNum(70, 0);
        let k = j;
        while (k < pairs.length) {
          if (pairs[k].code === 0 && pairs[k].val.toUpperCase() === 'SEQEND') {
            k++;
            break;
          }
          if (pairs[k].code === 0 && pairs[k].val.toUpperCase() === 'VERTEX') {
            let vx = 0;
            let vy = 0;
            let m = k + 1;
            while (m < pairs.length && pairs[m].code !== 0) {
              if (pairs[m].code === 10) vx = Number(pairs[m].val) || 0;
              if (pairs[m].code === 20) vy = Number(pairs[m].val) || 0;
              m++;
            }
            pts.push({ x: vx, y: vy });
            k = m;
            continue;
          }
          k++;
        }
        if (pts.length >= 2) {
          entities2d.push({
            id: uid('dxf-pl'),
            type: 'polyline',
            layerId,
            color,
            points: pts,
            closed: (flags & 1) === 1,
          });
        }
        i = k;
        continue;
      } else if (entType === '3DFACE') {
        const v0 = { x: getNum(10), y: getNum(20), z: getNum(30) };
        const v1 = { x: getNum(11), y: getNum(21), z: getNum(31) };
        const v2 = { x: getNum(12), y: getNum(22), z: getNum(32) };
        const v3 = { x: getNum(13, v2.x), y: getNum(23, v2.y), z: getNum(33, v2.z) };
        const pushFace = (a: typeof v0, b: typeof v0, c: typeof v0) => {
          const ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z;
          const bx = c.x - a.x, by = c.y - a.y, bz = c.z - a.z;
          let nx = ay * bz - az * by;
          let ny = az * bx - ax * bz;
          let nz = ax * by - ay * bx;
          const l = Math.hypot(nx, ny, nz) || 1;
          nx /= l; ny /= l; nz /= l;
          faces3dPositions.push(a.x, a.z, -a.y, b.x, b.z, -b.y, c.x, c.z, -c.y);
          faces3dNormals.push(nx, nz, -ny, nx, nz, -ny, nx, nz, -ny);
        };
        pushFace(v0, v1, v2);
        if (Math.hypot(v3.x - v2.x, v3.y - v2.y, v3.z - v2.z) > 1e-5) {
          pushFace(v0, v2, v3);
        }
      }

      i = j;
      continue;
    }

    i++;
  }

  const solids3d: CadSolid3D[] = [];
  if (faces3dPositions.length > 0) {
    solids3d.push({
      id: uid('dxf-mesh'),
      name: `${fileName} (3DFACE)`,
      kind: 'imported',
      layerId: Array.from(layersMap.values())[0]?.id ?? 'layer-0',
      color: '#475569',
      opacity: 1,
      metalness: 0.15,
      roughness: 0.65,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      mesh: { positions: faces3dPositions, normals: faces3dNormals },
    });
  }

  if (entities2d.length === 0 && solids3d.length === 0) {
    warnings.push('No se encontraron entidades DXF compatibles (LINE, CIRCLE, ARC, LWPOLYLINE, 3DFACE).');
  }

  const layers = Array.from(layersMap.values());
  return {
    formatId,
    fileName,
    entities2d,
    solids3d,
    layers,
    summary: `Importado ${formatId.toUpperCase()}: ${entities2d.length} entidades 2D, ${layers.length} capas${solids3d.length ? `, ${solids3d.length} malla 3DFACE` : ''}.`,
    warnings,
    metadata: {
      Formato: formatId.toUpperCase(),
      Capas: layers.length,
      Entidades2D: entities2d.length,
    },
  };
}

/**
 * Serializes a LessCAD document to valid ASCII DXF (or DWT template).
 */
export function exportDocumentToDxf(doc: CadDocument): string {
  const out: string[] = [];
  const pushPair = (code: number, val: string | number) => {
    out.push(String(code), String(val));
  };

  // HEADER
  pushPair(0, 'SECTION');
  pushPair(2, 'HEADER');
  pushPair(9, '$ACADVER');
  pushPair(1, 'AC1015'); // AutoCAD 2000 ASCII DXF (widest compatibility)
  pushPair(9, '$INSUNITS');
  pushPair(
    70,
    doc.units === 'mm' ? 4 : doc.units === 'cm' ? 5 : doc.units === 'm' ? 6 : 1,
  );
  pushPair(0, 'ENDSEC');

  // TABLES -> LAYER
  pushPair(0, 'SECTION');
  pushPair(2, 'TABLES');
  pushPair(0, 'TABLE');
  pushPair(2, 'LAYER');
  pushPair(70, doc.layers.length);
  for (const layer of doc.layers) {
    pushPair(0, 'LAYER');
    pushPair(2, layer.name);
    pushPair(70, layer.locked ? 4 : 0);
    pushPair(62, layer.visible ? hexToAci(layer.color) : -hexToAci(layer.color));
    pushPair(6, 'CONTINUOUS');
  }
  pushPair(0, 'ENDTAB');
  pushPair(0, 'ENDSEC');

  // ENTITIES
  pushPair(0, 'SECTION');
  pushPair(2, 'ENTITIES');

  const layerNameById = new Map(doc.layers.map((l) => [l.id, l.name]));

  for (const ent of doc.entities2d) {
    const lName = layerNameById.get(ent.layerId) ?? '0';
    if (ent.type === 'line') {
      pushPair(0, 'LINE');
      pushPair(8, lName);
      pushPair(10, ent.a.x.toFixed(4));
      pushPair(20, ent.a.y.toFixed(4));
      pushPair(30, 0);
      pushPair(11, ent.b.x.toFixed(4));
      pushPair(21, ent.b.y.toFixed(4));
      pushPair(31, 0);
    } else if (ent.type === 'circle') {
      pushPair(0, 'CIRCLE');
      pushPair(8, lName);
      pushPair(10, ent.center.x.toFixed(4));
      pushPair(20, ent.center.y.toFixed(4));
      pushPair(30, 0);
      pushPair(40, ent.radius.toFixed(4));
    } else if (ent.type === 'arc') {
      pushPair(0, 'ARC');
      pushPair(8, lName);
      pushPair(10, ent.center.x.toFixed(4));
      pushPair(20, ent.center.y.toFixed(4));
      pushPair(30, 0);
      pushPair(40, ent.radius.toFixed(4));
      pushPair(50, ((ent.startAngle * 180) / Math.PI).toFixed(4));
      pushPair(51, ((ent.endAngle * 180) / Math.PI).toFixed(4));
    } else if (ent.type === 'ellipse') {
      const pts = sampleEllipse(ent.center, ent.rx, ent.ry, ent.rotation, 48);
      pushPair(0, 'LWPOLYLINE');
      pushPair(8, lName);
      pushPair(90, pts.length);
      pushPair(70, 1);
      for (const p of pts) {
        pushPair(10, p.x.toFixed(4));
        pushPair(20, p.y.toFixed(4));
      }
    } else if (ent.type === 'rect') {
      const corners = getRectCorners(ent);
      pushPair(0, 'LWPOLYLINE');
      pushPair(8, lName);
      pushPair(90, 4);
      pushPair(70, 1);
      for (const p of corners) {
        pushPair(10, p.x.toFixed(4));
        pushPair(20, p.y.toFixed(4));
      }
    } else if (ent.type === 'polygon') {
      const verts = getPolygonVertices(ent);
      pushPair(0, 'LWPOLYLINE');
      pushPair(8, lName);
      pushPair(90, verts.length);
      pushPair(70, 1);
      for (const p of verts) {
        pushPair(10, p.x.toFixed(4));
        pushPair(20, p.y.toFixed(4));
      }
    } else if (ent.type === 'polyline' || ent.type === 'bezier') {
      const pts =
        ent.type === 'bezier'
          ? sampleSplinePoints(ent.points, Boolean(ent.closed), 12)
          : ent.points;
      pushPair(0, 'LWPOLYLINE');
      pushPair(8, lName);
      pushPair(90, pts.length);
      pushPair(70, ent.closed ? 1 : 0);
      for (const p of pts) {
        pushPair(10, p.x.toFixed(4));
        pushPair(20, p.y.toFixed(4));
      }
    } else if (ent.type === 'text') {
      pushPair(0, 'TEXT');
      pushPair(8, lName);
      pushPair(10, ent.position.x.toFixed(4));
      pushPair(20, ent.position.y.toFixed(4));
      pushPair(30, 0);
      pushPair(40, ent.fontSize.toFixed(2));
      pushPair(1, ent.text);
    } else if (ent.type === 'dimension' || ent.type === 'hatch') {
      for (const [a, b] of entityToSegments(ent)) {
        pushPair(0, 'LINE');
        pushPair(8, lName);
        pushPair(10, a.x.toFixed(4));
        pushPair(20, a.y.toFixed(4));
        pushPair(30, 0);
        pushPair(11, b.x.toFixed(4));
        pushPair(21, b.y.toFixed(4));
        pushPair(31, 0);
      }
    }
  }

  // Export 3D mesh faces as 3DFACE entities for full round-trip 3D CAD exchange
  for (const solid of doc.solids3d) {
    const lName = layerNameById.get(solid.layerId) ?? '0';
    const pos = solid.mesh.positions;
    for (let i = 0; i < pos.length; i += 9) {
      pushPair(0, '3DFACE');
      pushPair(8, lName);
      pushPair(10, (pos[i] + solid.position.x).toFixed(4));
      pushPair(20, (-(pos[i + 2] + solid.position.z)).toFixed(4));
      pushPair(30, (pos[i + 1] + solid.position.y).toFixed(4));
      pushPair(11, (pos[i + 3] + solid.position.x).toFixed(4));
      pushPair(21, (-(pos[i + 5] + solid.position.z)).toFixed(4));
      pushPair(31, (pos[i + 4] + solid.position.y).toFixed(4));
      pushPair(12, (pos[i + 6] + solid.position.x).toFixed(4));
      pushPair(22, (-(pos[i + 8] + solid.position.z)).toFixed(4));
      pushPair(32, (pos[i + 7] + solid.position.y).toFixed(4));
      pushPair(13, (pos[i + 6] + solid.position.x).toFixed(4));
      pushPair(23, (-(pos[i + 8] + solid.position.z)).toFixed(4));
      pushPair(33, (pos[i + 7] + solid.position.y).toFixed(4));
    }
  }

  pushPair(0, 'ENDSEC');
  pushPair(0, 'EOF');
  return out.join('\n') + '\n';
}

export function describeArcAsSampled(
  center: Vec2,
  r: number,
  a0: number,
  a1: number,
): Vec2[] {
  return sampleArc({
    id: 'tmp',
    type: 'arc',
    layerId: '0',
    center,
    radius: r,
    startAngle: a0,
    endAngle: a1,
  });
}
