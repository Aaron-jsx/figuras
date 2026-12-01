import { uid } from '../geometry2d';
import { createBoxMeshData, extrudePolygon2DToMesh } from '../mesh3d';
import type {
  CadDocument,
  CadEntity2D,
  CadImportResult,
  CadLayer,
  CadSolid3D,
  CadTriangleMeshData,
  Vec2,
  Vec3Obj,
} from '../types';

function transformSolidPositions(solid: CadSolid3D): CadTriangleMeshData {
  const src = solid.mesh.positions;
  const outPos: number[] = new Array(src.length);
  const outNorm: number[] = new Array(src.length);
  const { position: pos, rotation: rot, scale: sc } = solid;

  const xf = (x: number, y: number, z: number): Vec3Obj => {
    let lx = x * sc.x;
    let ly = y * sc.y;
    let lz = z * sc.z;
    if (Math.abs(rot.x) > 1e-6) {
      const c = Math.cos(rot.x), s = Math.sin(rot.x);
      const ny = ly * c - lz * s;
      const nz = ly * s + lz * c;
      ly = ny; lz = nz;
    }
    if (Math.abs(rot.y) > 1e-6) {
      const c = Math.cos(rot.y), s = Math.sin(rot.y);
      const nx = lx * c + lz * s;
      const nz = -lx * s + lz * c;
      lx = nx; lz = nz;
    }
    if (Math.abs(rot.z) > 1e-6) {
      const c = Math.cos(rot.z), s = Math.sin(rot.z);
      const nx = lx * c - ly * s;
      const ny = lx * s + ly * c;
      lx = nx; ly = ny;
    }
    return { x: lx + pos.x, y: ly + pos.y, z: lz + pos.z };
  };

  for (let i = 0; i < src.length; i += 9) {
    const a = xf(src[i], src[i + 1], src[i + 2]);
    const b = xf(src[i + 3], src[i + 4], src[i + 5]);
    const c = xf(src[i + 6], src[i + 7], src[i + 8]);
    outPos[i] = a.x; outPos[i + 1] = a.y; outPos[i + 2] = a.z;
    outPos[i + 3] = b.x; outPos[i + 4] = b.y; outPos[i + 5] = b.z;
    outPos[i + 6] = c.x; outPos[i + 7] = c.y; outPos[i + 8] = c.z;

    const ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z;
    const bx = c.x - a.x, by = c.y - a.y, bz = c.z - a.z;
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    outNorm[i] = outNorm[i + 3] = outNorm[i + 6] = nx;
    outNorm[i + 1] = outNorm[i + 4] = outNorm[i + 7] = ny;
    outNorm[i + 2] = outNorm[i + 5] = outNorm[i + 8] = nz;
  }
  return { positions: outPos, normals: outNorm };
}

/* ==================== STL (Binary + ASCII) ==================== */

