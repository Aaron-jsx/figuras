import { useMemo, useState } from 'react';
import {
  Box,
  Compass,
  Eye,
  EyeOff,
  FolderTree,
  Gauge,
  Layers,
  Lock,
  PenTool,
  Plus,
  Scissors,
  Sliders,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  entityLengthAndArea,
  entityToClosedPolygon,
  uid,
} from '../../cad/geometry2d';
import { computeMeshMetrics } from '../../cad/mesh3d';
import type {
  CadDocument,
  CadEntity2D,
  CadLayer,
  CadProjectionMode,
  CadShadingMode,
  CadSolid3D,
  CadSubObjectMode,
  CadUnit,
  Vec3Obj,
} from '../../cad/types';
import type { GraphicsQualityPreset } from '../../scene/graphicsProfile';
import type { SubObjectSelection } from './CadViewport3D';

export interface CadInspectorPanelProps {
  doc: CadDocument;
  selected2DIds: string[];
  selectedSolidIds: string[];
  subObject: SubObjectSelection | null;
  csgBusy: boolean;
  qualityPreset: GraphicsQualityPreset;
  onChangeQualityPreset: (preset: GraphicsQualityPreset) => void;
  onSelect2DIds: (ids: string[], focusView?: boolean) => void;
  onSelectSolidIds: (ids: string[], focusView?: boolean) => void;
  onUpdateDoc: (updater: (prev: CadDocument) => CadDocument) => void;
  onExtrudeSelected: (height: number, taper: number) => void;
  onRevolveSelected: (angleDeg: number) => void;
  onSweepSelected: (height: number) => void;
  onLoftSelected: (height: number) => void;
  onAddPrimitive3D: (kind: 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus') => void;
  onBoolean2D: (op: 'union' | 'intersect' | 'subtract') => void;
  onCsg3D: (op: 'union' | 'intersect' | 'subtract') => void;
  onTranslateSubObject: (delta: Vec3Obj) => void;
  onDeleteSelected: () => void;
  onGroupSelected: () => void;
}

type TabId = 'tree' | 'props' | 'model3d' | 'layers' | 'config';

const LAYER_COLORS = [
  '#0B0F19',
  '#1E40AF',
  '#0F766E',
  '#B45309',
  '#B91C1C',
  '#6D28D9',
];

const QUALITY_OPTIONS: Array<{
  id: GraphicsQualityPreset;
  label: string;
  desc: string;
}> = [
  { id: 'auto', label: 'Auto GPU', desc: 'Adaptado al hardware' },
  { id: 'high', label: 'Alta', desc: 'PMREM + DPR 2×' },
  { id: 'balanced', label: 'Media', desc: 'Equilibrio Vega/Móvil' },
  { id: 'performance', label: 'Fluida', desc: 'Máximo 60 FPS' },
];

export function CadInspectorPanel({
  doc,
  selected2DIds,
  selectedSolidIds,
  subObject,
  csgBusy,
  qualityPreset,
  onChangeQualityPreset,
  onSelect2DIds,
  onSelectSolidIds,
  onUpdateDoc,
  onExtrudeSelected,
  onRevolveSelected,
  onSweepSelected,
  onLoftSelected,
  onAddPrimitive3D,
  onBoolean2D,
  onCsg3D,
  onTranslateSubObject,
  onDeleteSelected,
  onGroupSelected,
}: CadInspectorPanelProps) {
  const [tab, setTab] = useState<TabId>('props');
  const [extrudeH, setExtrudeH] = useState(24);
  const [extrudeTaper, setExtrudeTaper] = useState(1);
  const [revolveDeg, setRevolveDeg] = useState(360);
  const [subDelta, setSubDelta] = useState<Vec3Obj>({ x: 0, y: 4, z: 0 });
  const [newLayerName, setNewLayerName] = useState('');

  const selected2D = useMemo(
    () => doc.entities2d.filter((e) => selected2DIds.includes(e.id)),
    [doc.entities2d, selected2DIds],
  );
  const selectedSolids = useMemo(
    () => doc.solids3d.filter((s) => selectedSolidIds.includes(s.id)),
    [doc.solids3d, selectedSolidIds],
  );

  const primary2D: CadEntity2D | null = selected2D[0] ?? null;
  const primarySolid: CadSolid3D | null = selectedSolids[0] ?? null;

  const metrics2D = useMemo(() => {
    if (!primary2D) return null;
    return entityLengthAndArea(primary2D);
  }, [primary2D]);

  const metrics3D = useMemo(() => {
    if (!primarySolid) return null;
    return computeMeshMetrics(primarySolid.mesh);
  }, [primarySolid]);

  const canExtrude = selected2D.some((e) => entityToClosedPolygon(e) !== null);

  const handleAddLayer = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newLayerName.trim();
    if (!clean) return;
    const layer: CadLayer = {
      id: uid('layer'),
      name: clean,
      color: LAYER_COLORS[doc.layers.length % LAYER_COLORS.length],
      visible: true,
      locked: false,
      lineWidth: 1.4,
    };
    onUpdateDoc((prev) => ({
      ...prev,
      layers: [...prev.layers, layer],
      activeLayerId: layer.id,
    }));
    setNewLayerName('');
  };

