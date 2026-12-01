import { performCsgBoolean } from './csg';
import { getPolygonVertices, uid } from './geometry2d';
import {
  createBoxMeshData,
  createCylinderMeshData,
  extrudePolygon2DToMesh,
} from './mesh3d';
import type { CadDocument, CadLayer, CadSolid3D } from './types';

const INDEX_KEY = 'lesscad:project-index:v1';
const DOC_PREFIX = 'lesscad:doc:v1:';
const ACTIVE_ID_KEY = 'lesscad:active-doc:v1';
const AUTOSAVE_KEY = 'lesscad:autosave-recovery:v1';
const IDB_NAME = 'lesscad-db';
const IDB_STORE = 'projects';

export interface CadProjectMeta {
  id: string;
  name: string;
  updatedAt: number;
  units: CadDocument['units'];
  entityCount: number;
  solidCount: number;
}

export function createDefaultLayers(): CadLayer[] {
  return [
    {
      id: 'layer-0',
      name: '0 · Estructura',
      color: '#0B0F19',
      visible: true,
      locked: false,
      lineWidth: 1.8,
    },
    {
      id: 'layer-axes',
      name: 'Ejes y Guías',
      color: '#1E40AF',
      visible: true,
      locked: false,
      lineWidth: 1.1,
    },
    {
      id: 'layer-dims',
      name: 'Cotas y Textos',
      color: '#0F766E',
      visible: true,
      locked: false,
      lineWidth: 1.2,
    },
    {
      id: 'layer-solids',
      name: 'Volúmenes 3D',
      color: '#B45309',
      visible: true,
      locked: false,
      lineWidth: 1.5,
    },
  ];
}

export function createBlankCadDocument(name = 'Proyecto Nuevo'): CadDocument {
  const layers = createDefaultLayers();
  return {
    id: uid('proj'),
    name,
    updatedAt: Date.now(),
    units: 'cm',
    gridSpacing: 10,
    snap: {
      enabled: true,
      grid: true,
      endpoint: true,
      midpoint: true,
      center: true,
      quadrant: true,
      intersection: true,
      perpendicular: false,
      ortho: false,
    },
    activeLayerId: layers[0].id,
    layers,
    entities2d: [],
    solids3d: [],
    viewMode: '2d',
    projection: 'perspective',
    shading: 'shaded',
    subObjectMode: 'object',
    sectionPlane: {
      enabled: false,
      axis: 'y',
      offset: 15,
      invert: false,
    },
  };
}

export function createPavilionStarterDocument(): CadDocument {
  const doc = createBlankCadDocument('Pabellón Reticular 2D/3D');
  doc.id = 'starter-pavilion';

  // 2D Floor plan: outer plinth, interior hex pavilion, entrance columns, dimensions, hatch
  const hexPoly = getPolygonVertices({
    id: 'tmp-hex',
    type: 'polygon',
    layerId: 'layer-0',
    center: { x: 0, y: 0 },
    radius: 34,
    sides: 6,
    rotation: Math.PI / 6,
  });

  doc.entities2d = [
    {
      id: 'pav-plinth',
      type: 'rect',
      layerId: 'layer-0',
      x: -55,
      y: -45,
      width: 110,
      height: 90,
    },
    {
      id: 'pav-hex',
      type: 'polygon',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 34,
      sides: 6,
      rotation: Math.PI / 6,
    },
    {
      id: 'pav-oculus-2d',
      type: 'circle',
      layerId: 'layer-axes',
      center: { x: 0, y: 0 },
      radius: 14,
    },
    {
      id: 'pav-axis-x',
      type: 'line',
      layerId: 'layer-axes',
      a: { x: -65, y: 0 },
      b: { x: 65, y: 0 },
    },
    {
      id: 'pav-axis-y',
      type: 'line',
      layerId: 'layer-axes',
      a: { x: 0, y: -55 },
      b: { x: 0, y: 55 },
    },
    {
      id: 'pav-hatch',
      type: 'hatch',
      layerId: 'layer-axes',
      boundary: hexPoly,
      pattern: 'diagonal',
      spacing: 6,
      opacity: 0.35,
    },
    {
      id: 'pav-dim-w',
      type: 'dimension',
      layerId: 'layer-dims',
      a: { x: -55, y: -45 },
      b: { x: 55, y: -45 },
      offset: -12,
    },
    {
      id: 'pav-dim-h',
      type: 'dimension',
      layerId: 'layer-dims',
      a: { x: 55, y: -45 },
      b: { x: 55, y: 45 },
      offset: 12,
    },
    {
      id: 'pav-label',
      type: 'text',
      layerId: 'layer-dims',
      position: { x: -52, y: 38 },
      text: 'PLANTA PABELLÓN · ÓCULO Ø28 cm',
      fontSize: 4.5,
    },
  ];

  // 3D Solids extruded from the floor plan
  const plinthMesh = createBoxMeshData(110, 4, 90);
  const canopyMesh = extrudePolygon2DToMesh(hexPoly, 8, 0.72);
  const colPositions: Array<[number, number]> = [
    [-42, -32],
    [42, -32],
    [-42, 32],
    [42, 32],
  ];

  const solids: CadSolid3D[] = [
    {
      id: 'pav-3d-plinth',
      name: 'Basamento 110×90',
      kind: 'box',
      layerId: 'layer-solids',
      color: '#CBD5E1',
      opacity: 1,
      metalness: 0.08,
      roughness: 0.78,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      mesh: plinthMesh,
      sourceEntityId: 'pav-plinth',
    },
    {
      id: 'pav-3d-canopy',
      name: 'Cubierta Hexagonal',
      kind: 'extrude',
      layerId: 'layer-solids',
      color: '#1E40AF',
      opacity: 0.92,
      metalness: 0.18,
      roughness: 0.42,
      position: { x: 0, y: 26, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      mesh: canopyMesh,
      sourceEntityId: 'pav-hex',
    },
    ...colPositions.map(([cx, cz], idx): CadSolid3D => ({
      id: `pav-3d-col-${idx}`,
      name: `Pilar P${idx + 1}`,
      kind: 'cylinder',
      layerId: 'layer-0',
      color: '#475569',
      opacity: 1,
      metalness: 0.35,
      roughness: 0.45,
      position: { x: cx, y: 4, z: cz },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      mesh: createCylinderMeshData(2.6, 2.8, 22, 18),
    })),
  ];

  doc.solids3d = solids;
  return doc;
}

export function createMechanicalBracketStarterDocument(): CadDocument {
  const doc = createBlankCadDocument('Soporte Mecánico con Taladro CSG');
  doc.id = 'starter-bracket';
  doc.units = 'mm';
  doc.gridSpacing = 5;

  doc.entities2d = [
    {
      id: 'mech-base',
      type: 'rect',
      layerId: 'layer-0',
      x: -40,
      y: -25,
      width: 80,
      height: 50,
    },
    {
      id: 'mech-bore',
      type: 'circle',
      layerId: 'layer-axes',
      center: { x: 0, y: 0 },
      radius: 12,
    },
    {
      id: 'mech-dim',
      type: 'dimension',
      layerId: 'layer-dims',
      a: { x: -40, y: -25 },
      b: { x: 40, y: -25 },
      offset: -10,
    },
  ];

  const block = createBoxMeshData(60, 24, 40);
  const bore = createCylinderMeshData(11, 11, 34, 16);
  const csgMesh = performCsgBoolean(
    block,
    { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } },
    bore,
    { position: { x: 0, y: -4, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } },
    'subtract',
  );

  doc.solids3d = [
    {
      id: 'mech-csg-block',
      name: 'Bloque Taladrado CSG',
      kind: 'csg',
      layerId: 'layer-solids',
      color: '#0F766E',
      opacity: 1,
      metalness: 0.45,
      roughness: 0.38,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      mesh: csgMesh,
    },
  ];

  return doc;
}