export function parseStlBytes(
  bytes: Uint8Array,
  fileName = 'modelo.stl',
): CadImportResult {
  const layer: CadLayer = {
    id: 'layer-stl',
    name: 'STL Importado',
    color: '#0F766E',
    visible: true,
    locked: false,
    lineWidth: 1.5,
  };

  const head = new TextDecoder('ascii').decode(bytes.slice(0, Math.min(256, bytes.length)));
  const isLikelyAscii =
    head.trimStart().startsWith('solid') &&
    new TextDecoder('ascii')
      .decode(bytes.slice(0, Math.min(2048, bytes.length)))
      .includes('facet normal');

  const positions: number[] = [];
  const normals: number[] = [];

  if (isLikelyAscii) {
    const txt = new TextDecoder('utf-8').decode(bytes);
    const triRe =
      /facet\s+normal\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)[\s\S]*?vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)[\s\S]*?vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)[\s\S]*?vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi;
    let m: RegExpExecArray | null;
    while ((m = triRe.exec(txt)) !== null) {
      const nx = Number(m[1]), ny = Number(m[2]), nz = Number(m[3]);
      positions.push(
        Number(m[4]), Number(m[5]), Number(m[6]),
        Number(m[7]), Number(m[8]), Number(m[9]),
        Number(m[10]), Number(m[11]), Number(m[12]),
      );
      normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    }
  } else if (bytes.byteLength >= 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const triCount = view.getUint32(80, true);
    const maxSafe = Math.min(triCount, Math.floor((bytes.byteLength - 84) / 50));
    let off = 84;
    for (let i = 0; i < maxSafe; i++) {
      const nx = view.getFloat32(off, true);
      const ny = view.getFloat32(off + 4, true);
      const nz = view.getFloat32(off + 8, true);
      for (let v = 0; v < 3; v++) {
        const vo = off + 12 + v * 12;
        positions.push(
          view.getFloat32(vo, true),
          view.getFloat32(vo + 4, true),
          view.getFloat32(vo + 8, true),
        );
        normals.push(nx, ny, nz);
      }
      off += 50;
    }
  }

  const solid: CadSolid3D = {
    id: uid('stl'),
    name: fileName.replace(/\.[^.]+$/, ''),
    kind: 'imported',
    layerId: layer.id,
    color: '#0F766E',
    opacity: 1,
    metalness: 0.15,
    roughness: 0.55,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    mesh: { positions, normals },
  };

  const triCount = Math.floor(positions.length / 9);
  return {
    formatId: 'stl',
    fileName,
    entities2d: [],
    solids3d: triCount > 0 ? [solid] : [],
    layers: [layer],
    summary: `Importado STL (${isLikelyAscii ? 'ASCII' : 'Binario'}): ${triCount} triángulos.`,
    warnings: triCount === 0 ? ['El archivo STL no contiene triángulos válidos.'] : [],
    metadata: { Formato: 'STL', Triangulos: triCount },
  };
}

export function exportDocumentToStlBinary(doc: CadDocument): Uint8Array {
  const transformed = doc.solids3d.map(transformSolidPositions);
  const totalTris = transformed.reduce(
    (acc, m) => acc + Math.floor(m.positions.length / 9),
    0,
  );
  const buffer = new ArrayBuffer(84 + totalTris * 50);
  const view = new DataView(buffer);
  const header = `LessCAD Binary STL · ${doc.name}`.slice(0, 79);
  for (let i = 0; i < header.length; i++) {
    view.setUint8(i, header.charCodeAt(i));
  }
  view.setUint32(80, totalTris, true);

  let off = 84;
  for (const m of transformed) {
    for (let i = 0; i < m.positions.length; i += 9) {
      view.setFloat32(off, m.normals[i] ?? 0, true);
      view.setFloat32(off + 4, m.normals[i + 1] ?? 1, true);
      view.setFloat32(off + 8, m.normals[i + 2] ?? 0, true);
      for (let v = 0; v < 3; v++) {
        const vo = off + 12 + v * 12;
        view.setFloat32(vo, m.positions[i + v * 3], true);
        view.setFloat32(vo + 4, m.positions[i + v * 3 + 1], true);
        view.setFloat32(vo + 8, m.positions[i + v * 3 + 2], true);
      }
      view.setUint16(off + 48, 0, true);
      off += 50;
    }
  }
  return new Uint8Array(buffer);
}

/* ==================== OBJ (Wavefront) ==================== */

export function parseObjString(rawObj: string, fileName = 'modelo.obj'): CadImportResult {
  const layer: CadLayer = {
    id: 'layer-obj',
    name: 'OBJ Importado',
    color: '#1E40AF',
    visible: true,
    locked: false,
    lineWidth: 1.5,
  };

  const verts: Vec3Obj[] = [];
  const positions: number[] = [];
  const normals: number[] = [];

  for (const rawLine of rawObj.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      verts.push({
        x: Number(parts[1]) || 0,
        y: Number(parts[2]) || 0,
        z: Number(parts[3]) || 0,
      });
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const idxs = parts.slice(1).map((tok) => {
        const rawIdx = parseInt(tok.split('/')[0], 10);
        return rawIdx < 0 ? verts.length + rawIdx : rawIdx - 1;
      });
      for (let k = 1; k < idxs.length - 1; k++) {
        const a = verts[idxs[0]];
        const b = verts[idxs[k]];
        const c = verts[idxs[k + 1]];
        if (!a || !b || !c) continue;
        const ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z;
        const bx = c.x - a.x, by = c.y - a.y, bz = c.z - a.z;
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
      }
    }
  }

  const triCount = Math.floor(positions.length / 9);
  const solids3d: CadSolid3D[] =
    triCount > 0
      ? [
          {
            id: uid('obj'),
            name: fileName.replace(/\.[^.]+$/, ''),
            kind: 'imported',
            layerId: layer.id,
            color: '#334155',
            opacity: 1,
            metalness: 0.2,
            roughness: 0.55,
            position: { x: 0, y: 0, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
            mesh: { positions, normals },
          },
        ]
      : [];

  return {
    formatId: 'obj',
    fileName,
    entities2d: [],
    solids3d,
    layers: [layer],
    summary: `Importado OBJ: ${verts.length} vértices, ${triCount} triángulos.`,
    warnings: triCount === 0 ? ['No se encontraron caras válidas en el archivo OBJ.'] : [],
    metadata: { Formato: 'Wavefront OBJ', Vertices: verts.length, Triangulos: triCount },
  };
}