  const updatePrimarySolid = (patch: Partial<CadSolid3D>) => {
    if (!primarySolid) return;
    onUpdateDoc((prev) => ({
      ...prev,
      solids3d: prev.solids3d.map((s) =>
        s.id === primarySolid.id ? { ...s, ...patch } : s,
      ),
    }));
  };

  return (
    <div className="flex h-full flex-col bg-white text-[#0B0F19]">
      {/* Tab switcher */}
      <div className="grid grid-cols-5 gap-0.5 border-b border-slate-200 p-1">
        {(
          [
            { id: 'tree', label: 'Árbol', icon: FolderTree },
            { id: 'props', label: 'Datos', icon: Sliders },
            { id: 'model3d', label: '3D/CSG', icon: Box },
            { id: 'layers', label: 'Capas', icon: Layers },
            { id: 'config', label: 'Ajustes', icon: Compass },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`tactile-btn flex min-h-[38px] flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[10px] font-semibold ${
                active
                  ? 'bg-[#0B0F19] text-white'
                  : 'text-slate-600 tactile-hover'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="truncate max-w-full">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable panel body */}
      <div className="cad-scroll flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {tab === 'tree' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0B0F19]">
                  <Box className="h-3.5 w-3.5 text-[#0F766E]" />
                  Sólidos 3D ({doc.solids3d.length})
                </p>
                <span className="font-mono-tabular text-[10px] text-slate-400">
                  Shift+clic multi
                </span>
              </div>
              {doc.solids3d.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-2.5 text-center text-[11px] text-slate-500">
                  Sin sólidos 3D aún. Extruye un perfil 2D o añade primitivas.
                </p>
              ) : (
                <div className="space-y-1">
                  {doc.solids3d.map((s) => {
                    const sel = selectedSolidIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={(e) => {
                          if (e.shiftKey) {
                            onSelectSolidIds(
                              sel
                                ? selectedSolidIds.filter((id) => id !== s.id)
                                : [...selectedSolidIds, s.id],
                              true,
                            );
                          } else {
                            onSelectSolidIds([s.id], true);
                          }
                        }}
                        className={`flex min-h-[34px] w-full items-center justify-between gap-2 rounded-lg border px-2 text-left text-[11px] font-semibold ${
                          sel
                            ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E]'
                            : 'border-slate-200 bg-white text-[#0B0F19] hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-sm border border-slate-900/15"
                            style={{ backgroundColor: s.color }}
                          />
                          <span className="truncate">{s.name}</span>
                        </span>
                        <span className="font-mono-tabular shrink-0 text-[9px] uppercase opacity-70">
                          {s.kind}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-1.5 border-t border-slate-100 pt-2">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0B0F19]">
                <PenTool className="h-3.5 w-3.5 text-[#1E40AF]" />
                Entidades 2D ({doc.entities2d.length})
              </p>
              {doc.entities2d.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-2.5 text-center text-[11px] text-slate-500">
                  Plano 2D vacío.
                </p>
              ) : (
                <div className="max-h-56 space-y-1 overflow-y-auto pr-0.5 cad-scroll">
                  {doc.entities2d.map((ent, idx) => {
                    const sel = selected2DIds.includes(ent.id);
                    const layer = doc.layers.find((l) => l.id === ent.layerId);
                    return (
                      <button
                        key={ent.id}
                        type="button"
                        onClick={(e) => {
                          if (e.shiftKey) {
                            onSelect2DIds(
                              sel
                                ? selected2DIds.filter((id) => id !== ent.id)
                                : [...selected2DIds, ent.id],
                              true,
                            );
                          } else {
                            onSelect2DIds([ent.id], true);
                          }
                        }}
                        className={`flex min-h-[32px] w-full items-center justify-between gap-2 rounded-lg border px-2 text-left text-[11px] font-medium ${
                          sel
                            ? 'border-[#1E40AF] bg-[#1E40AF]/10 font-semibold text-[#1E40AF]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">
                          #{idx + 1} · {ent.type.toUpperCase()}
                        </span>
                        <span className="truncate font-mono-tabular text-[9px] text-slate-400">
                          {layer?.name ?? '0'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'props' && (
          <>
            {/* Selection summary */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#0B0F19]">
                  Selección actual
                </span>
                <span className="font-mono-tabular text-[11px] font-bold text-[#1E40AF]">
                  {selected2D.length} 2D · {selectedSolids.length} 3D
                </span>
              </div>
              {(selected2D.length > 0 || selectedSolids.length > 0) && (
                <div className="mt-2 flex gap-1.5">
                  {selected2D.length >= 2 && (
                    <button
                      type="button"
                      onClick={onGroupSelected}
                      className="tactile-btn flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Agrupar 2D
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onDeleteSelected}
                    className="tactile-btn inline-flex items-center justify-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Eliminar
                  </button>
                </div>
              )}
            </div>

            {/* 2D Entity Inspector */}
            {primary2D && metrics2D ? (
              <div className="space-y-2 rounded-xl border border-slate-200 p-2.5">
                <p className="font-mono-tabular text-[10px] font-bold uppercase text-[#1E40AF]">
                  Entidad 2D · {primary2D.type}
                </p>
                <div className="grid grid-cols-2 gap-2 font-mono-tabular">
                  <div className="rounded-lg bg-slate-50 p-2">
                    <div className="text-[10px] text-slate-500">Longitud / Perím.</div>
                    <div className="font-bold text-[#0B0F19]">
                      {metrics2D.length.toFixed(2)} {doc.units}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <div className="text-[10px] text-slate-500">Área</div>
                    <div className="font-bold text-[#0B0F19]">
                      {metrics2D.area > 0
                        ? `${metrics2D.area.toFixed(2)} ${doc.units}²`
                        : 'Abierta'}
                    </div>
                  </div>
                </div>

                {/* Layer reassignment */}
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600">Capa</span>
                  <select
                    value={primary2D.layerId}
                    onChange={(e) => {
                      const nextLayer = e.target.value;
                      onUpdateDoc((prev) => ({
                        ...prev,
                        entities2d: prev.entities2d.map((ent) =>
                          selected2DIds.includes(ent.id)
                            ? { ...ent, layerId: nextLayer }
                            : ent,
                        ),
                      }));
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium"
                  >
                    {doc.layers.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>

                {selected2D.length >= 2 && (
                  <div className="space-y-1.5 border-t border-slate-100 pt-2">
                    <p className="text-[11px] font-semibold text-slate-700">
                      Booleanas 2D (2 perfiles cerrados)
                    </p>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => onBoolean2D('union')}
                        className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold hover:bg-slate-100"
                      >
                        Unión
                      </button>
                      <button
                        type="button"
                        onClick={() => onBoolean2D('intersect')}
                        className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold hover:bg-slate-100"
                      >
                        Intersec.
                      </button>
                      <button
                        type="button"
                        onClick={() => onBoolean2D('subtract')}
                        className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold hover:bg-slate-100"
                      >
                        Diferencia
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : !primarySolid ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-[11px] text-slate-500">
                Haz clic en cualquier entidad 2D o sólido 3D para consultar medidas exactas, capa, volumen y transformaciones.
              </p>
            ) : null}

            {/* 3D Solid Inspector */}
            {primarySolid && metrics3D && (
              <div className="space-y-2.5 rounded-xl border border-slate-200 p-2.5">
                <p className="font-mono-tabular text-[10px] font-bold uppercase text-[#0F766E]">
                  Sólido 3D · {primarySolid.kind}
                </p>
                <input
                  type="text"
                  aria-label="Nombre del sólido 3D"
                  value={primarySolid.name}
                  onChange={(e) => updatePrimarySolid({ name: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                />

                <div className="grid grid-cols-2 gap-2 font-mono-tabular">
                  <div className="rounded-lg bg-slate-50 p-2">
                    <div className="text-[10px] text-slate-500">Volumen</div>
                    <div className="font-bold text-[#0B0F19]">
                      {metrics3D.volume.toFixed(1)} {doc.units}³
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <div className="text-[10px] text-slate-500">Área sup.</div>
                    <div className="font-bold text-[#0B0F19]">
                      {metrics3D.surfaceArea.toFixed(1)} {doc.units}²
                    </div>
                  </div>
                  <div className="col-span-2 rounded-lg bg-slate-50 px-2 py-1.5 text-[10px] text-slate-600">
                    Triángulos: <strong>{metrics3D.triangleCount}</strong> · Dim:{' '}
                    {(metrics3D.bounds.max.x - metrics3D.bounds.min.x).toFixed(1)}×
                    {(metrics3D.bounds.max.y - metrics3D.bounds.min.y).toFixed(1)}×
                    {(metrics3D.bounds.max.z - metrics3D.bounds.min.z).toFixed(1)} {doc.units}
                  </div>
                </div>

                {/* Transform Position XYZ */}
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">
                    Posición ({doc.units})
                  </span>
                  <div className="grid grid-cols-3 gap-1 font-mono-tabular">
                    {(['x', 'y', 'z'] as const).map((axis) => (
                      <label key={axis} className="block">
                        <span className="text-[10px] uppercase text-slate-400">
                          {axis}
                        </span>
                        <input
                          type="number"
                          step={1}
                          value={Number(primarySolid.position[axis].toFixed(2))}
                          onChange={(e) =>
                            updatePrimarySolid({
                              position: {
                                ...primarySolid.position,
                                [axis]: Number(e.target.value) || 0,
                              },
                            })
                          }
                          className="w-full rounded-md border border-slate-200 px-1.5 py-1 text-xs"
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {/* Transform Rotation (deg) */}
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">
                    Rotación (°)
                  </span>
                  <div className="grid grid-cols-3 gap-1 font-mono-tabular">
                    {(['x', 'y', 'z'] as const).map((axis) => {
                      const deg = Number(
                        ((primarySolid.rotation[axis] * 180) / Math.PI).toFixed(1),
                      );
                      return (
                        <label key={axis} className="block">
                          <span className="text-[10px] uppercase text-slate-400">
                            R{axis}
                          </span>
                          <input
                            type="number"
                            step={5}
                            value={deg}
                            onChange={(e) => {
                              const nextRad =
                                ((Number(e.target.value) || 0) * Math.PI) / 180;
                              updatePrimarySolid({
                                rotation: {
                                  ...primarySolid.rotation,
                                  [axis]: nextRad,
                                },
                              });
                            }}
                            className="w-full rounded-md border border-slate-200 px-1.5 py-1 text-xs"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Transform Scale */}
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">
                    Escala
                  </span>
                  <div className="grid grid-cols-3 gap-1 font-mono-tabular">
                    {(['x', 'y', 'z'] as const).map((axis) => (
                      <label key={axis} className="block">
                        <span className="text-[10px] uppercase text-slate-400">
                          S{axis}
                        </span>
                        <input
                          type="number"
                          step={0.1}
                          min={0.05}
                          value={Number(primarySolid.scale[axis].toFixed(2))}
                          onChange={(e) =>
                            updatePrimarySolid({
                              scale: {
                                ...primarySolid.scale,
                                [axis]: Math.max(0.05, Number(e.target.value) || 1),
                              },
                            })
                          }
                          className="w-full rounded-md border border-slate-200 px-1.5 py-1 text-xs"
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {/* Material controls */}
                <div className="space-y-2 border-t border-slate-100 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Color y Material
                    </span>
                    <input
                      type="color"
                      aria-label="Color del sólido"
                      value={primarySolid.color}
                      onChange={(e) => updatePrimarySolid({ color: e.target.value })}
                      className="h-6 w-8 cursor-pointer rounded border border-slate-200"
                    />
                  </div>
                  <label className="block space-y-1.5">
                    <div className="flex justify-between text-[10px] text-slate-600">
                      <span>Opacidad</span>
                      <span className="font-mono-tabular">
                        {Math.round(primarySolid.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={100}
                      value={Math.round(primarySolid.opacity * 100)}
                      onChange={(e) =>
                        updatePrimarySolid({ opacity: Number(e.target.value) / 100 })
                      }
                      className="studio-range mt-1 block w-full"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <div className="flex justify-between text-[10px] text-slate-600">
                      <span>Metalicidad</span>
                      <span className="font-mono-tabular">
                        {Math.round(primarySolid.metalness * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(primarySolid.metalness * 100)}
                      onChange={(e) =>
                        updatePrimarySolid({ metalness: Number(e.target.value) / 100 })
                      }
                      className="studio-range mt-1 block w-full"
                    />
                  </label>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'model3d' && (
          <div className="space-y-3">
            {/* Primitives */}
            <div className="space-y-1.5 rounded-xl border border-slate-200 p-2.5">
              <p className="text-[11px] font-bold text-[#0B0F19]">
                Primitivas paramétricas 3D
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'box', label: 'Caja' },
                    { id: 'cylinder', label: 'Cilindro' },
                    { id: 'sphere', label: 'Esfera' },
                    { id: 'cone', label: 'Cono' },
                    { id: 'torus', label: 'Toro' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onAddPrimitive3D(p.id)}
                    className="tactile-btn rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-[#0B0F19] hover:bg-slate-100"
                  >
                    + {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 2D -> 3D operations */}
            <div className="space-y-2 rounded-xl border border-slate-200 p-2.5">
              <p className="text-[11px] font-bold text-[#0B0F19]">
                Generación desde perfiles 2D
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-500">
                    Altura ({doc.units})
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={extrudeH}
                    onChange={(e) => setExtrudeH(Math.max(1, Number(e.target.value) || 20))}
                    className="font-mono-tabular w-full rounded-lg border border-slate-200 px-2 py-1 text-xs"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-500">Conicidad</span>
                  <input
                    type="number"
                    min={0.1}
                    max={2}
                    step={0.1}
                    value={extrudeTaper}
                    onChange={(e) => setExtrudeTaper(Number(e.target.value) || 1)}
                    className="font-mono-tabular w-full rounded-lg border border-slate-200 px-2 py-1 text-xs"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!canExtrude}
                  onClick={() => onExtrudeSelected(extrudeH, extrudeTaper)}
                  className="tactile-btn rounded-lg bg-[#1E40AF] py-2 text-[11px] font-semibold text-white disabled:opacity-45"
                >
                  Extruir
                </button>
                <button
                  type="button"
                  onClick={() => onRevolveSelected(revolveDeg)}
                  className="tactile-btn rounded-lg border border-slate-200 bg-white py-2 text-[11px] font-semibold text-[#0B0F19] hover:bg-slate-50"
                >
                  Revolución {revolveDeg}°
                </button>
                <button
                  type="button"
                  disabled={!canExtrude}
                  onClick={() => onSweepSelected(extrudeH)}
                  className="tactile-btn rounded-lg border border-slate-200 bg-white py-2 text-[11px] font-semibold text-[#0B0F19] hover:bg-slate-50 disabled:opacity-45"
                >
                  Barrido (Sweep)
                </button>
                <button
                  type="button"
                  onClick={() => onLoftSelected(extrudeH)}
                  className="tactile-btn rounded-lg border border-slate-200 bg-white py-2 text-[11px] font-semibold text-[#0B0F19] hover:bg-slate-50"
                >
                  Loft / Transición
                </button>
              </div>
              <label className="flex items-center justify-between gap-2 pt-1 text-[10px] text-slate-600">
                <span>Ángulo revolución:</span>
                <input
                  type="number"
                  min={15}
                  max={360}
                  value={revolveDeg}
                  onChange={(e) =>
                    setRevolveDeg(Math.min(360, Math.max(15, Number(e.target.value) || 360)))
                  }
                  className="font-mono-tabular w-16 rounded border border-slate-200 px-1.5 py-0.5 text-xs"
                />
              </label>
            </div>

            {/* 3D CSG Booleans */}
            <div className="space-y-1.5 rounded-xl border border-slate-200 p-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold text-[#0B0F19]">
                  Booleanas CSG 3D
                </p>
                <span className="font-mono-tabular text-[10px] text-slate-500">
                  {selectedSolids.length >= 2 ? '2 sólidos listos' : 'Elige 2 sólidos'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  disabled={csgBusy || selectedSolids.length < 2}
                  onClick={() => onCsg3D('union')}
                  className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold disabled:opacity-45"
                >
                  Unión
                </button>
                <button
                  type="button"
                  disabled={csgBusy || selectedSolids.length < 2}
                  onClick={() => onCsg3D('subtract')}
                  className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold disabled:opacity-45"
                >
                  Diferencia
                </button>
                <button
                  type="button"
                  disabled={csgBusy || selectedSolids.length < 2}
                  onClick={() => onCsg3D('intersect')}
                  className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold disabled:opacity-45"
                >
                  Intersec.
                </button>
              </div>
            </div>

            {/* Sub-object Vertex / Edge / Face Editing */}
            <div className="space-y-2 rounded-xl border border-slate-200 p-2.5">
              <p className="text-[11px] font-bold text-[#0B0F19]">
                Edición de Sub-objetos 3D
              </p>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'object', label: 'Sólido' },
                    { id: 'vertex', label: 'Vértice' },
                    { id: 'edge', label: 'Arista' },
                    { id: 'face', label: 'Cara' },
                  ] as Array<{ id: CadSubObjectMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      onUpdateDoc((prev) => ({ ...prev, subObjectMode: m.id }))
                    }
                    className={`rounded-lg py-1.5 text-[10px] font-semibold ${
                      doc.subObjectMode === m.id
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              {subObject ? (
                <div className="space-y-1.5 rounded-lg bg-[#0F766E]/10 p-2">
                  <p className="font-mono-tabular text-[10px] font-semibold text-[#0F766E]">
                    {subObject.summary}
                  </p>
                  <div className="grid grid-cols-3 gap-1 font-mono-tabular">
                    {(['x', 'y', 'z'] as const).map((ax) => (
                      <input
                        key={ax}
                        type="number"
                        aria-label={`Desplazar ${ax}`}
                        value={subDelta[ax]}
                        onChange={(e) =>
                          setSubDelta((prev) => ({
                            ...prev,
                            [ax]: Number(e.target.value) || 0,
                          }))
                        }
                        className="rounded border border-[#0F766E]/30 bg-white px-1.5 py-1 text-xs"
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onTranslateSubObject(subDelta)}
                    className="w-full rounded-lg bg-[#0F766E] py-1.5 text-[11px] font-semibold text-white"
                  >
                    Mover {subObject.mode}
                  </button>
                </div>
              ) : (
                <p className="text-[10px] text-slate-500">
                  Elige Vértice, Arista o Cara y haz clic sobre un sólido en la Vista 3D para desplazarlo.
                </p>
              )}
            </div>

            {/* Section / Clipping Plane */}
            <div className="space-y-2 rounded-xl border border-slate-200 p-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0B0F19]">
                  <Scissors className="h-3.5 w-3.5 text-[#1E40AF]" />
                  Plano de sección 3D
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDoc((prev) => ({
                      ...prev,
                      sectionPlane: {
                        ...prev.sectionPlane,
                        enabled: !prev.sectionPlane.enabled,
                      },
                    }))
                  }
                  className={`rounded-lg px-2 py-1 text-[10px] font-semibold ${
                    doc.sectionPlane.enabled
                      ? 'bg-[#1E40AF] text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {doc.sectionPlane.enabled ? 'Activo' : 'Inactivo'}
                </button>
              </div>
              {doc.sectionPlane.enabled && (
                <div className="space-y-2">
                  <div className="grid grid-cols-4 gap-1">
                    {(['x', 'y', 'z'] as const).map((ax) => (
                      <button
                        key={ax}
                        type="button"
                        onClick={() =>
                          onUpdateDoc((prev) => ({
                            ...prev,
                            sectionPlane: { ...prev.sectionPlane, axis: ax },
                          }))
                        }
                        className={`rounded-lg py-1 font-mono-tabular text-[11px] font-bold uppercase ${
                          doc.sectionPlane.axis === ax
                            ? 'bg-[#0B0F19] text-white'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {ax}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDoc((prev) => ({
                          ...prev,
                          sectionPlane: {
                            ...prev.sectionPlane,
                            invert: !prev.sectionPlane.invert,
                          },
                        }))
                      }
                      className="rounded-lg bg-slate-100 py-1 text-[10px] font-semibold text-slate-700"
                    >
                      Invertir
                    </button>
                  </div>
                  <input
                    type="range"
                    min={-80}
                    max={80}
                    value={doc.sectionPlane.offset}
                    onChange={(e) =>
                      onUpdateDoc((prev) => ({
                        ...prev,
                        sectionPlane: {
                          ...prev.sectionPlane,
                          offset: Number(e.target.value),
                        },
                      }))
                    }
                    className="studio-range block w-full"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'layers' && (
          <div className="space-y-2.5">
            <form onSubmit={handleAddLayer} className="flex gap-1.5">
              <input
                type="text"
                placeholder="Nueva capa (ej. Muros)"
                value={newLayerName}
                onChange={(e) => setNewLayerName(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                aria-label="Crear capa"
                className="tactile-btn inline-flex items-center justify-center rounded-lg bg-[#1E40AF] px-2.5 text-white"
              >
                <Plus className="h-4 w-4" />
              </button>
            </form>

            <div className="space-y-1.5">
              {doc.layers.map((layer) => {
                const isActive = doc.activeLayerId === layer.id;
                return (
                  <div
                    key={layer.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-2 ${
                      isActive
                        ? 'border-[#1E40AF]/40 bg-[#1E40AF]/5'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDoc((prev) => ({ ...prev, activeLayerId: layer.id }))
                      }
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-300"
                        style={{ backgroundColor: layer.color }}
                      />
                      <span className="truncate font-semibold text-[#0B0F19]">
                        {layer.name}
                      </span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={layer.visible ? 'Ocultar capa' : 'Mostrar capa'}
                        onClick={() =>
                          onUpdateDoc((prev) => ({
                            ...prev,
                            layers: prev.layers.map((l) =>
                              l.id === layer.id ? { ...l, visible: !l.visible } : l,
                            ),
                          }))
                        }
                        className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                      >
                        {layer.visible ? (
                          <Eye className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={layer.locked ? 'Desbloquear capa' : 'Bloquear capa'}
                        onClick={() =>
                          onUpdateDoc((prev) => ({
                            ...prev,
                            layers: prev.layers.map((l) =>
                              l.id === layer.id ? { ...l, locked: !l.locked } : l,
                            ),
                          }))
                        }
                        className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                      >
                        {layer.locked ? (
                          <Lock className="h-3.5 w-3.5 text-amber-600" />
                        ) : (
                          <Unlock className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'config' && (
          <div className="space-y-3">
            {/* Graphics Quality Preset */}
            <div className="space-y-2 rounded-xl border border-slate-200 p-2.5">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0B0F19]">
                <Gauge className="h-3.5 w-3.5 text-[#1E40AF]" />
                Calidad Gráfica 3D
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {QUALITY_OPTIONS.map((q) => {
                  const active = qualityPreset === q.id;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onChangeQualityPreset(q.id)}
                      className={`rounded-lg border px-2 py-1.5 text-left ${
                        active
                          ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                          : 'border-slate-200 bg-slate-50 text-[#0B0F19] hover:bg-slate-100'
                      }`}
                    >
                      <span className="block text-[11px] font-bold leading-tight">
                        {q.label}
                      </span>
                      <span
                        className={`block text-[9px] leading-tight ${
                          active ? 'text-sky-100' : 'text-slate-500'
                        }`}
                      >
                        {q.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Units & Grid */}
            <div className="space-y-2 rounded-xl border border-slate-200 p-2.5">
              <p className="text-[11px] font-bold text-[#0B0F19]">
                Unidades y Cuadrícula
              </p>
              <div className="grid grid-cols-4 gap-1">
                {(['mm', 'cm', 'm', 'in'] as CadUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => onUpdateDoc((prev) => ({ ...prev, units: u }))}
                    className={`rounded-lg py-1.5 font-mono-tabular text-xs font-bold ${
                      doc.units === u
                        ? 'bg-[#0B0F19] text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
              <label className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>Paso de rejilla ({doc.units}):</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={doc.gridSpacing}
                  onChange={(e) =>
                    onUpdateDoc((prev) => ({
                      ...prev,
                      gridSpacing: Math.max(1, Number(e.target.value) || 10),
                    }))
                  }
                  className="font-mono-tabular w-20 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                />
              </label>
            </div>

            {/* 3D Projection & Shading */}
            <div className="space-y-2 rounded-xl border border-slate-200 p-2.5">
              <p className="text-[11px] font-bold text-[#0B0F19]">
                Visualización 3D
              </p>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'perspective', label: 'Persp.' },
                    { id: 'orthographic', label: 'Orto.' },
                    { id: 'isometric', label: 'Isom.' },
                  ] as Array<{ id: CadProjectionMode; label: string }>
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      onUpdateDoc((prev) => ({ ...prev, projection: p.id }))
                    }
                    className={`rounded-lg py-1.5 text-[11px] font-semibold ${
                      doc.projection === p.id
                        ? 'bg-[#1E40AF] text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: 'shaded', label: 'Sombreado' },
                    { id: 'solid', label: 'Sólido + Aristas' },
                    { id: 'wireframe', label: 'Alámbrico' },
                    { id: 'xray', label: 'Rayos X' },
                  ] as Array<{ id: CadShadingMode; label: string }>
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() =>
                      onUpdateDoc((prev) => ({ ...prev, shading: s.id }))
                    }
                    className={`rounded-lg py-1.5 text-[11px] font-semibold ${
                      doc.shading === s.id
                        ? 'bg-[#0B0F19] text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* OSNAP toggles */}
            <div className="space-y-1.5 rounded-xl border border-slate-200 p-2.5">
              <p className="text-[11px] font-bold text-[#0B0F19]">
                Referencias OSNAP y Orto
              </p>
              {(
                [
                  { key: 'enabled', label: 'OSNAP general' },
                  { key: 'endpoint', label: 'Punto final' },
                  { key: 'midpoint', label: 'Punto medio' },
                  { key: 'center', label: 'Centro' },
                  { key: 'quadrant', label: 'Cuadrante' },
                  { key: 'intersection', label: 'Intersección' },
                  { key: 'perpendicular', label: 'Perpendicular' },
                  { key: 'grid', label: 'Ajuste a cuadrícula' },
                  { key: 'ortho', label: 'Modo Ortogonal (90°)' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center justify-between py-0.5 text-[11px] text-slate-700"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={doc.snap[item.key]}
                    onChange={() =>
                      onUpdateDoc((prev) => ({
                        ...prev,
                        snap: {
                          ...prev.snap,
                          [item.key]: !prev.snap[item.key],
                        },
                      }))
                    }
                    className="h-4 w-4 accent-[#1E40AF]"
                  />
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
