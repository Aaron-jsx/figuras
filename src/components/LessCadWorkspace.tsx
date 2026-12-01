import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Circle,
  Command,
  Copy,
  FlipHorizontal2,
  FolderKanban,
  Grid2x2,
  Highlighter,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  Move,
  Move3d,
  MoveHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Pentagon,
  Plus,
  Redo2,
  Rotate3d,
  RotateCw,
  Ruler,
  Scale,
  Scale3d,
  Scissors,
  SlidersHorizontal,
  Spline,
  Square,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { booleanPolygons2D } from '../cad/boolean2d';
import {
  createBlankCadDocument,
  ensureStarterProjectsAndLoadInitial,
  loadCadDocumentSync,
  saveAutosaveRecoverySnapshot,
  saveCadDocumentLocal,
} from '../cad/cadStorage';
import { runCsgBooleanAsync } from '../cad/cadWorker';
import { parseCadCommand } from '../cad/commandParser';
import { entityToClosedPolygon, uid } from '../cad/geometry2d';
import {
  createBoxMeshData,
  createCylinderMeshData,
  createSphereMeshData,
  createTorusMeshData,
  extrudePolygon2DToMesh,
  loftProfiles2DToMesh,
  revolveProfile2DToMesh,
  sweepProfileAlongPath,
  translateMeshSubRegion,
} from '../cad/mesh3d';
import type {
  CadDocument,
  CadEntity2D,
  CadImportResult,
  CadSolid3D,
  CadTool2D,
  Vec3Obj,
} from '../cad/types';
import {
  type GraphicsQualityPreset,
  loadSavedGraphicsQuality,
  saveGraphicsQuality,
} from '../scene/graphicsProfile';
import { CadCanvas2D } from './cad/CadCanvas2D';
import { CadCommandBar } from './cad/CadCommandBar';
import {
  type CadCommandAction,
  CadCommandPalette,
} from './cad/CadCommandPalette';
import { CadFileDialog } from './cad/CadFileDialog';
import { CadInspectorPanel } from './cad/CadInspectorPanel';
import {
  type CadGizmoMode,
  CadViewport3D,
  type SubObjectSelection,
} from './cad/CadViewport3D';

export interface LessCadWorkspaceProps {
  onFullscreenChange?: (active: boolean) => void;
}

const TOOL_GROUPS: Array<{
  title: string;
  items: Array<{
    id: CadTool2D;
    label: string;
    short: string;
    icon: typeof Minus;
  }>;
}> = [
  {
    title: 'Dibujo',
    items: [
      { id: 'select', label: 'Seleccionar', short: 'Sel', icon: MousePointer2 },
      { id: 'line', label: 'Línea (LINE)', short: 'Lín', icon: Minus },
      { id: 'polyline', label: 'Polilínea', short: 'Polilín', icon: PenTool },
      { id: 'rect', label: 'Rectángulo', short: 'Rect', icon: Square },
      { id: 'circle', label: 'Círculo', short: 'Círc', icon: Circle },
      { id: 'arc', label: 'Arco 3 pts', short: 'Arco', icon: RotateCw },
      { id: 'ellipse', label: 'Elipse', short: 'Elip', icon: Circle },
      { id: 'polygon', label: 'Polígono', short: 'Políg', icon: Pentagon },
      { id: 'bezier', label: 'Bézier / Spline', short: 'Spline', icon: Spline },
    ],
  },
  {
    title: 'Anotación',
    items: [
      { id: 'dimension', label: 'Acotación', short: 'Cota', icon: Ruler },
      { id: 'text', label: 'Texto', short: 'Texto', icon: Type },
      { id: 'hatch', label: 'Sombreado', short: 'Hatch', icon: Highlighter },
      { id: 'measure', label: 'Medir dist.', short: 'Medir', icon: MoveHorizontal },
    ],
  },
  {
    title: 'Modificar',
    items: [
      { id: 'move', label: 'Desplazar', short: 'Mover', icon: Move },
      { id: 'copy', label: 'Copiar', short: 'Copiar', icon: Copy },
      { id: 'rotate', label: 'Rotar 90°', short: 'Rotar', icon: RotateCw },
      { id: 'scale', label: 'Escalar ×1.25', short: 'Escala', icon: Scale },
      { id: 'mirror', label: 'Reflejar', short: 'Reflej', icon: FlipHorizontal2 },
      { id: 'trim', label: 'Recortar', short: 'Recort', icon: Scissors },
      { id: 'extend', label: 'Extender', short: 'Extend', icon: Maximize2 },
    ],
  },
];

const PRIMITIVE_ACTIONS: Array<{
  id: 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus';
  label: string;
}> = [
  { id: 'box', label: 'Caja' },
  { id: 'cylinder', label: 'Cilindro' },
  { id: 'sphere', label: 'Esfera' },
  { id: 'cone', label: 'Cono' },
  { id: 'torus', label: 'Toro' },
];