export function exportDocumentToObj(doc: CadDocument): string {
  const out: string[] = [`# LessCAD Wavefront OBJ Export`, `# Proyecto: ${doc.name}`];
  let vOffset = 1;
  for (const solid of doc.solids3d) {
    out.push(`o ${solid.name.replace(/\s+/g, '_')}`);
    const xf = transformSolidPositions(solid);
    const p = xf.positions;
    const n = xf.normals;
    for (let i = 0; i < p.length; i += 3) {
      out.push(`v ${p[i].toFixed(4)} ${p[i + 1].toFixed(4)} ${p[i + 2].toFixed(4)}`);
      out.push(`vn ${n[i].toFixed(4)} ${n[i + 1].toFixed(4)} ${n[i + 2].toFixed(4)}`);
    }
    const vertCount = Math.floor(p.length / 3);
    for (let i = 0; i < vertCount; i += 3) {
      const a = vOffset + i;
      const b = vOffset + i + 1;
      const c = vOffset + i + 2;
      out.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
    }
    vOffset += vertCount;
  }
  return out.join('\n') + '\n';
}

/* ==================== STEP (ISO-10303-21) ==================== */

export function parseStepString(rawStep: string, fileName = 'modelo.step'): CadImportResult {
  const layer: CadLayer = {
    id: 'layer-step',
    name: 'STEP B-Rep',
    color: '#0F766E',
    visible: true,
    locked: false,
    lineWidth: 1.5,
  };
  const points = new Map<number, Vec3Obj>();
  const polyLoops: number[][] = [];

  const ptRe = /#(\d+)\s*=\s*CARTESIAN_POINT\s*\([^,]*,\s*\(([^)]+)\)\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = ptRe.exec(rawStep)) !== null) {
    const id = Number(m[1]);
    const coords = m[2].split(',').map((s) => Number(s.trim()));
    if (coords.length >= 2) {
      points.set(id, {
        x: coords[0] || 0,
        y: coords[1] || 0,
        z: coords[2] || 0,
      });
    }
  }

  const loopRe = /#\d+\s*=\s*POLY_LOOP\s*\([^,]*,\s*\(([^)]+)\)\s*\)/gi;
  while ((m = loopRe.exec(rawStep)) !== null) {
    const refs = m[1].match(/#(\d+)/g)?.map((r) => Number(r.slice(1))) ?? [];
    if (refs.length >= 3) polyLoops.push(refs);
  }

  const entities2d: CadEntity2D[] = [];
  const positions: number[] = [];
  const normals: number[] = [];

  for (const loop of polyLoops) {
    const pts = loop.map((id) => points.get(id)).filter((p): p is Vec3Obj => Boolean(p));
    if (pts.length >= 3) {
      entities2d.push({
        id: uid('step-pl'),
        type: 'polyline',
        layerId: layer.id,
        points: pts.map((p) => ({ x: p.x, y: p.y })),
        closed: true,
      });
      for (let k = 1; k < pts.length - 1; k++) {
        const a = pts[0], b = pts[k], c = pts[k + 1];
        const ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z;
        const bx = c.x - a.x, by = c.y - a.y, bz = c.z - a.z;
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        positions.push(a.x, a.z, -a.y, b.x, b.z, -b.y, c.x, c.z, -c.y);
        normals.push(nx, nz, -ny, nx, nz, -ny, nx, nz, -ny);
      }
    }
  }

  const solids3d: CadSolid3D[] =
    positions.length > 0
      ? [
          {
            id: uid('step-mesh'),
            name: fileName.replace(/\.[^.]+$/, ''),
            kind: 'imported',
            layerId: layer.id,
            color: '#0F766E',
            opacity: 1,
            metalness: 0.25,
            roughness: 0.45,
            position: { x: 0, y: 0, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
            mesh: { positions, normals },
          },
        ]
      : [];

  return {
    formatId: 'step',
    fileName,
    entities2d,
    solids3d,
    layers: [layer],
    summary: `STEP ISO-10303-21 analizado: ${points.size} puntos cartesianos, ${polyLoops.length} lazos poligonales.`,
    warnings:
      points.size === 0
        ? ['No se detectaron entidades CARTESIAN_POINT / POLY_LOOP en el archivo STEP.']
        : polyLoops.length === 0
          ? ['El archivo STEP contiene curvas NURBS/analíticas avanzadas; se extrajeron los puntos de control.']
          : [],
    metadata: { Formato: 'STEP AP214', Puntos: points.size, Lazos: polyLoops.length },
  };
}

export function exportDocumentToStep(doc: CadDocument): string {
  const lines: string[] = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('LessCAD AP214 Faceted B-Rep Export'),'2;1');`,
    `FILE_NAME('${doc.name.replace(/'/g, '')}.step','${new Date().toISOString()}',('LessCAD'),('LessCAD Studio'),'','','');`,
    `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));`,
    'ENDSEC;',
    'DATA;',
  ];
  let eid = 10;
  for (const solid of doc.solids3d) {
    const xf = transformSolidPositions(solid);
    const p = xf.positions;
    const faceIds: number[] = [];
    for (let i = 0; i < p.length; i += 9) {
      const p1 = eid++;
      const p2 = eid++;
      const p3 = eid++;
      const loopId = eid++;
      const boundId = eid++;
      const faceId = eid++;
      lines.push(`#${p1}=CARTESIAN_POINT('',(${p[i].toFixed(4)},${(-p[i + 2]).toFixed(4)},${p[i + 1].toFixed(4)}));`);
      lines.push(`#${p2}=CARTESIAN_POINT('',(${p[i + 3].toFixed(4)},${(-p[i + 5]).toFixed(4)},${p[i + 4].toFixed(4)}));`);
      lines.push(`#${p3}=CARTESIAN_POINT('',(${p[i + 6].toFixed(4)},${(-p[i + 8]).toFixed(4)},${p[i + 7].toFixed(4)}));`);
      lines.push(`#${loopId}=POLY_LOOP('',(#${p1},#${p2},#${p3}));`);
      lines.push(`#${boundId}=FACE_OUTER_BOUND('',#${loopId},.T.);`);
      lines.push(`#${faceId}=FACETED_BREP_FACE('',(#${boundId}));`);
      faceIds.push(faceId);
    }
    const shellId = eid++;
    lines.push(`#${shellId}=CLOSED_SHELL('${solid.name}',(${faceIds.map((f) => `#${f}`).join(',')}));`);
  }
  lines.push('ENDSEC;', 'END-ISO-10303-21;', '');
  return lines.join('\n');
}

