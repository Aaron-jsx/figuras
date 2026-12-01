import type { Vec3 } from '../geometry/tetraMath';

export type MaquetaId = 'cubo-tensado';

export type MaquetaLayerId =
  | 'structure'
  | 'anchors'
  | 'threads'
  | 'oculus_core'
  | 'membranes';

export type MaquetaElementSubPhase = 'anchor' | 'place' | 'tension' | 'fix';

export interface MaquetaActiveElementInfo {
  id: string;
  label: string;
  category: string;
  subPhase: MaquetaElementSubPhase;
  stepIndex: number;
}

export interface MaquetaOuterFadeState {
  beams: number;
  anchors: number;
  outerThreads: number;
  outerMembranes: number;
}

export interface MaquetaBeamSpec {
  id: string;
  label: string;
  from: Vec3;
  to: Vec3;
  thicknessCm: number;
  profile: 'square' | 'round';
  stepIndex: number;
  orderInStep: number;
  materialName: string;
}

export interface MaquetaAnchorSpec {
  id: string;
  label: string;
  position: Vec3;
  kind: 'corner_joint' | 'edge_collar' | 'oculus_horn' | 'face_nexus';
  radiusCm: number;
  stepIndex: number;
  estimated?: boolean;
}

export interface MaquetaThreadSpec {
  id: string;
  label: string;
  from: Vec3;
  to: Vec3;
  group: 'perimeter_guy' | 'face_cross' | 'core_suspension';
  colorHex: number;
  radiusCm: number;
  stepIndex: number;
  orderInStep: number;
  estimated?: boolean;
}

export interface MaquetaMembraneSpec {
  id: string;
  label: string;
  faceName: string;
  /** 4 corner/anchor tips of the anticlastic star panel in 3D world cm */
  tips: [Vec3, Vec3, Vec3, Vec3];
  /** Center point pulled inward along tension resultant */
  center: Vec3;
  /** Normal pointing outward from cube center */
  outwardNormal: Vec3;
  /** Scallop concavity ratio (0.35..0.55) for hyperbolic edge curves */
  concavity: number;
  colorHex: number;
  opacity: number;
  stepIndex: number;
  orderInStep: number;
  kind: 'star_panel' | 'corner_collar' | 'oculus_funnel';
  materialName: string;
  estimated?: boolean;
}

export interface MaquetaOculusCoreSpec {
  center: Vec3;
  outerRadiusCm: number;
  innerOculusRadiusCm: number;
  funnelDepthCm: number;
  /** 12 radial outer tension horns pulled toward cube corners/edges */
  horns: Vec3[];
  colorHex: number;
  secondaryColorHex: number;
  opacity: number;
  stepIndex: number;
  estimatedNote: string;
}

export interface MaquetaStepSpec {
  index: number;
  layer: MaquetaLayerId;
  title: string;
  shortLabel: string;
  instruction: string;
  structuralNote: string;
  estimatedPartsNote?: string;
}

export interface MaquetaMaterialItem {
  name: string;
  spec: string;
  quantity: string;
  role: string;
}

export interface MaquetaReferencePhoto {
  id: string;
  src: string;
  title: string;
  caption: string;
  cameraPreset: 'zenith' | 'isometric';
}

export interface ArchitecturalMaquetaSpec {
  id: MaquetaId;
  code: string;
  title: string;
  subtitle: string;
  category: string;
  createdAt: string;
  dimensionsCm: { width: number; depth: number; height: number };
  summary: string;
  structuralSystem: string;
  referencePhotos: MaquetaReferencePhoto[];
  materials: MaquetaMaterialItem[];
  beams: MaquetaBeamSpec[];
  anchors: MaquetaAnchorSpec[];
  threads: MaquetaThreadSpec[];
  membranes: MaquetaMembraneSpec[];
  oculusCore: MaquetaOculusCoreSpec;
  steps: MaquetaStepSpec[];
  totalDurationSec: number;
}

export interface MaquetaAnimatedElement {
  id: string;
  progress: number;
  isActive: boolean;
}

export interface MaquetaAnimationState {
  activeStepIndex: number;
  beams: MaquetaAnimatedElement[];
  anchors: MaquetaAnimatedElement[];
  threads: MaquetaAnimatedElement[];
  membranes: MaquetaAnimatedElement[];
  oculusProgress: number;
  oculusActive: boolean;
  placedBeamCount: number;
  placedThreadCount: number;
  placedMembraneCount: number;
  activeElement: MaquetaActiveElementInfo | null;
  activeFocus: Vec3 | null;
  isStepPause: boolean;
  isRestoringOpacity: boolean;
  outerFade: MaquetaOuterFadeState;
}
