export type CadUnit = 'mm' | 'cm' | 'm' | 'in';

export type CadViewMode = '2d' | '3d';
export type CadProjectionMode = 'perspective' | 'orthographic' | 'isometric';
export type CadShadingMode = 'shaded' | 'solid' | 'wireframe' | 'xray';
export type CadSubObjectMode = 'object' | 'vertex' | 'edge' | 'face';

export type CadTool2D =
  | 'select'
  | 'line'
  | 'polyline'
  | 'circle'
  | 'arc'
  | 'ellipse'
  | 'rect'
  | 'polygon'
  | 'bezier'
  | 'dimension'
  | 'text'
  | 'hatch'
  | 'measure'
  | 'trim'
  | 'extend'
  | 'move'
  | 'copy'
  | 'rotate'
  | 'scale'
  | 'mirror';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3Obj {
  x: number;
  y: number;
  z: number;
}

export interface CadLayer {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  locked: boolean;
  lineWidth: number;
}

export interface CadSnapConfig {
  enabled: boolean;
  grid: boolean;
  endpoint: boolean;
  midpoint: boolean;
  center: boolean;
  quadrant: boolean;
  intersection: boolean;
  perpendicular: boolean;
  ortho: boolean;
}

export interface CadSnapMatch {
  point: Vec2;
  kind:
    | 'endpoint'
    | 'midpoint'
    | 'center'
    | 'quadrant'
    | 'intersection'
    | 'perpendicular'
    | 'grid';
  label: string;
}

export type HatchPattern = 'diagonal' | 'cross' | 'solid' | 'horizontal';

export interface CadEntityBase {
  id: string;
  layerId: string;
  color?: string;
  lineWidth?: number;
  groupId?: string;
  selected?: boolean;
}

export interface CadLineEntity extends CadEntityBase {
  type: 'line';
  a: Vec2;
  b: Vec2;
}

export interface CadPolylineEntity extends CadEntityBase {
  type: 'polyline';
  points: Vec2[];
  closed: boolean;
}

export interface CadCircleEntity extends CadEntityBase {
  type: 'circle';
  center: Vec2;
  radius: number;
}

export interface CadArcEntity extends CadEntityBase {
  type: 'arc';
  center: Vec2;
  radius: number;
  startAngle: number; // radians
  endAngle: number; // radians
}

export interface CadEllipseEntity extends CadEntityBase {
  type: 'ellipse';
  center: Vec2;
  rx: number;
  ry: number;
  rotation: number; // radians
}

export interface CadRectEntity extends CadEntityBase {
  type: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}

export interface CadPolygonEntity extends CadEntityBase {
  type: 'polygon';
  center: Vec2;
  radius: number;
  sides: number;
  rotation: number;
}

export interface CadBezierEntity extends CadEntityBase {
  type: 'bezier';
  points: Vec2[]; // control/anchor points
  closed?: boolean;
}

export interface CadDimensionEntity extends CadEntityBase {
  type: 'dimension';
  a: Vec2;
  b: Vec2;
  offset: number;
  labelOverride?: string;
}

export interface CadTextEntity extends CadEntityBase {
  type: 'text';
  position: Vec2;
  text: string;
  fontSize: number;
  rotation?: number;
}

export interface CadHatchEntity extends CadEntityBase {
  type: 'hatch';
  boundary: Vec2[];
  pattern: HatchPattern;
  spacing: number;
  opacity: number;
}

export type CadEntity2D =
  | CadLineEntity
  | CadPolylineEntity
  | CadCircleEntity
  | CadArcEntity
  | CadEllipseEntity
  | CadRectEntity
  | CadPolygonEntity
  | CadBezierEntity
  | CadDimensionEntity
  | CadTextEntity
  | CadHatchEntity;

export interface CadTriangleMeshData {
  /** Flat XYZ vertex positions (9 floats per triangle) */
  positions: number[];
  /** Flat XYZ vertex normals (9 floats per triangle) */
  normals: number[];
}

export type CadSolid3DKind =
  | 'box'
  | 'cylinder'
  | 'sphere'
  | 'cone'
  | 'torus'
  | 'extrude'
  | 'revolve'
  | 'sweep'
  | 'loft'
  | 'csg'
  | 'imported';

export interface CadSolid3D {
  id: string;
  name: string;
  kind: CadSolid3DKind;
  layerId: string;
  color: string;
  opacity: number;
  metalness: number;
  roughness: number;
  position: Vec3Obj;
  rotation: Vec3Obj; // Euler radians
  scale: Vec3Obj;
  mesh: CadTriangleMeshData;
  sourceEntityId?: string;
  metadata?: Record<string, string | number>;
}

export interface CadSectionPlaneConfig {
  enabled: boolean;
  axis: 'x' | 'y' | 'z';
  offset: number;
  invert: boolean;
}

export interface CadDocument {
  id: string;
  name: string;
  updatedAt: number;
  units: CadUnit;
  gridSpacing: number;
  snap: CadSnapConfig;
  activeLayerId: string;
  layers: CadLayer[];
  entities2d: CadEntity2D[];
  solids3d: CadSolid3D[];
  viewMode: CadViewMode;
  projection: CadProjectionMode;
  shading: CadShadingMode;
  subObjectMode: CadSubObjectMode;
  sectionPlane: CadSectionPlaneConfig;
}

export type FormatCapability = {
  id: string;
  ext: string;
  name: string;
  category: '2D Vectorial' | 'BIM / CAD 3D' | 'Malla 3D' | 'Documento';
  importSupport: 'full' | 'partial' | 'header_only';
  exportSupport: 'full' | 'none';
  editSupport: 'full' | 'inspect_only';
  note: string;
};

export interface CadImportResult {
  formatId: string;
  fileName: string;
  entities2d: CadEntity2D[];
  solids3d: CadSolid3D[];
  layers: CadLayer[];
  summary: string;
  warnings: string[];
  metadata: Record<string, string | number>;
}