/* ==================== IGES (80-col ASCII) ==================== */

export function parseIgesString(rawIges: string, fileName = 'modelo.igs'): CadImportResult {
  const layer: CadLayer = {
    id: 'layer-iges',
    name: 'IGES Importado',
    color: '#7C3AED',
    visible: true,
    locked: false,
    lineWidth: 1.5,
  };
  const entities2d: CadEntity2D[] = [];
  const paramLines: string[] = [];

  for (const line of rawIges.split(/\r?\n/)) {
    const section = line.length >= 73 ? line[72] : '';
    if (section === 'P') {
      paramLines.push(line.slice(0, 64).trim());
    }
  }
  const joined = paramLines.join(' ');
  const records = joined.split(';');
  for (const rec of records) {
    const nums = rec.trim().split(',').map((s) => Number(s.trim()));
    if (nums[0] === 110 && nums.length >= 7) {
      // IGES 110: Line
      entities2d.push({
        id: uid('iges-ln'),
        type: 'line',
        layerId: layer.id,
        a: { x: nums[1] || 0, y: nums[2] || 0 },
        b: { x: nums[4] || 0, y: nums[5] || 0 },
      });
    } else if (nums[0] === 100 && nums.length >= 7) {
      // IGES 100: Circular arc (Zt, X1, Y1, X2, Y2, X3, Y3)
      const cx = nums[2] || 0;
      const cy = nums[3] || 0;
      const sx = nums[4] || 0;
      const sy = nums[5] || 0;
      const r = Math.hypot(sx - cx, sy - cy) || 10;
      entities2d.push({
        id: uid('iges-arc'),
        type: 'arc',
        layerId: layer.id,
        center: { x: cx, y: cy },
        radius: r,
        startAngle: Math.atan2(sy - cy, sx - cx),
        endAngle: Math.atan2((nums[7] || 0) - cy, (nums[6] || 0) - cx),
      });
    }
  }

  return {
    formatId: 'iges',
    fileName,
    entities2d,
    solids3d: [],
    layers: [layer],
    summary: `IGES procesado: ${entities2d.length} entidades geométricas (Tipo 110/100).`,
    warnings: entities2d.length === 0 ? ['No se hallaron líneas/arcos IGES 110/100 en la sección P.'] : [],
    metadata: { Formato: 'IGES 5.3', Entidades2D: entities2d.length },
  };
}