/* ==================== IndexedDB + localStorage Persistence ==================== */

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutDocument(doc: CadDocument): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(doc);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbGetDocument(id: string): Promise<CadDocument | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve((req.result as CadDocument) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbDeleteDocument(id: string): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function metaFromDoc(doc: CadDocument): CadProjectMeta {
  return {
    id: doc.id,
    name: doc.name,
    updatedAt: doc.updatedAt,
    units: doc.units,
    entityCount: doc.entities2d.length,
    solidCount: doc.solids3d.length,
  };
}

export function listSavedProjectMetas(): CadProjectMeta[] {
  try {
    const raw = window.localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveProjectIndex(metas: CadProjectMeta[]): void {
  try {
    window.localStorage.setItem(INDEX_KEY, JSON.stringify(metas));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveCadDocumentLocal(doc: CadDocument): void {
  const stamped: CadDocument = { ...doc, updatedAt: Date.now() };
  try {
    window.localStorage.setItem(`${DOC_PREFIX}${stamped.id}`, JSON.stringify(stamped));
    window.localStorage.setItem(ACTIVE_ID_KEY, stamped.id);
    const existing = listSavedProjectMetas().filter((m) => m.id !== stamped.id);
    saveProjectIndex([metaFromDoc(stamped), ...existing].slice(0, 24));
  } catch {
    // Fall back to IndexedDB silently
  }
  void idbPutDocument(stamped);
}

export function loadCadDocumentSync(id: string): CadDocument | null {
  try {
    const raw = window.localStorage.getItem(`${DOC_PREFIX}${id}`);
    if (!raw) return null;
    return JSON.parse(raw) as CadDocument;
  } catch {
    return null;
  }
}

export async function loadCadDocument(id: string): Promise<CadDocument | null> {
  const fromLocal = loadCadDocumentSync(id);
  if (fromLocal) return fromLocal;
  return idbGetDocument(id);
}

export function deleteCadProject(id: string): void {
  try {
    window.localStorage.removeItem(`${DOC_PREFIX}${id}`);
    const next = listSavedProjectMetas().filter((m) => m.id !== id);
    saveProjectIndex(next);
  } catch {
    // ignore
  }
  void idbDeleteDocument(id);
}

export function saveAutosaveRecoverySnapshot(doc: CadDocument): void {
  try {
    window.localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ ...doc, updatedAt: Date.now() }));
  } catch {
    // ignore
  }
}

export function loadAutosaveRecoverySnapshot(): CadDocument | null {
  try {
    const raw = window.localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CadDocument;
  } catch {
    return null;
  }
}

export function ensureStarterProjectsAndLoadInitial(): {
  activeDoc: CadDocument;
  history: CadProjectMeta[];
} {
  let metas = listSavedProjectMetas();
  if (metas.length === 0) {
    const pavilion = createPavilionStarterDocument();
    const bracket = createMechanicalBracketStarterDocument();
    saveCadDocumentLocal(bracket);
    saveCadDocumentLocal(pavilion);
    metas = listSavedProjectMetas();
    return { activeDoc: pavilion, history: metas };
  }

  let activeId: string | null = null;
  try {
    activeId = window.localStorage.getItem(ACTIVE_ID_KEY);
  } catch {
    activeId = null;
  }

  const targetId = activeId ?? metas[0]?.id;
  const loaded = targetId ? loadCadDocumentSync(targetId) : null;
  if (loaded) return { activeDoc: loaded, history: metas };

  const fallback = createPavilionStarterDocument();
  saveCadDocumentLocal(fallback);
  return { activeDoc: fallback, history: listSavedProjectMetas() };
}