export function LessCadWorkspace({
  onFullscreenChange,
}: LessCadWorkspaceProps = {}) {
  const initial = useMemo(() => ensureStarterProjectsAndLoadInitial(), []);
  const [doc, setDoc] = useState<CadDocument>(initial.activeDoc);
  const [openTabs, setOpenTabs] = useState<Array<{ id: string; name: string }>>(() => {
    const ids = [initial.activeDoc.id];
    for (const meta of initial.history) {
      if (!ids.includes(meta.id) && ids.length < 4) ids.push(meta.id);
    }
    return ids.map((id) => ({
      id,
      name:
        id === initial.activeDoc.id
          ? initial.activeDoc.name
          : initial.history.find((h) => h.id === id)?.name ?? 'Proyecto',
    }));
  });

  const [undoStack, setUndoStack] = useState<CadDocument[]>([]);
  const [redoStack, setRedoStack] = useState<CadDocument[]>([]);
  const [tool, setTool] = useState<CadTool2D>('select');
  const [gizmoMode, setGizmoMode] = useState<CadGizmoMode>('translate');
  const [polygonSides, setPolygonSides] = useState<number>(6);
  const [selected2DIds, setSelected2DIds] = useState<string[]>([]);
  const [selectedSolidIds, setSelectedSolidIds] = useState<string[]>(() =>
    initial.activeDoc.solids3d[0] ? [initial.activeDoc.solids3d[0].id] : [],
  );
  const [subObject, setSubObject] = useState<SubObjectSelection | null>(null);
  const [fitSeq, setFitSeq] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>(
    `Proyecto "${initial.activeDoc.name}" listo (${initial.activeDoc.units})`,
  );
  const [fileDialogOpen, setFileDialogOpen] = useState<boolean>(false);
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState<boolean>(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState<boolean>(false);
  const [csgBusy, setCsgBusy] = useState<boolean>(false);
  const [qualityPreset, setQualityPreset] = useState<GraphicsQualityPreset>(() =>
    loadSavedGraphicsQuality(),
  );

  // Collapsible & resizable desktop side panels + studio fullscreen
  const [leftCollapsed, setLeftCollapsed] = useState<boolean>(false);
  const [rightCollapsed, setRightCollapsed] = useState<boolean>(false);
  const [leftWidth, setLeftWidth] = useState<number>(178);
  const [rightWidth, setRightWidth] = useState<number>(296);
  const [studioFullscreen, setStudioFullscreen] = useState<boolean>(false);

  useEffect(() => {
    onFullscreenChange?.(studioFullscreen);
  }, [studioFullscreen, onFullscreenChange]);

  // Keep active tab title in sync with doc name
  useEffect(() => {
    setOpenTabs((prev) => {
      const exists = prev.some((t) => t.id === doc.id);
      if (!exists) return [...prev, { id: doc.id, name: doc.name }];
      return prev.map((t) => (t.id === doc.id ? { ...t, name: doc.name } : t));
    });
  }, [doc.id, doc.name]);

  // Autosave to IndexedDB + localStorage (1.2s debounce)
  const autosaveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => {
      saveCadDocumentLocal(doc);
      saveAutosaveRecoverySnapshot(doc);
    }, 1200);
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, [doc]);

  const commitDoc = useCallback(
    (updater: (prev: CadDocument) => CadDocument, nextStatus?: string) => {
      setDoc((prev) => {
        const next = updater(prev);
        setUndoStack((st) => [...st.slice(-39), prev]);
        setRedoStack([]);
        return next;
      });
      if (nextStatus) setStatusMessage(nextStatus);
    },
    [],
  );

  const handleSwitchProjectTab = useCallback(
    (targetId: string) => {
      if (targetId === doc.id) return;
      saveCadDocumentLocal(doc);
      const loaded = loadCadDocumentSync(targetId);
      if (!loaded) {
        setStatusMessage('No se encontró la copia local de esa pestaña.');
        return;
      }
      setUndoStack([]);
      setRedoStack([]);
      setDoc(loaded);
      setSelected2DIds([]);
      setSelectedSolidIds(loaded.solids3d[0] ? [loaded.solids3d[0].id] : []);
      setSubObject(null);
      setFitSeq((n) => n + 1);
      setStatusMessage(`Proyecto "${loaded.name}" activado`);
    },
    [doc],
  );

  const handleCreateTab = useCallback(() => {
    saveCadDocumentLocal(doc);
    const fresh = createBlankCadDocument(`Diseño ${openTabs.length + 1}`);
    saveCadDocumentLocal(fresh);
    setUndoStack([]);
    setRedoStack([]);
    setDoc(fresh);
    setOpenTabs((prev) => [...prev, { id: fresh.id, name: fresh.name }]);
    setSelected2DIds([]);
    setSelectedSolidIds([]);
    setSubObject(null);
    setFitSeq((n) => n + 1);
    setStatusMessage(`Nuevo proyecto "${fresh.name}" creado`);
  }, [doc, openTabs.length]);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      if (openTabs.length <= 1) return;
      const nextTabs = openTabs.filter((t) => t.id !== tabId);
      setOpenTabs(nextTabs);
      if (tabId === doc.id && nextTabs[0]) {
        handleSwitchProjectTab(nextTabs[0].id);
      }
    },
    [doc.id, handleSwitchProjectTab, openTabs],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prevStack) => {
      if (prevStack.length === 0) return prevStack;
      const last = prevStack[prevStack.length - 1];
      setRedoStack((r) => [...r, doc]);
      setDoc(last);
      setStatusMessage('Deshecho');
      return prevStack.slice(0, -1);
    });
  }, [doc]);

  const handleRedo = useCallback(() => {
    setRedoStack((prevRedo) => {
      if (prevRedo.length === 0) return prevRedo;
      const next = prevRedo[prevRedo.length - 1];
      setUndoStack((u) => [...u, doc]);
      setDoc(next);
      setStatusMessage('Rehecho');
      return prevRedo.slice(0, -1);
    });
  }, [doc]);

  const handleDeleteSelected = useCallback(() => {
    if (selected2DIds.length === 0 && selectedSolidIds.length === 0) return;
    commitDoc(
      (prev) => ({
        ...prev,
        entities2d: prev.entities2d.filter((e) => !selected2DIds.includes(e.id)),
        solids3d: prev.solids3d.filter((s) => !selectedSolidIds.includes(s.id)),
      }),
      'Elementos seleccionados eliminados',
    );
    setSelected2DIds([]);
    setSelectedSolidIds([]);
    setSubObject(null);
  }, [commitDoc, selected2DIds, selectedSolidIds]);

  const handleGroupSelected = useCallback(() => {
    if (selected2DIds.length < 2) return;
    const gid = uid('grp');
    commitDoc(
      (prev) => ({
        ...prev,
        entities2d: prev.entities2d.map((e) =>
          selected2DIds.includes(e.id) ? { ...e, groupId: gid } : e,
        ),
      }),
      `Agrupadas ${selected2DIds.length} entidades`,
    );
  }, [commitDoc, selected2DIds]);

  const handleTransformSolid = useCallback(
    (solidId: string, position: Vec3Obj, rotation: Vec3Obj, scale: Vec3Obj) => {
      commitDoc(
        (prev) => ({
          ...prev,
          solids3d: prev.solids3d.map((s) =>
            s.id === solidId ? { ...s, position, rotation, scale } : s,
          ),
        }),
        `Transformación aplicada (${position.x}, ${position.y}, ${position.z})`,
      );
    },
    [commitDoc],
  );

  const handleExtrudeSelected = useCallback(
    (height = 24, taper = 1) => {
      const candidates = doc.entities2d.filter((e) => selected2DIds.includes(e.id));
      const source =
        candidates.find((e) => entityToClosedPolygon(e) !== null) ??
        doc.entities2d.find((e) => entityToClosedPolygon(e) !== null);
      if (!source) {
        setStatusMessage(
          'Selecciona un perfil 2D cerrado (rectángulo, círculo o polígono) para extruir.',
        );
        return;
      }
      const poly = entityToClosedPolygon(source)!;
      const mesh = extrudePolygon2DToMesh(poly, height, taper);
      const solid: CadSolid3D = {
        id: uid('ext'),
        name: `Extrusión (${height} ${doc.units})`,
        kind: 'extrude',
        layerId: 'layer-solids',
        color: '#1E40AF',
        opacity: 1,
        metalness: 0.16,
        roughness: 0.45,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        mesh,
        sourceEntityId: source.id,
      };
      commitDoc(
        (prev) => ({
          ...prev,
          viewMode: '3d',
          solids3d: [...prev.solids3d, solid],
        }),
        `Sólido extruido H=${height} ${doc.units}`,
      );
      setSelectedSolidIds([solid.id]);
    },
    [commitDoc, doc.entities2d, doc.units, selected2DIds],
  );

  const handleRevolveSelected = useCallback(
    (angleDeg = 360) => {
      const source =
        doc.entities2d.find((e) => selected2DIds.includes(e.id)) ??
        doc.entities2d[0];
      const poly = source ? entityToClosedPolygon(source) : null;
      const profile =
        poly && poly.length >= 3
          ? poly.slice(0, Math.min(poly.length, 16)).map((p) => ({
              x: Math.abs(p.x) + 12,
              y: p.y + 20,
            }))
          : [
              { x: 10, y: 0 },
              { x: 24, y: 0 },
              { x: 18, y: 26 },
              { x: 10, y: 26 },
            ];
      const mesh = revolveProfile2DToMesh(profile, angleDeg, 28);
      const solid: CadSolid3D = {
        id: uid('rev'),
        name: `Revolución ${angleDeg}°`,
        kind: 'revolve',
        layerId: 'layer-solids',
        color: '#0F766E',
        opacity: 1,
        metalness: 0.28,
        roughness: 0.4,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        mesh,
      };
      commitDoc(
        (prev) => ({ ...prev, viewMode: '3d', solids3d: [...prev.solids3d, solid] }),
        `Revolución ${angleDeg}° generada`,
      );
      setSelectedSolidIds([solid.id]);
    },
    [commitDoc, doc.entities2d, selected2DIds],
  );

  const handleSweepSelected = useCallback(
    (height = 28) => {
      const source =
        doc.entities2d.find((e) => selected2DIds.includes(e.id)) ??
        doc.entities2d.find((e) => entityToClosedPolygon(e) !== null);
      const poly = source ? entityToClosedPolygon(source) : null;
      const section =
        poly ?? [
          { x: -4, y: -4 },
          { x: 4, y: -4 },
          { x: 4, y: 4 },
          { x: -4, y: 4 },
        ];
      const mesh = sweepProfileAlongPath(section, [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: height * 0.45, z: 0 },
        { x: 14, y: height * 0.85, z: 8 },
        { x: 24, y: height, z: 12 },
      ]);
      const solid: CadSolid3D = {
        id: uid('swp'),
        name: 'Barrido 3D',
        kind: 'sweep',
        layerId: 'layer-solids',
        color: '#B45309',
        opacity: 1,
        metalness: 0.2,
        roughness: 0.48,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        mesh,
      };
      commitDoc(
        (prev) => ({ ...prev, viewMode: '3d', solids3d: [...prev.solids3d, solid] }),
        'Barrido 3D generado',
      );
      setSelectedSolidIds([solid.id]);
    },
    [commitDoc, doc.entities2d, selected2DIds],
  );

  const handleLoftSelected = useCallback(
    (height = 30) => {
      const closedPolys = doc.entities2d
        .filter((e) => selected2DIds.includes(e.id))
        .map((e) => entityToClosedPolygon(e))
        .filter((p): p is NonNullable<typeof p> => p !== null);

      const profiles =
        closedPolys.length >= 2
          ? closedPolys.map((pts, idx) => ({
              points: pts,
              y: idx * height,
            }))
          : [
              {
                points: [
                  { x: -20, y: -20 },
                  { x: 20, y: -20 },
                  { x: 20, y: 20 },
                  { x: -20, y: 20 },
                ],
                y: 0,
              },
              {
                points: [
                  { x: -10, y: -14 },
                  { x: 14, y: -10 },
                  { x: 10, y: 14 },
                  { x: -14, y: 10 },
                ],
                y: height,
              },
            ];
      const mesh = loftProfiles2DToMesh(profiles, 28);
      const solid: CadSolid3D = {
        id: uid('loft'),
        name: 'Transición Loft 3D',
        kind: 'loft',
        layerId: 'layer-solids',
        color: '#4338CA',
        opacity: 1,
        metalness: 0.22,
        roughness: 0.44,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        mesh,
      };
      commitDoc(
        (prev) => ({ ...prev, viewMode: '3d', solids3d: [...prev.solids3d, solid] }),
        'Transición Loft 3D generada',
      );
      setSelectedSolidIds([solid.id]);
    },
    [commitDoc, doc.entities2d, selected2DIds],
  );

  const handleAddPrimitive3D = useCallback(
    (kind: 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus') => {
      const offset = (doc.solids3d.length % 4) * 18 - 18;
      const mesh =
        kind === 'box'
          ? createBoxMeshData(28, 24, 28)
          : kind === 'cylinder'
            ? createCylinderMeshData(14, 14, 30, 28)
            : kind === 'sphere'
              ? createSphereMeshData(16, 24, 16)
              : kind === 'cone'
                ? createCylinderMeshData(0, 16, 32, 24)
                : createTorusMeshData(16, 5, 24, 14);
      const labels = {
        box: 'Prisma Rectangular',
        cylinder: 'Cilindro',
        sphere: 'Esfera',
        cone: 'Cono',
        torus: 'Toroide',
      };
      const solid: CadSolid3D = {
        id: uid(kind),
        name: `${labels[kind]} #${doc.solids3d.length + 1}`,
        kind,
        layerId: 'layer-solids',
        color: '#1E40AF',
        opacity: 1,
        metalness: 0.25,
        roughness: 0.45,
        position: { x: offset, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        mesh,
      };
      commitDoc(
        (prev) => ({ ...prev, viewMode: '3d', solids3d: [...prev.solids3d, solid] }),
        `${labels[kind]} añadido a la escena 3D`,
      );
      setSelectedSolidIds([solid.id]);
    },
    [commitDoc, doc.solids3d.length],
  );

  const handleBoolean2D = useCallback(
    (op: 'union' | 'intersect' | 'subtract') => {
      const polys = doc.entities2d
        .filter((e) => selected2DIds.includes(e.id))
        .map((e) => ({ id: e.id, pts: entityToClosedPolygon(e) }))
        .filter((item): item is { id: string; pts: NonNullable<typeof item.pts> } => item.pts !== null);
      if (polys.length < 2) {
        setStatusMessage('Selecciona 2 figuras 2D cerradas para la operación booleana.');
        return;
      }
      const loops = booleanPolygons2D(polys[0].pts, polys[1].pts, op);
      if (loops.length === 0) {
        setStatusMessage('La operación booleana 2D resultó vacía.');
        return;
      }
      const created: CadEntity2D[] = loops.map((pts) => ({
        id: uid('bool2d'),
        type: 'polyline',
        layerId: doc.activeLayerId,
        points: pts,
        closed: true,
      }));
      commitDoc(
        (prev) => ({
          ...prev,
          entities2d: [
            ...prev.entities2d.filter(
              (e) => e.id !== polys[0].id && e.id !== polys[1].id,
            ),
            ...created,
          ],
        }),
        `Booleana 2D (${op}) completada`,
      );
      setSelected2DIds(created.map((c) => c.id));
    },
    [commitDoc, doc.activeLayerId, doc.entities2d, selected2DIds],
  );

  const handleCsg3D = useCallback(
    async (op: 'union' | 'intersect' | 'subtract') => {
      if (selectedSolidIds.length < 2) {
        setStatusMessage('Selecciona 2 sólidos 3D (clic + Shift o desde el Árbol).');
        return;
      }
      const sA = doc.solids3d.find((s) => s.id === selectedSolidIds[0]);
      const sB = doc.solids3d.find((s) => s.id === selectedSolidIds[1]);
      if (!sA || !sB) return;
      setCsgBusy(true);
      setStatusMessage(`Calculando booleana CSG 3D (${op})…`);
      try {
        const resultMesh = await runCsgBooleanAsync(
          sA.mesh,
          { position: sA.position, rotation: sA.rotation, scale: sA.scale },
          sB.mesh,
          { position: sB.position, rotation: sB.rotation, scale: sB.scale },
          op,
        );
        const nextSolid: CadSolid3D = {
          id: uid('csg'),
          name: `CSG ${op.toUpperCase()}`,
          kind: 'csg',
          layerId: 'layer-solids',
          color: '#0F766E',
          opacity: 1,
          metalness: 0.35,
          roughness: 0.4,
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
          mesh: resultMesh,
        };
        commitDoc(
          (prev) => ({
            ...prev,
            solids3d: [
              ...prev.solids3d.filter((s) => s.id !== sA.id && s.id !== sB.id),
              nextSolid,
            ],
          }),
          `CSG ${op} completada (${Math.floor(resultMesh.positions.length / 9)} triángulos)`,
        );
        setSelectedSolidIds([nextSolid.id]);
      } catch (err) {
        setStatusMessage(
          err instanceof Error ? err.message : 'Error en booleana CSG 3D',
        );
      } finally {
        setCsgBusy(false);
      }
    },
    [commitDoc, doc.solids3d, selectedSolidIds],
  );

  const handleTranslateSubObject = useCallback(
    (delta: Vec3Obj) => {
      if (!subObject) return;
      commitDoc(
        (prev) => ({
          ...prev,
          solids3d: prev.solids3d.map((s) =>
            s.id === subObject.solidId
              ? {
                  ...s,
                  mesh: translateMeshSubRegion(
                    s.mesh,
                    subObject.anchorPoints,
                    delta,
                    0.5,
                  ),
                }
              : s,
          ),
        }),
        `Sub-objeto (${subObject.mode}) desplazado Δ(${delta.x}, ${delta.y}, ${delta.z})`,
      );
      setSubObject(null);
    },
    [commitDoc, subObject],
  );

  const handleExecuteCommand = useCallback(
    (raw: string) => {
      const res = parseCadCommand(raw, doc.viewMode);
      setStatusMessage(res.message);

      if (res.kind === 'tool' && res.tool) {
        setTool(res.tool);
        if (doc.viewMode !== '2d') {
          setDoc((prev) => ({ ...prev, viewMode: '2d' }));
        }
        return;
      }

      if (res.kind === 'draw_line' && res.points && res.points.length >= 2) {
        const line: CadEntity2D = {
          id: uid('line'),
          type: 'line',
          layerId: doc.activeLayerId,
          a: res.points[0],
          b: res.points[1],
        };
        commitDoc(
          (prev) => ({
            ...prev,
            viewMode: '2d',
            entities2d: [...prev.entities2d, line],
          }),
          res.message,
        );
        setSelected2DIds([line.id]);
        return;
      }

      if (res.kind === 'draw_circle' && res.points?.[0] && res.radius) {
        const circ: CadEntity2D = {
          id: uid('circle'),
          type: 'circle',
          layerId: doc.activeLayerId,
          center: res.points[0],
          radius: res.radius,
        };
        commitDoc(
          (prev) => ({
            ...prev,
            viewMode: '2d',
            entities2d: [...prev.entities2d, circ],
          }),
          res.message,
        );
        setSelected2DIds([circ.id]);
        return;
      }

      if (res.kind === 'draw_rect' && res.points && res.points.length >= 2) {
        const [p1, p2] = res.points;
        const rect: CadEntity2D = {
          id: uid('rect'),
          type: 'rect',
          layerId: doc.activeLayerId,
          x: Math.min(p1.x, p2.x),
          y: Math.min(p1.y, p2.y),
          width: Math.abs(p2.x - p1.x),
          height: Math.abs(p2.y - p1.y),
        };
        commitDoc(
          (prev) => ({
            ...prev,
            viewMode: '2d',
            entities2d: [...prev.entities2d, rect],
          }),
          res.message,
        );
        setSelected2DIds([rect.id]);
        return;
      }

      if (res.kind === 'toggle_ortho') {
        commitDoc((prev) => ({
          ...prev,
          snap: { ...prev.snap, ortho: !prev.snap.ortho },
        }));
        return;
      }
      if (res.kind === 'toggle_grid') {
        commitDoc((prev) => ({
          ...prev,
          snap: { ...prev.snap, grid: !prev.snap.grid },
        }));
        return;
      }
      if (res.kind === 'set_units' && res.units) {
        commitDoc((prev) => ({ ...prev, units: res.units! }));
        return;
      }

      if (res.kind === 'action') {
        switch (res.action) {
          case 'undo':
            handleUndo();
            break;
          case 'redo':
            handleRedo();
            break;
          case 'zoom_fit':
            setFitSeq((n) => n + 1);
            break;
          case 'view_2d':
            setDoc((prev) => ({ ...prev, viewMode: '2d' }));
            break;
          case 'view_3d':
            setDoc((prev) => ({ ...prev, viewMode: '3d' }));
            break;
          case 'extrude':
            handleExtrudeSelected(24, 1);
            break;
          case 'revolve':
            handleRevolveSelected(360);
            break;
          case 'sweep':
            handleSweepSelected(28);
            break;
          case 'loft':
            handleLoftSelected(30);
            break;
          case 'bool2d_union':
            handleBoolean2D('union');
            break;
          case 'bool2d_intersect':
            handleBoolean2D('intersect');
            break;
          case 'bool2d_subtract':
            handleBoolean2D('subtract');
            break;
          case 'csg_union':
            void handleCsg3D('union');
            break;
          case 'csg_intersect':
            void handleCsg3D('intersect');
            break;
          case 'csg_subtract':
            void handleCsg3D('subtract');
            break;
          case 'toggle_section':
            commitDoc((prev) => ({
              ...prev,
              viewMode: '3d',
              sectionPlane: {
                ...prev.sectionPlane,
                enabled: !prev.sectionPlane.enabled,
              },
            }));
            break;
          case 'delete_selected':
            handleDeleteSelected();
            break;
        }
      }
    },
    [
      commitDoc,
      doc.activeLayerId,
      doc.viewMode,
      handleBoolean2D,
      handleCsg3D,
      handleDeleteSelected,
      handleExtrudeSelected,
      handleLoftSelected,
      handleRedo,
      handleRevolveSelected,
      handleSweepSelected,
      handleUndo,
    ],
  );

  // Studio keyboard shortcuts (Ctrl+K, Ctrl+Z, G/R/S gizmo, V 2D/3D, F8 Ortho, Del)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        handleDeleteSelected();
      } else if (e.key === 'F8') {
        e.preventDefault();
        commitDoc(
          (prev) => ({
            ...prev,
            snap: { ...prev.snap, ortho: !prev.snap.ortho },
          }),
          'Modo Ortogonal alternado',
        );
      } else if (doc.viewMode === '3d') {
        const k = e.key.toLowerCase();
        if (k === 'g') setGizmoMode('translate');
        else if (k === 'r') setGizmoMode('rotate');
        else if (k === 's') setGizmoMode('scale');
        else if (k === 'escape') setGizmoMode('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commitDoc, doc.viewMode, handleDeleteSelected, handleRedo, handleUndo]);

  const handleMergeImport = (result: CadImportResult) => {
    commitDoc(
      (prev) => {
        const existingIds = new Set(prev.layers.map((l) => l.id));
        const newLayers = result.layers.filter((l) => !existingIds.has(l.id));
        return {
          ...prev,
          layers: [...prev.layers, ...newLayers],
          entities2d: [...prev.entities2d, ...result.entities2d],
          solids3d: [...prev.solids3d, ...result.solids3d],
          viewMode:
            result.solids3d.length > 0 && result.entities2d.length === 0
              ? '3d'
              : prev.viewMode,
        };
      },
      result.summary,
    );
    setFitSeq((n) => n + 1);
  };

  // Drag resize handlers for desktop left & right docks
  const startResizeLeft = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = leftWidth;
    const onMove = (ev: PointerEvent) => {
      setLeftWidth(Math.max(150, Math.min(280, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startResizeRight = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = rightWidth;
    const onMove = (ev: PointerEvent) => {
      setRightWidth(Math.max(260, Math.min(400, startW - (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Searchable Command Palette actions
  const commandActions = useMemo<CadCommandAction[]>(() => {
    const toolActions: CadCommandAction[] = TOOL_GROUPS.flatMap((grp) =>
      grp.items.map((item) => ({
        id: `tool-${item.id}`,
        label: item.label,
        category: grp.title === 'Modificar' ? 'Modificar' : 'Dibujo 2D',
        keywords: `${item.short} ${item.id}`,
        onRun: () => {
          setTool(item.id);
          setDoc((prev) => ({ ...prev, viewMode: '2d' }));
        },
      })),
    );
    const primActions: CadCommandAction[] = PRIMITIVE_ACTIONS.map((p) => ({
      id: `prim-${p.id}`,
      label: `Añadir ${p.label} 3D`,
      category: 'Modelado 3D',
      keywords: `3d ${p.id}`,
      onRun: () => handleAddPrimitive3D(p.id),
    }));

    return [
      ...toolActions,
      ...primActions,
      {
        id: 'act-extrude',
        label: 'Extruir perfil 2D a sólido 3D',
        category: 'Modelado 3D',
        keywords: 'extrude 3d',
        onRun: () => handleExtrudeSelected(24, 1),
      },
      {
        id: 'act-revolve',
        label: 'Revolución 360°',
        category: 'Modelado 3D',
        onRun: () => handleRevolveSelected(360),
      },
      {
        id: 'act-sweep',
        label: 'Barrido 3D (Sweep)',
        category: 'Modelado 3D',
        onRun: () => handleSweepSelected(28),
      },
      {
        id: 'act-loft',
        label: 'Transición Loft 3D',
        category: 'Modelado 3D',
        onRun: () => handleLoftSelected(30),
      },
      {
        id: 'act-gizmo-g',
        label: 'Gizmo 3D: Mover',
        category: 'Modelado 3D',
        shortcut: 'G',
        onRun: () => {
          setDoc((prev) => ({ ...prev, viewMode: '3d' }));
          setGizmoMode('translate');
        },
      },
      {
        id: 'act-gizmo-r',
        label: 'Gizmo 3D: Rotar',
        category: 'Modelado 3D',
        shortcut: 'R',
        onRun: () => {
          setDoc((prev) => ({ ...prev, viewMode: '3d' }));
          setGizmoMode('rotate');
        },
      },
      {
        id: 'act-gizmo-s',
        label: 'Gizmo 3D: Escalar',
        category: 'Modelado 3D',
        shortcut: 'S',
        onRun: () => {
          setDoc((prev) => ({ ...prev, viewMode: '3d' }));
          setGizmoMode('scale');
        },
      },
      {
        id: 'act-view-2d',
        label: 'Cambiar a Plano 2D',
        category: 'Vista & Precisión',
        onRun: () => setDoc((prev) => ({ ...prev, viewMode: '2d' })),
      },
      {
        id: 'act-view-3d',
        label: 'Cambiar a Vista 3D',
        category: 'Vista & Precisión',
        onRun: () => setDoc((prev) => ({ ...prev, viewMode: '3d' })),
      },
      {
        id: 'act-fit',
        label: 'Encuadrar dibujo completo',
        category: 'Vista & Precisión',
        onRun: () => setFitSeq((n) => n + 1),
      },
      {
        id: 'act-ortho',
        label: 'Alternar Modo Ortogonal',
        category: 'Vista & Precisión',
        shortcut: 'F8',
        onRun: () =>
          commitDoc((prev) => ({
            ...prev,
            snap: { ...prev.snap, ortho: !prev.snap.ortho },
          })),
      },
      {
        id: 'act-fullscreen',
        label: studioFullscreen ? 'Salir de pantalla completa' : 'Modo estudio pantalla completa',
        category: 'Vista & Precisión',
        onRun: () => setStudioFullscreen((v) => !v),
      },
      {
        id: 'act-files',
        label: 'Abrir / Importar DWG, DXF, SVG, OBJ, STL',
        category: 'Archivo',
        keywords: 'dwg dxf export save',
        onRun: () => setFileDialogOpen(true),
      },
      {
        id: 'act-new',
        label: 'Nueva pestaña de proyecto',
        category: 'Archivo',
        onRun: handleCreateTab,
      },
    ];
  }, [
    commitDoc,
    handleAddPrimitive3D,
    handleCreateTab,
    handleExtrudeSelected,
    handleLoftSelected,
    handleRevolveSelected,
    handleSweepSelected,
    studioFullscreen,
  ]);

  return (
    <div
      data-testid="lesscad-workspace"
      className={`flex h-full w-full flex-col bg-[#F1F4F8] text-[#0B0F19] ${
        studioFullscreen ? 'pt-[env(safe-area-inset-top)]' : 'pt-[58px] sm:pt-[64px]'
      }`}
    >
      {/* Multi-project Tab Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-[#F8FAFC] px-2.5 py-1 sm:px-3">
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {openTabs.map((t) => {
            const active = t.id === doc.id;
            return (
              <div
                key={t.id}
                className={`group flex shrink-0 items-center rounded-lg border text-[11px] font-semibold transition-colors ${
                  active
                    ? 'border-slate-900/15 bg-white text-[#0B0F19] shadow-xs'
                    : 'border-transparent bg-transparent text-slate-600 hover:bg-slate-200/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSwitchProjectTab(t.id)}
                  className="max-w-[145px] truncate px-2.5 py-1 text-left"
                >
                  {t.name}
                </button>
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Cerrar pestaña ${t.name}`}
                    onClick={() => handleCloseTab(t.id)}
                    className="mr-1 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={handleCreateTab}
            aria-label="Nueva pestaña de proyecto"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <span className="hidden shrink-0 font-mono-tabular text-[10px] font-medium text-slate-500 sm:inline">
          Autoguardado local · {doc.entities2d.length} 2D / {doc.solids3d.length} 3D
        </span>
      </div>

      {/* Redesigned Studio Ribbon Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-white px-2.5 py-1.5 sm:px-3">
        {/* Left: Files + Command Palette + Project Name + Undo/Redo */}
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFileDialogOpen(true)}
            className="tactile-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0B0F19] px-2.5 text-xs font-semibold text-white sm:min-h-[34px] sm:px-3"
          >
            <FolderKanban className="h-3.5 w-3.5" />
            <span>Archivos</span>
          </button>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Abrir paleta de comandos"
            className="tactile-btn hidden min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:inline-flex"
          >
            <Command className="h-3.5 w-3.5 text-[#1E40AF]" />
            <span>Paleta</span>
            <span className="cad-kbd">⌘K</span>
          </button>

          <input
            type="text"
            aria-label="Nombre del proyecto CAD"
            value={doc.name}
            onChange={(e) =>
              setDoc((prev) => ({ ...prev, name: e.target.value }))
            }
            className="hidden min-w-[120px] max-w-[180px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-[#0B0F19] xl:block"
          />

          <div className="flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              aria-label="Deshacer"
              className="grid h-8 w-8 place-items-center rounded-lg text-slate-700 hover:bg-white disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              aria-label="Rehacer"
              className="grid h-8 w-8 place-items-center rounded-lg text-slate-700 hover:bg-white disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Center: 2D / 3D Switch + 3D Transform Gizmo Selector */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setDoc((prev) => ({ ...prev, viewMode: '2d' }))}
              className={`min-h-[32px] rounded-lg px-2.5 text-xs font-bold sm:px-3 ${
                doc.viewMode === '2d'
                  ? 'bg-[#1E40AF] text-white shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              Plano 2D
            </button>
            <button
              type="button"
              onClick={() => setDoc((prev) => ({ ...prev, viewMode: '3d' }))}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold sm:px-3 ${
                doc.viewMode === '3d'
                  ? 'bg-[#0F766E] text-white shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <Box className="h-3.5 w-3.5" />
              Vista 3D
            </button>
          </div>

          {doc.viewMode === '3d' && (
            <div
              role="group"
              aria-label="Gizmo de transformación 3D"
              className="hidden items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50 p-0.5 md:flex"
            >
              {(
                [
                  { id: 'none', label: 'Libre', icon: MousePointer2 },
                  { id: 'translate', label: 'G Mover', icon: Move3d },
                  { id: 'rotate', label: 'R Rotar', icon: Rotate3d },
                  { id: 'scale', label: 'S Escalar', icon: Scale3d },
                ] as const
              ).map((g) => {
                const Icon = g.icon;
                const active = gizmoMode === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGizmoMode(g.id)}
                    className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold ${
                      active
                        ? 'bg-[#0B0F19] text-white'
                        : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{g.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Precision toggles + Dock & Fullscreen controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              setDoc((prev) => ({
                ...prev,
                snap: { ...prev.snap, enabled: !prev.snap.enabled },
              }))
            }
            aria-pressed={doc.snap.enabled}
            className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2 text-[11px] font-semibold ${
              doc.snap.enabled
                ? 'border-[#1E40AF]/30 bg-[#1E40AF]/10 text-[#1E40AF]'
                : 'border-slate-200 text-slate-500'
            }`}
          >
            <Magnet className="h-3.5 w-3.5" />
            <span className="hidden md:inline">OSNAP</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setDoc((prev) => ({
                ...prev,
                snap: { ...prev.snap, ortho: !prev.snap.ortho },
              }))
            }
            aria-pressed={doc.snap.ortho}
            className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2 text-[11px] font-semibold ${
              doc.snap.ortho
                ? 'border-[#0F766E]/35 bg-[#0F766E]/10 text-[#0F766E]'
                : 'border-slate-200 text-slate-500'
            }`}
          >
            <span className="font-mono-tabular">ORTO</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setDoc((prev) => ({
                ...prev,
                snap: { ...prev.snap, grid: !prev.snap.grid },
              }))
            }
            aria-pressed={doc.snap.grid}
            aria-label="Alternar ajuste a rejilla"
            className={`grid h-[34px] w-[34px] place-items-center rounded-xl border ${
              doc.snap.grid
                ? 'border-[#1E40AF]/30 bg-[#1E40AF]/10 text-[#1E40AF]'
                : 'border-slate-200 text-slate-500'
            }`}
          >
            <Grid2x2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setFitSeq((n) => n + 1)}
            aria-label="Encuadrar dibujo"
            className="grid h-[34px] w-[34px] place-items-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>

          <div className="mx-0.5 hidden h-5 w-px bg-slate-200 lg:block" />

          <button
            type="button"
            onClick={() => setLeftCollapsed((v) => !v)}
            aria-label={leftCollapsed ? 'Mostrar panel izquierdo' : 'Ocultar panel izquierdo'}
            className="hidden h-[34px] w-[34px] place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 lg:grid"
          >
            {leftCollapsed ? (
              <PanelLeftOpen className="h-3.5 w-3.5" />
            ) : (
              <PanelLeftClose className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setRightCollapsed((v) => !v)}
            aria-label={rightCollapsed ? 'Mostrar inspector derecho' : 'Ocultar inspector derecho'}
            className="hidden h-[34px] w-[34px] place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 lg:grid"
          >
            {rightCollapsed ? (
              <PanelRightOpen className="h-3.5 w-3.5" />
            ) : (
              <PanelRightClose className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setStudioFullscreen((v) => !v)}
            aria-label={studioFullscreen ? 'Salir de pantalla completa' : 'Estudio pantalla completa'}
            className={`grid h-[34px] w-[34px] place-items-center rounded-xl border ${
              studioFullscreen
                ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {studioFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Main Resizable 3-Column Workstation */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left Collapsible & Resizable Tool Dock (Desktop) */}
        {!leftCollapsed && (
          <>
            <aside
              aria-label="Herramientas CAD"
              style={{ width: leftWidth }}
              className="cad-scroll hidden shrink-0 flex-col gap-3 overflow-y-auto border-r border-slate-200 bg-white p-2 lg:flex"
            >
              {doc.viewMode === '3d' && (
                <div className="space-y-1 border-b border-slate-100 pb-2">
                  <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-[#0F766E]">
                    Primitivas 3D
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    {PRIMITIVE_ACTIONS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleAddPrimitive3D(p.id)}
                        className="tactile-btn flex min-h-[34px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[10px] font-semibold text-[#0B0F19] hover:bg-slate-100"
                      >
                        + {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {TOOL_GROUPS.map((grp) => (
                <div key={grp.title} className="space-y-1">
                  <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {grp.title}
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    {grp.items.map((item) => {
                      const Icon = item.icon;
                      const active = tool === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setTool(item.id);
                            if (doc.viewMode !== '2d') {
                              setDoc((prev) => ({ ...prev, viewMode: '2d' }));
                            }
                          }}
                          title={item.label}
                          aria-label={item.label}
                          className={`tactile-btn flex min-h-[40px] flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1 text-[10px] font-semibold ${
                            active
                              ? 'border-[#1E40AF] bg-[#1E40AF] text-white shadow-sm'
                              : 'border-slate-200/80 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate max-w-full">{item.short}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {tool === 'polygon' && (
                <label className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-[11px]">
                  <span className="block font-semibold text-slate-600">Lados polígono</span>
                  <input
                    type="number"
                    min={3}
                    max={24}
                    value={polygonSides}
                    onChange={(e) =>
                      setPolygonSides(Math.min(24, Math.max(3, Number(e.target.value) || 6)))
                    }
                    className="font-mono-tabular mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                  />
                </label>
              )}
            </aside>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Redimensionar barra de herramientas"
              onPointerDown={startResizeLeft}
              className="hidden w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[#1E40AF]/30 lg:block"
            />
          </>
        )}

        {/* Mobile Tools Drawer */}
        {mobileToolsOpen && (
          <div className="fixed inset-0 z-50 flex bg-slate-900/40 lg:hidden">
            <div className="cad-scroll flex h-full w-[272px] flex-col overflow-y-auto bg-white p-3 shadow-2xl">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-[#0B0F19]">Herramientas 2D / 3D</span>
                <button
                  type="button"
                  onClick={() => setMobileToolsOpen(false)}
                  aria-label="Cerrar herramientas"
                  className="grid h-10 w-10 place-items-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-3">
                {TOOL_GROUPS.map((grp) => (
                  <div key={grp.title} className="space-y-1">
                    <p className="text-[10px] font-bold uppercase text-slate-400">
                      {grp.title}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {grp.items.map((item) => {
                        const Icon = item.icon;
                        const active = tool === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setTool(item.id);
                              setDoc((prev) => ({ ...prev, viewMode: '2d' }));
                              setMobileToolsOpen(false);
                            }}
                            aria-label={item.label}
                            className={`flex min-h-[44px] items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold ${
                              active
                                ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{item.short}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex-1" onClick={() => setMobileToolsOpen(false)} />
          </div>
        )}

        {/* Center Viewport (2D Vector Canvas or 3D Solid Viewport) */}
        <main className="relative min-w-0 flex-1 overflow-hidden">
          {doc.viewMode === '2d' ? (
            <CadCanvas2D
              doc={doc}
              tool={tool}
              selectedIds={selected2DIds}
              polygonSides={polygonSides}
              fitSeq={fitSeq}
              onSelectIds={setSelected2DIds}
              onCommitEntities={(nextEntities, selectIds, msg) => {
                commitDoc(
                  (prev) => ({ ...prev, entities2d: nextEntities }),
                  msg,
                );
                if (selectIds) setSelected2DIds(selectIds);
              }}
              onStatusChange={setStatusMessage}
              onQuickExtrude={() => handleExtrudeSelected(24, 1)}
              onQuickGroup={handleGroupSelected}
              onQuickDelete={handleDeleteSelected}
            />
          ) : (
            <CadViewport3D
              doc={doc}
              selectedSolidIds={selectedSolidIds}
              gizmoMode={gizmoMode}
              qualityPreset={qualityPreset}
              fitSeq={fitSeq}
              onSelectSolidIds={setSelectedSolidIds}
              onSelectSubObject={setSubObject}
              onTransformSolid={handleTransformSolid}
            />
          )}
        </main>

        {/* Right Resizable & Collapsible Inspector Rail (Desktop) */}
        {!rightCollapsed && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Redimensionar inspector"
              onPointerDown={startResizeRight}
              className="hidden w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[#1E40AF]/30 lg:block"
            />
            <aside
              style={{ width: rightWidth }}
              className="hidden shrink-0 border-l border-slate-200 bg-white lg:block"
            >
              <CadInspectorPanel
                doc={doc}
                selected2DIds={selected2DIds}
                selectedSolidIds={selectedSolidIds}
                subObject={subObject}
                csgBusy={csgBusy}
                qualityPreset={qualityPreset}
                onChangeQualityPreset={(p) => {
                  setQualityPreset(p);
                  saveGraphicsQuality(p);
                }}
                onSelect2DIds={(ids, focusView) => {
                  setSelected2DIds(ids);
                  if (focusView && doc.viewMode !== '2d') {
                    setDoc((prev) => ({ ...prev, viewMode: '2d' }));
                  }
                }}
                onSelectSolidIds={(ids, focusView) => {
                  setSelectedSolidIds(ids);
                  if (focusView && doc.viewMode !== '3d') {
                    setDoc((prev) => ({ ...prev, viewMode: '3d' }));
                  }
                }}
                onUpdateDoc={(updater) => commitDoc(updater)}
                onExtrudeSelected={handleExtrudeSelected}
                onRevolveSelected={handleRevolveSelected}
                onSweepSelected={handleSweepSelected}
                onLoftSelected={handleLoftSelected}
                onAddPrimitive3D={handleAddPrimitive3D}
                onBoolean2D={handleBoolean2D}
                onCsg3D={handleCsg3D}
                onTranslateSubObject={handleTranslateSubObject}
                onDeleteSelected={handleDeleteSelected}
                onGroupSelected={handleGroupSelected}
              />
            </aside>
          </>
        )}

        {/* Mobile Inspector Drawer */}
        {mobileInspectorOpen && (
          <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 lg:hidden">
            <div className="flex-1" onClick={() => setMobileInspectorOpen(false)} />
            <div className="flex h-full w-[min(330px,88vw)] flex-col bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
                <span className="text-xs font-bold">Inspector CAD</span>
                <button
                  type="button"
                  onClick={() => setMobileInspectorOpen(false)}
                  aria-label="Cerrar inspector"
                  className="grid h-10 w-10 place-items-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1">
                <CadInspectorPanel
                  doc={doc}
                  selected2DIds={selected2DIds}
                  selectedSolidIds={selectedSolidIds}
                  subObject={subObject}
                  csgBusy={csgBusy}
                  qualityPreset={qualityPreset}
                  onChangeQualityPreset={(p) => {
                    setQualityPreset(p);
                    saveGraphicsQuality(p);
                  }}
                  onSelect2DIds={(ids, focusView) => {
                    setSelected2DIds(ids);
                    if (focusView) {
                      setDoc((prev) => ({ ...prev, viewMode: '2d' }));
                      setMobileInspectorOpen(false);
                    }
                  }}
                  onSelectSolidIds={(ids, focusView) => {
                    setSelectedSolidIds(ids);
                    if (focusView) {
                      setDoc((prev) => ({ ...prev, viewMode: '3d' }));
                      setMobileInspectorOpen(false);
                    }
                  }}
                  onUpdateDoc={(updater) => commitDoc(updater)}
                  onExtrudeSelected={handleExtrudeSelected}
                  onRevolveSelected={handleRevolveSelected}
                  onSweepSelected={handleSweepSelected}
                  onLoftSelected={handleLoftSelected}
                  onAddPrimitive3D={handleAddPrimitive3D}
                  onBoolean2D={handleBoolean2D}
                  onCsg3D={handleCsg3D}
                  onTranslateSubObject={handleTranslateSubObject}
                  onDeleteSelected={handleDeleteSelected}
                  onGroupSelected={handleGroupSelected}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Ergonomic Action Bar (>=44px touch targets) */}
      <div className="flex items-center justify-around gap-1.5 border-t border-slate-200 bg-white px-2 py-1.5 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileToolsOpen(true)}
          className="tactile-btn inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-[#0B0F19]"
        >
          <PenTool className="h-4 w-4 text-[#1E40AF]" />
          <span>Herram.</span>
        </button>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="tactile-btn inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-[#0B0F19]"
        >
          <Command className="h-4 w-4 text-slate-700" />
          <span>Comandos</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileInspectorOpen(true)}
          className="tactile-btn inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0B0F19] text-xs font-semibold text-white"
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>Inspector</span>
        </button>
      </div>

      {/* Bottom Command Line & Status Bar */}
      <CadCommandBar
        statusMessage={statusMessage}
        onExecuteCommand={handleExecuteCommand}
      />

      {/* Searchable Command Palette (Ctrl/Cmd+K) */}
      <CadCommandPalette
        open={paletteOpen}
        actions={commandActions}
        onClose={() => setPaletteOpen(false)}
      />

      {/* Project & File Formats Dialog */}
      <CadFileDialog
        open={fileDialogOpen}
        doc={doc}
        onLoadDocument={(nextDoc, msg) => {
          setUndoStack([]);
          setRedoStack([]);
          setDoc(nextDoc);
          setSelected2DIds([]);
          setSelectedSolidIds(nextDoc.solids3d[0] ? [nextDoc.solids3d[0].id] : []);
          setFitSeq((n) => n + 1);
          setStatusMessage(msg);
        }}
        onMergeImport={handleMergeImport}
        onClose={() => setFileDialogOpen(false)}
      />
    </div>
  );
}