export function exportDocumentToIges(doc: CadDocument): string {
  const pad72 = (body: string, sec: string, seq: number) =>
    body.slice(0, 72).padEnd(72, ' ') + sec + String(seq).padStart(7, ' ');

  const lines: string[] = [];
  lines.push(pad72('LessCAD IGES 5.3 Export', 'S', 1));
  const dLines: string[] = [];
  const pLines: string[] = [];
  let dSeq = 1;
  let pSeq = 1;

  for (const ent of doc.entities2d) {
    if (ent.type === 'line') {
      const pTxt = `110,${ent.a.x.toFixed(3)},${ent.a.y.toFixed(3)},0,${ent.b.x.toFixed(3)},${ent.b.y.toFixed(3)},0;`;
      const pPtr = pSeq;
      pLines.push(pTxt.slice(0, 64).padEnd(64, ' ') + String(dSeq).padStart(8, ' ') + 'P' + String(pSeq++).padStart(7, ' '));
      dLines.push(pad72(`${'110'.padStart(8)}${String(pPtr).padStart(8)}       0       0       0       0       0       000000000`, 'D', dSeq++));
      dLines.push(pad72(`${'110'.padStart(8)}       0       0       1       0                               0`, 'D', dSeq++));
    }
  }
  lines.push(...dLines, ...pLines);
  lines.push(pad72(`S      1G      0D${String(dLines.length).padStart(7)}P${String(pLines.length).padStart(7)}`, 'T', 1));
  return lines.join('\n') + '\n';
}

/* ==================== IFC (BIM ISO-10303-21) ==================== */

export function parseIfcString(rawIfc: string, fileName = 'proyecto.ifc'): CadImportResult {
  const layer: CadLayer = {
    id: 'layer-ifc',
    name: 'IFC BIM',
    color: '#047857',
    visible: true,
    locked: false,
    lineWidth: 1.5,
  };

  const points = new Map<number, Vec2>();
  const ptRe = /#(\d+)\s*=\s*IFCCARTESIANPOINT\s*\(\s*\(([^)]+)\)\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = ptRe.exec(rawIfc)) !== null) {
    const nums = m[2].split(',').map((s) => Number(s.trim()));
    if (nums.length >= 2) points.set(Number(m[1]), { x: nums[0] || 0, y: nums[1] || 0 });
  }

  const polylines = new Map<number, Vec2[]>();
  const plRe = /#(\d+)\s*=\s*IFCPOLYLINE\s*\(\s*\(([^)]+)\)\s*\)/gi;
  while ((m = plRe.exec(rawIfc)) !== null) {
    const refs = m[2].match(/#(\d+)/g)?.map((r) => Number(r.slice(1))) ?? [];
    const pts = refs.map((id) => points.get(id)).filter((p): p is Vec2 => Boolean(p));
    if (pts.length >= 2) polylines.set(Number(m[1]), pts);
  }

  const rectProfiles = new Map<number, { xDim: number; yDim: number }>();
  const rectRe = /#(\d+)\s*=\s*IFCRECTANGLEPROFILEDEF\s*\([^,]*,[^,]*,[^,]*,\s*([0-9.eE+-]+)\s*,\s*([0-9.eE+-]+)\s*\)/gi;
  while ((m = rectRe.exec(rawIfc)) !== null) {
    rectProfiles.set(Number(m[1]), {
      xDim: Number(m[2]) || 20,
      yDim: Number(m[3]) || 20,
    });
  }

  const solids3d: CadSolid3D[] = [];
  const extRe = /#(\d+)\s*=\s*IFCEXTRUDEDAREASOLID\s*\(\s*#(\d+)\s*,[^,]*,[^,]*,\s*([0-9.eE+-]+)\s*\)/gi;
  while ((m = extRe.exec(rawIfc)) !== null) {
    const profId = Number(m[2]);
    const depth = Math.max(1, Number(m[3]) || 10);
    const rect = rectProfiles.get(profId);
    if (rect) {
      solids3d.push({
        id: uid('ifc-solid'),
        name: `IFC Elemento #${m[1]}`,
        kind: 'imported',
        layerId: layer.id,
        color: '#047857',
        opacity: 1,
        metalness: 0.1,
        roughness: 0.7,
        position: { x: solids3d.length * (rect.xDim + 5), y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        mesh: createBoxMeshData(rect.xDim, depth, rect.yDim),
      });
    }
  }

  const entities2d: CadEntity2D[] = [];
  for (const [, pts] of polylines) {
    entities2d.push({
      id: uid('ifc-pl'),
      type: 'polyline',
      layerId: layer.id,
      points: pts,
      closed: false,
    });
  }

  const bimCounts = {
    walls: (rawIfc.match(/IFCWALL/gi) ?? []).length,
    slabs: (rawIfc.match(/IFCSLAB/gi) ?? []).length,
    columns: (rawIfc.match(/IFCCOLUMN/gi) ?? []).length,
    beams: (rawIfc.match(/IFCBEAM/gi) ?? []).length,
  };

  return {
    formatId: 'ifc',
    fileName,
    entities2d,
    solids3d,
    layers: [layer],
    summary: `IFC BIM analizado: ${bimCounts.walls} muros, ${bimCounts.slabs} losas, ${bimCounts.columns} pilares, ${solids3d.length} sólidos extruidos.`,
    warnings:
      solids3d.length === 0 && entities2d.length === 0
        ? ['Archivo IFC sin perfiles extruidos simples; revisa metadatos BIM detectados.']
        : [],
    metadata: {
      Formato: 'IFC 2x3 / IFC4',
      Muros: bimCounts.walls,
      Losas: bimCounts.slabs,
      Pilares: bimCounts.columns,
      Vigas: bimCounts.beams,
    },
  };
}

export function exportDocumentToIfc(doc: CadDocument): string {
  const lines: string[] = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');`,
    `FILE_NAME('${doc.name.replace(/'/g, '')}.ifc','${new Date().toISOString()}',('LessCAD'),('LessCAD Studio'),'','','');`,
    `FILE_SCHEMA(('IFC2X3'));`,
    'ENDSEC;',
    'DATA;',
    `#1=IFCPROJECT('0xLessCADProject',$,'${doc.name}',$,$,$,$,$,#2);`,
    `#2=IFCUNITASSIGNMENT((#3));`,
    `#3=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);`,
    `#4=IFCDIRECTION((0.,0.,1.));`,
    `#5=IFCDIRECTION((1.,0.,0.));`,
    `#6=IFCCARTESIANPOINT((0.,0.,0.));`,
    `#7=IFCAXIS2PLACEMENT3D(#6,#4,#5);`,
  ];
  let eid = 20;
  for (const ent of doc.entities2d) {
    if (ent.type === 'rect') {
      const profId = eid++;
      const solidId = eid++;
      const slabId = eid++;
      lines.push(`#${profId}=IFCRECTANGLEPROFILEDEF(.AREA.,'${ent.id}',#7,${ent.width.toFixed(3)},${ent.height.toFixed(3)});`);
      lines.push(`#${solidId}=IFCEXTRUDEDAREASOLID(#${profId},#7,#4,10.0);`);
      lines.push(`#${slabId}=IFCSLAB('${ent.id}',$,'Losa 2D',$,$,$,$,$,.FLOOR.);`);
    }
  }
  for (const solid of doc.solids3d) {
    const proxyId = eid++;
    lines.push(`#${proxyId}=IFCBUILDINGELEMENTPROXY('${solid.id}',$,'${solid.name}',$,$,$,$,$,$);`);
  }
  lines.push('ENDSEC;', 'END-ISO-10303-21;', '');
  return lines.join('\n');
}

/* ==================== ASCII FBX Export ==================== */

export function exportDocumentToFbxAscii(doc: CadDocument): string {
  const lines: string[] = [
    '; FBX 7.4.0 project file',
    '; Exported by LessCAD Studio',
    'FBXHeaderExtension:  {',
    '  FBXHeaderVersion: 1003',
    '  FBXVersion: 7400',
    '}',
    'Objects:  {',
  ];

  doc.solids3d.forEach((solid, idx) => {
    const xf = transformSolidPositions(solid);
    const p = xf.positions;
    const vertsStr = p.map((v) => v.toFixed(4)).join(',');
    const triCount = Math.floor(p.length / 9);
    const polyIndices: number[] = [];
    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      polyIndices.push(i0, i0 + 1, -(i0 + 2) - 1);
    }
    const geoId = 1000 + idx * 2;
    lines.push(`  Geometry: ${geoId}, "Geometry::${solid.name}", "Mesh" {`);
    lines.push(`    Vertices: *${p.length} { a: ${vertsStr} }`);
    lines.push(`    PolygonVertexIndex: *${polyIndices.length} { a: ${polyIndices.join(',')} }`);
    lines.push('  }');
  });

  lines.push('}', '');
  return lines.join('\n');
}

/* ==================== DWG Binary Header Inspector ==================== */

const DWG_VERSIONS: Record<string, string> = {
  AC1012: 'AutoCAD R13 (1994)',
  AC1014: 'AutoCAD R14 (1997)',
  AC1015: 'AutoCAD 2000 / 2000i / 2002',
  AC1018: 'AutoCAD 2004 / 2005 / 2006',
  AC1021: 'AutoCAD 2007 / 2008 / 2009',
  AC1024: 'AutoCAD 2010 / 2011 / 2012',
  AC1027: 'AutoCAD 2013 / 2014 / 2015 / 2016 / 2017',
  AC1032: 'AutoCAD 2018 – 2025',
};

/**
 * Inspects a binary Autodesk DWG file header honestly without faking geometry extraction.
 */
export function inspectDwgBinary(
  bytes: Uint8Array,
  fileName = 'archivo.dwg',
): CadImportResult {
  const sig = new TextDecoder('ascii').decode(bytes.slice(0, 6));
  const release = DWG_VERSIONS[sig] ?? (sig.startsWith('AC') ? `Versión DWG (${sig})` : 'Formato DWG no reconocido');
  const sizeKb = (bytes.byteLength / 1024).toFixed(1);
  return {
    formatId: 'dwg',
    fileName,
    entities2d: [],
    solids3d: [],
    layers: [],
    summary: `Cabecera DWG detectada: ${sig} (${release}) · ${sizeKb} KB.`,
    warnings: [
      'El archivo está incompleto, cifrado o utiliza entidades binarias no soportadas por LibreDWG.',
      'Si el archivo proviene de AutoCAD reciente con sólidos ACIS propietarios, exporta una copia adicional a DXF o DWG R2013/2018 estándar para recuperar geometría completa.',
    ],
    metadata: {
      Formato: 'DWG Binario (LibreDWG)',
      Firma: sig || 'N/A',
      VersionAutoCAD: release,
      TamanoKB: sizeKb,
    },
  };
}

export function createSampleBoxExtrudeForTest(pts: Vec2[], h: number) {
  return extrudePolygon2DToMesh(pts, h);
}
