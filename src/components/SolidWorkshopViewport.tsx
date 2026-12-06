import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  PLATONIC_SOLIDS,
  PLATONIC_SOLID_ORDER,
  PlatonicSolidId,
  PlatonicSolidSpec,
  SolidAnimationState,
  computeCraftSpecs,
  computeSolidAnimationState,
  getVideoOverlayMetadata,
} from '../geometry/platonicSolids';
import { Vec3 } from '../geometry/tetraMath';
import { PlatonicCanvas2DFallback } from './PlatonicCanvas2DFallback';
import { createWorkshopMaterialSet } from '../scene/materials';
import {
  ExportMaxSizeMb,
  ExportPerspective,
  ExportQualityPreset,
  ExportScope,
  ExportSpeedPreset,
  ExportVideoResult,
  computeAssemblyTimelineProgress,
  computeGuidedTutorialCameraPose,
  computeWeightedMultiSolidSegment,
  exportSceneVideo,
  getSolidChapterDurationSec,
} from '../scene/mp4Exporter';
import {
  TEACHER_CLIP_SPECS,
  getTeacherSyncedCameraPose,
} from '../scene/teacherClips';
import { findCrossedStepEnd } from '../state/tutorialStorage';

export type SolidCameraPreset = '3_4' | 'lateral' | 'superior';

/** Default vertical field of view (deg) used by the workshop camera. */
export const DEFAULT_CAMERA_FOV = 36;
/** Allowed FOV range: wider = farther away, narrower = closer. */
export const MIN_CAMERA_FOV = 18;
export const MAX_CAMERA_FOV = 76;

export interface SolidWorkshopViewportProps {
  solidId: PlatonicSolidId;
  stickLengthCm: number;
  progress: number;
  isPlaying: boolean;
  manualMode?: boolean;
  playbackSpeed: number;
  explodeFactor: number;
  showFaces: boolean;
  showFaceThreads: boolean;
  showDualFaces: boolean;
  showInfiniteDual: boolean;
  xrayInterior: boolean;
  autoFadeOuter?: boolean;
  guidedCamera?: boolean;
  teacherSyncProgress?: number | null;
  showGhost: boolean;
  cameraPreset: SolidCameraPreset;
  cameraPresetSeq: number;
  resetCameraSeq?: number;
  /** Vertical field of view in degrees (zoom out = wider fov). */
  fov?: number;
  onProgressTick: (nextProgress: number) => void;
  onManualStepComplete?: (stepIndex: number, endProgress: number) => void;
  onUserCameraControl?: (isManual: boolean) => void;
}

export interface SolidWorkshopViewportHandle {
  exportVideo: (
    scope: ExportScope,
    perspective: ExportPerspective,
    quality: ExportQualityPreset,
    speed: ExportSpeedPreset,
    maxSizeMb: ExportMaxSizeMb,
    onProgress?: (pct: number) => void,
  ) => Promise<ExportVideoResult>;
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _segP0 = new THREE.Vector3();
const _segP1 = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
const _upY = new THREE.Vector3(0, 1, 0);
const _tmpColor = new THREE.Color();
const _tmpActiveColor = new THREE.Color();
const _faceRestCol = new THREE.Color();
const _faceActCol = new THREE.Color();
const _dualRestCol = new THREE.Color();
const _dualActCol = new THREE.Color();
const _dualFaceRestCol = new THREE.Color();
const _dualFaceActCol = new THREE.Color();
const _infRestCol = new THREE.Color();
const _infActCol = new THREE.Color();

const DUAL_FACE_PALETTE = [
  new THREE.Color(0xdc2626),
  new THREE.Color(0xd97706),
  new THREE.Color(0x16a34a),
  new THREE.Color(0x2563eb),
  new THREE.Color(0x7c3aed),
  new THREE.Color(0x0d9488),
];

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl =
      probe.getContext('webgl2') ||
      probe.getContext('webgl') ||
      (probe.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function getSolidCameraMetrics(
  solid: PlatonicSolidSpec,
  stickLengthCm: number,
): { centerY: number; targetY: number; distance: number } {
  const specs = computeCraftSpecs(solid, stickLengthCm);
  const centerY = specs.solidHeightCm * 0.5;
  const span = Math.max(specs.solidHeightCm, specs.solidRadiusCm * 2);
  const distance = Math.max(26, span * 2.45);
  const targetY = centerY - distance * 0.06;
  return { centerY, targetY, distance };
}

function getPresetCameraTargetAndPos(
  solid: PlatonicSolidSpec,
  stickLengthCm: number,
  preset: SolidCameraPreset,
): { pos: [number, number, number]; target: [number, number, number] } {
  const { centerY, targetY, distance } = getSolidCameraMetrics(
    solid,
    stickLengthCm,
  );
  const target: [number, number, number] = [0, targetY, 0];

  switch (preset) {
    case 'lateral':
      return {
        pos: [0, targetY + distance * 0.08, distance * 1.08],
        target,
      };
    case 'superior':
      return {
        pos: [0, centerY + distance * 1.15, 0.02],
        target: [0, centerY, 0],
      };
    case '3_4':
    default:
      return {
        pos: [distance * 0.68, targetY + distance * 0.42, distance * 0.8],
        target,
      };
  }
}

function createFacesGeometry(
  solid: PlatonicSolidSpec,
  stickLengthCm: number,
  explodeFactor: number,
): THREE.BufferGeometry {
  const scaled: Vec3[] = solid.unitVertices.map((v) => [
    v[0] * stickLengthCm,
    v[1] * stickLengthCm,
    v[2] * stickLengthCm,
  ]);

  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const v of scaled) {
    cx += v[0];
    cy += v[1];
    cz += v[2];
  }
  const n = scaled.length || 1;
  const center: Vec3 = [cx / n, cy / n, cz / n];

  const positions: number[] = [];
  for (const face of solid.faces) {
    if (face.length < 3) continue;
    let fcx = 0;
    let fcy = 0;
    let fcz = 0;
    for (const vi of face) {
      fcx += scaled[vi][0];
      fcy += scaled[vi][1];
      fcz += scaled[vi][2];
    }
    fcx /= face.length;
    fcy /= face.length;
    fcz /= face.length;

    const dx = fcx - center[0];
    const dy = fcy - center[1];
    const dz = fcz - center[2];
    const dLen = Math.hypot(dx, dy, dz) || 1;
    const off = explodeFactor * stickLengthCm * 0.42;
    const ox = (dx / dLen) * off;
    const oy = (dy / dLen) * off;
    const oz = (dz / dLen) * off;

    const p0 = scaled[face[0]];
    for (let k = 1; k < face.length - 1; k++) {
      const p1 = scaled[face[k]];
      const p2 = scaled[face[k + 1]];
      positions.push(
        p0[0] + ox,
        p0[1] + oy,
        p0[2] + oz,
        p1[0] + ox,
        p1[1] + oy,
        p1[2] + oz,
        p2[0] + ox,
        p2[1] + oy,
        p2[2] + oz,
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function createDualFacesGeometry(
  solid: PlatonicSolidSpec,
  stickLengthCm: number,
  explodeFactor: number,
): THREE.BufferGeometry {
  const scaledOuter: Vec3[] = solid.unitVertices.map((v) => [
    v[0] * stickLengthCm,
    v[1] * stickLengthCm,
    v[2] * stickLengthCm,
  ]);
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const v of scaledOuter) {
    cx += v[0];
    cy += v[1];
    cz += v[2];
  }
  const n = scaledOuter.length || 1;
  const center: Vec3 = [cx / n, cy / n, cz / n];
  const dualRadialExplode = explodeFactor * stickLengthCm * 0.42 * 0.55;

  const explodedDualVerts: Vec3[] = solid.dualVertices.map((v) => {
    const px = v[0] * stickLengthCm;
    const py = v[1] * stickLengthCm;
    const pz = v[2] * stickLengthCm;
    const dx = px - center[0];
    const dy = py - center[1];
    const dz = pz - center[2];
    const dLen = Math.hypot(dx, dy, dz) || 1;
    return [
      px + (dx / dLen) * dualRadialExplode,
      py + (dy / dLen) * dualRadialExplode,
      pz + (dz / dLen) * dualRadialExplode,
    ];
  });

  const positions: number[] = [];
  const colors: number[] = [];
  solid.dualFaces.forEach((face, faceIdx) => {
    if (face.length < 3) return;
    const c = DUAL_FACE_PALETTE[faceIdx % DUAL_FACE_PALETTE.length];
    const p0 = explodedDualVerts[face[0]];
    for (let k = 1; k < face.length - 1; k++) {
      const p1 = explodedDualVerts[face[k]];
      const p2 = explodedDualVerts[face[k + 1]];
      positions.push(
        p0[0],
        p0[1],
        p0[2],
        p1[0],
        p1[1],
        p1[2],
        p2[0],
        p2[1],
        p2[2],
      );
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function createGhostEdgesGeometry(
  solid: PlatonicSolidSpec,
  stickLengthCm: number,
): THREE.BufferGeometry {
  const pts: number[] = [];
  for (const edge of solid.edges) {
    const a = solid.unitVertices[edge.from];
    const b = solid.unitVertices[edge.to];
    pts.push(
      a[0] * stickLengthCm,
      a[1] * stickLengthCm,
      a[2] * stickLengthCm,
      b[0] * stickLengthCm,
      b[1] * stickLengthCm,
      b[2] * stickLengthCm,
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geo;
}

export const SolidWorkshopViewport = forwardRef<
  SolidWorkshopViewportHandle,
  SolidWorkshopViewportProps
>(function SolidWorkshopViewport(props, ref) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [useCanvas2DFallback, setUseCanvas2DFallback] = useState<boolean>(() => {
    try {
      const c = document.createElement('canvas');
      return !c.getContext('webgl2');
    } catch {
      return true;
    }
  });

  const propsRef = useRef(props);
  propsRef.current = props;

  const liveProgressRef = useRef(props.progress);
  const lastReportedProgressRef = useRef(props.progress);
  const holdPauseRef = useRef(0);
  const userManualCameraRef = useRef(false);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  useEffect(() => {
    if (Math.abs(props.progress - lastReportedProgressRef.current) > 0.0005) {
      liveProgressRef.current = props.progress;
      lastReportedProgressRef.current = props.progress;
      holdPauseRef.current = 0;
    }
  }, [props.progress]);

  const sceneApiRef = useRef<{
    requestRender: () => void;
    rebuildSolidGeometries: () => void;
    triggerCameraTransition: (preset: SolidCameraPreset) => void;
    exportVideo: (
      scope: ExportScope,
      perspective: ExportPerspective,
      quality: ExportQualityPreset,
      speed: ExportSpeedPreset,
      maxSizeMb: ExportMaxSizeMb,
      onProgress?: (pct: number) => void,
    ) => Promise<ExportVideoResult>;
  } | null>(null);

  useImperativeHandle(ref, () => ({
    exportVideo: async (
      scope,
      perspective,
      quality,
      speed,
      maxSizeMb,
      onProgress,
    ) => {
      if (!sceneApiRef.current) {
        throw new Error('La escena 3D aún se está inicializando.');
      }
      return sceneApiRef.current.exportVideo(
        scope,
        perspective,
        quality,
        speed,
        maxSizeMb,
        onProgress,
      );
    },
  }));

  useEffect(() => {
    if (useCanvas2DFallback) return;
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(2, container.clientWidth || window.innerWidth);
    const height = Math.max(2, container.clientHeight || window.innerHeight);
    const isCompactViewport = Math.min(width, height) < 768;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'default',
        preserveDrawingBuffer: false,
      });
    } catch {
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: false,
          powerPreference: 'default',
          preserveDrawingBuffer: false,
        });
      } catch {
        setUseCanvas2DFallback(true);
        return;
      }
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const hasWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
    renderer.setPixelRatio(
      isSoftwareGl || !hasWebGL2 ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = !isSoftwareGl && hasWebGL2;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('data-testid', 'workshop-canvas');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f4f8);
    scene.fog = new THREE.Fog(0xf1f4f8, 85, 220);

    try {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
      roomEnv.dispose();
      pmremGenerator.dispose();
    } catch {
      // Fallback safely to 3-point studio lighting
    }

    const initialSolid = PLATONIC_SOLIDS[propsRef.current.solidId];
    const initialCam = getPresetCameraTargetAndPos(
      initialSolid,
      propsRef.current.stickLengthCm,
      propsRef.current.cameraPreset,
    );

    const camera = new THREE.PerspectiveCamera(
      Math.max(
        MIN_CAMERA_FOV,
        Math.min(MAX_CAMERA_FOV, propsRef.current.fov ?? DEFAULT_CAMERA_FOV),
      ),
      width / height,
      0.2,
      360,
    );
    camera.position.set(...initialCam.pos);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialCam.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.rotateSpeed = 0.88;
    controls.zoomSpeed = 0.95;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.minDistance = 8;
    controls.maxDistance = 120;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.update();

    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0xd4dbe6, 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.65);
    keyLight.position.set(24, 42, 26);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      const shadowRes = isCompactViewport ? 1024 : 2048;
      keyLight.shadow.mapSize.set(shadowRes, shadowRes);
      keyLight.shadow.camera.left = -30;
      keyLight.shadow.camera.right = 30;
      keyLight.shadow.camera.top = 34;
      keyLight.shadow.camera.bottom = -20;
      keyLight.shadow.camera.near = 4;
      keyLight.shadow.camera.far = 110;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.78);
    rimLight.position.set(-28, 18, -22);
    scene.add(rimLight);

    const materials = createWorkshopMaterialSet(
      renderer.capabilities.getMaxAnisotropy(),
    );

    const benchY = -0.35;
    const benchMat = new THREE.MeshStandardMaterial({
      color: 0xe9edf3,
      roughness: 0.94,
      metalness: 0.0,
    });
    const benchMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      benchMat,
    );
    benchMesh.rotation.x = -Math.PI / 2;
    benchMesh.position.y = benchY;
    benchMesh.receiveShadow = true;
    scene.add(benchMesh);

    const gridHelper = new THREE.GridHelper(100, 50, 0xcbd5e1, 0xdde3ec);
    gridHelper.position.y = benchY + 0.015;
    const gridMats = Array.isArray(gridHelper.material)
      ? gridHelper.material
      : [gridHelper.material];
    for (const gm of gridMats) {
      gm.polygonOffset = true;
      gm.polygonOffsetFactor = -1;
      gm.polygonOffsetUnits = -1;
    }
    scene.add(gridHelper);

    const contactShadowGeo = new THREE.PlaneGeometry(34, 34);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: materials.contactShadowTexture,
      transparent: true,
      depthWrite: false,
    });
    const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, benchY + 0.03, 0);
    scene.add(contactShadow);

    // Pivot + Content groups so synchronized teacher tilt rotates around solid's center
    const solidPivotGroup = new THREE.Group();
    const solidContentGroup = new THREE.Group();
    solidPivotGroup.add(solidContentGroup);
    scene.add(solidPivotGroup);

    const MAX_STICKS = 30;
    const MAX_JOINTS = 20;
    const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 14);
    const tipCapGeo = new THREE.CylinderGeometry(0.84, 1.04, 1, 14);
    const jointSphereGeo = new THREE.SphereGeometry(1, 18, 14);
    const jointCollarGeo = new THREE.TorusGeometry(1.12, 0.16, 8, 20);

    interface StickNode {
      group: THREE.Group;
      shaft: THREE.Mesh;
      capA: THREE.Mesh;
      capB: THREE.Mesh;
    }
    const stickPool: StickNode[] = [];
    const sticksGroup = new THREE.Group();
    solidContentGroup.add(sticksGroup);

    for (let i = 0; i < MAX_STICKS; i++) {
      const group = new THREE.Group();
      const shaft = new THREE.Mesh(cylGeo, materials.woodDowelMaterial);
      const capA = new THREE.Mesh(tipCapGeo, materials.dowelTipMaterial);
      const capB = new THREE.Mesh(tipCapGeo, materials.dowelTipMaterial);
      shaft.castShadow = !isSoftwareGl;
      capA.castShadow = !isSoftwareGl;
      capB.castShadow = !isSoftwareGl;
      group.add(shaft, capA, capB);
      group.visible = false;
      sticksGroup.add(group);
      stickPool.push({ group, shaft, capA, capB });
    }

    interface JointNode {
      group: THREE.Group;
      core: THREE.Mesh;
      collar: THREE.Mesh;
    }
    const jointPool: JointNode[] = [];
    const jointsGroup = new THREE.Group();
    solidContentGroup.add(jointsGroup);

    for (let i = 0; i < MAX_JOINTS; i++) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(jointSphereGeo, materials.jointRestMaterial);
      const collar = new THREE.Mesh(jointCollarGeo, materials.jointCollarMaterial);
      collar.rotation.x = Math.PI / 2;
      core.castShadow = !isSoftwareGl;
      group.add(core, collar);
      group.visible = false;
      jointsGroup.add(group);
      jointPool.push({ group, core, collar });
    }

    const SEGMENTS_PER_THREAD = 5;
    const MAX_FACE_THREADS = 60;
    const MAX_DUAL_THREADS = 30;
    const MAX_DUAL_KNOTS = 20;
    const MAX_DUAL_FACE_THREADS = 24;
    const MAX_INFINITE_THREADS = 12;

    const threadCylGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
    const threadInstancedMeshes: THREE.InstancedMesh[] = [];
    /**
     * Every thread family gets its own geometry clone carrying a per-instance
     * opacity channel, so each single thread can fade on its own schedule.
     */
    const createThreadGeometry = (instanceCount: number) => {
      const geo = threadCylGeo.clone();
      const opacityAttr = new THREE.InstancedBufferAttribute(
        new Float32Array(instanceCount),
        1,
      );
      opacityAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('instanceOpacity', opacityAttr);
      return geo;
    };
    const registerThreadMesh = (mesh: THREE.InstancedMesh, renderOrder: number) => {
      mesh.frustumCulled = false;
      mesh.renderOrder = renderOrder;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      threadInstancedMeshes.push(mesh);
      return mesh;
    };
    const faceThreadInstanced = registerThreadMesh(
      new THREE.InstancedMesh(
        createThreadGeometry(MAX_FACE_THREADS * SEGMENTS_PER_THREAD),
        materials.threadInstancedMaterial,
        MAX_FACE_THREADS * SEGMENTS_PER_THREAD,
      ),
      4,
    );
    for (let i = 0; i < MAX_FACE_THREADS * SEGMENTS_PER_THREAD; i++) {
      faceThreadInstanced.setMatrixAt(i, _zeroMatrix);
      faceThreadInstanced.setColorAt(i, new THREE.Color(0xdc2626));
    }
    faceThreadInstanced.instanceMatrix.needsUpdate = true;
    if (faceThreadInstanced.instanceColor) {
      faceThreadInstanced.instanceColor.needsUpdate = true;
    }
    solidContentGroup.add(faceThreadInstanced);

    const dualThreadInstanced = registerThreadMesh(
      new THREE.InstancedMesh(
        createThreadGeometry(MAX_DUAL_THREADS * SEGMENTS_PER_THREAD),
        materials.dualThreadMaterial,
        MAX_DUAL_THREADS * SEGMENTS_PER_THREAD,
      ),
      5,
    );
    for (let i = 0; i < MAX_DUAL_THREADS * SEGMENTS_PER_THREAD; i++) {
      dualThreadInstanced.setMatrixAt(i, _zeroMatrix);
      dualThreadInstanced.setColorAt(i, new THREE.Color(0x16a34a));
    }
    dualThreadInstanced.instanceMatrix.needsUpdate = true;
    if (dualThreadInstanced.instanceColor) {
      dualThreadInstanced.instanceColor.needsUpdate = true;
    }
    solidContentGroup.add(dualThreadInstanced);

    const dualThreadXrayInstanced = registerThreadMesh(
      new THREE.InstancedMesh(
        createThreadGeometry(MAX_DUAL_THREADS * SEGMENTS_PER_THREAD),
        materials.dualXrayMaterial,
        MAX_DUAL_THREADS * SEGMENTS_PER_THREAD,
      ),
      11,
    );
    for (let i = 0; i < MAX_DUAL_THREADS * SEGMENTS_PER_THREAD; i++) {
      dualThreadXrayInstanced.setMatrixAt(i, _zeroMatrix);
      dualThreadXrayInstanced.setColorAt(i, new THREE.Color(0x22c55e));
    }
    dualThreadXrayInstanced.instanceMatrix.needsUpdate = true;
    if (dualThreadXrayInstanced.instanceColor) {
      dualThreadXrayInstanced.instanceColor.needsUpdate = true;
    }
    solidContentGroup.add(dualThreadXrayInstanced);

    // Dual 1 face-web threads (medians on Cube's Octahedron / diagonals on Octahedron's Cube)
    const dualFaceThreadInstanced = registerThreadMesh(
      new THREE.InstancedMesh(
        createThreadGeometry(MAX_DUAL_FACE_THREADS * SEGMENTS_PER_THREAD),
        materials.dualFaceThreadMaterial,
        MAX_DUAL_FACE_THREADS * SEGMENTS_PER_THREAD,
      ),
      6,
    );
    for (let i = 0; i < MAX_DUAL_FACE_THREADS * SEGMENTS_PER_THREAD; i++) {
      dualFaceThreadInstanced.setMatrixAt(i, _zeroMatrix);
      dualFaceThreadInstanced.setColorAt(i, new THREE.Color(0xb45309));
    }
    dualFaceThreadInstanced.instanceMatrix.needsUpdate = true;
    if (dualFaceThreadInstanced.instanceColor) {
      dualFaceThreadInstanced.instanceColor.needsUpdate = true;
    }
    solidContentGroup.add(dualFaceThreadInstanced);

    const infiniteThreadInstanced = registerThreadMesh(
      new THREE.InstancedMesh(
        createThreadGeometry(MAX_INFINITE_THREADS * SEGMENTS_PER_THREAD),
        materials.infiniteThreadMaterial,
        MAX_INFINITE_THREADS * SEGMENTS_PER_THREAD,
      ),
      7,
    );
    for (let i = 0; i < MAX_INFINITE_THREADS * SEGMENTS_PER_THREAD; i++) {
      infiniteThreadInstanced.setMatrixAt(i, _zeroMatrix);
      infiniteThreadInstanced.setColorAt(i, new THREE.Color(0xdc2626));
    }
    infiniteThreadInstanced.instanceMatrix.needsUpdate = true;
    if (infiniteThreadInstanced.instanceColor) {
      infiniteThreadInstanced.instanceColor.needsUpdate = true;
    }
    solidContentGroup.add(infiniteThreadInstanced);

    const infiniteThreadXrayInstanced = registerThreadMesh(
      new THREE.InstancedMesh(
        createThreadGeometry(MAX_INFINITE_THREADS * SEGMENTS_PER_THREAD),
        materials.infiniteXrayMaterial,
        MAX_INFINITE_THREADS * SEGMENTS_PER_THREAD,
      ),
      12,
    );
    for (let i = 0; i < MAX_INFINITE_THREADS * SEGMENTS_PER_THREAD; i++) {
      infiniteThreadXrayInstanced.setMatrixAt(i, _zeroMatrix);
      infiniteThreadXrayInstanced.setColorAt(i, new THREE.Color(0xf43f5e));
    }
    infiniteThreadXrayInstanced.instanceMatrix.needsUpdate = true;
    if (infiniteThreadXrayInstanced.instanceColor) {
      infiniteThreadXrayInstanced.instanceColor.needsUpdate = true;
    }
    solidContentGroup.add(infiniteThreadXrayInstanced);

    // Dedicated 100%-opaque active thread segments (never faded by placed-thread opacity)
    const activeThreadGroup = new THREE.Group();
    activeThreadGroup.renderOrder = 13;
    const activeThreadSegments: THREE.Mesh[] = [];
    for (let s = 0; s < SEGMENTS_PER_THREAD; s++) {
      const seg = new THREE.Mesh(threadCylGeo, materials.activeThreadMaterial);
      seg.visible = false;
      seg.renderOrder = 13;
      activeThreadGroup.add(seg);
      activeThreadSegments.push(seg);
    }
    solidContentGroup.add(activeThreadGroup);

    // Active thread trajectory preview line (origin -> target) while introducing
    const activeGuideGeo = new THREE.BufferGeometry();
    activeGuideGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3),
    );
    const activeGuideLine = new THREE.Line(
      activeGuideGeo,
      materials.activeGuideLineMaterial,
    );
    activeGuideLine.visible = false;
    activeGuideLine.renderOrder = 13;
    solidContentGroup.add(activeGuideLine);

    const knotSphereGeo = new THREE.SphereGeometry(1, 12, 10);
    const knotCollarGeo = new THREE.TorusGeometry(1.18, 0.22, 6, 14);

    const midKnotPool: THREE.Mesh[] = [];
    const midKnotsGroup = new THREE.Group();
    solidContentGroup.add(midKnotsGroup);
    for (let i = 0; i < MAX_STICKS; i++) {
      const m = new THREE.Mesh(knotSphereGeo, materials.midKnotRestMaterial);
      m.visible = false;
      midKnotsGroup.add(m);
      midKnotPool.push(m);
    }

    const dualMidKnotPool: THREE.Mesh[] = [];
    const dualMidKnotsGroup = new THREE.Group();
    solidContentGroup.add(dualMidKnotsGroup);
    for (let i = 0; i < MAX_DUAL_THREADS; i++) {
      const m = new THREE.Mesh(knotSphereGeo, materials.midKnotRestMaterial);
      m.visible = false;
      dualMidKnotsGroup.add(m);
      dualMidKnotPool.push(m);
    }

    interface DualKnotNode {
      group: THREE.Group;
      core: THREE.Mesh;
      collar: THREE.Mesh;
    }
    const dualKnotPool: DualKnotNode[] = [];
    const dualKnotsGroup = new THREE.Group();
    solidContentGroup.add(dualKnotsGroup);

    for (let i = 0; i < MAX_DUAL_KNOTS; i++) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(knotSphereGeo, materials.faceKnotRestMaterial);
      const collar = new THREE.Mesh(knotCollarGeo, materials.jointCollarMaterial);
      collar.rotation.x = Math.PI / 2;
      group.add(core, collar);
      group.visible = false;
      dualKnotsGroup.add(group);
      dualKnotPool.push({ group, core, collar });
    }

    const infiniteKnotPool: THREE.Mesh[] = [];
    const infiniteKnotsGroup = new THREE.Group();
    solidContentGroup.add(infiniteKnotsGroup);
    for (let i = 0; i < MAX_JOINTS; i++) {
      const m = new THREE.Mesh(knotSphereGeo, materials.infiniteKnotRestMaterial);
      m.visible = false;
      infiniteKnotsGroup.add(m);
      infiniteKnotPool.push(m);
    }

    const activeOriginMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.96,
      depthTest: false,
      depthWrite: false,
    });
    const activePassMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.94,
      depthTest: false,
      depthWrite: false,
    });
    const activeOriginMesh = new THREE.Mesh(knotSphereGeo, activeOriginMat);
    activeOriginMesh.visible = false;
    activeOriginMesh.renderOrder = 14;
    solidContentGroup.add(activeOriginMesh);

    const activePassMesh = new THREE.Mesh(knotCollarGeo, activePassMat);
    activePassMesh.visible = false;
    activePassMesh.renderOrder = 14;
    solidContentGroup.add(activePassMesh);

    const activeBeaconMesh = new THREE.Mesh(
      knotSphereGeo,
      materials.activeBeaconMaterial,
    );
    activeBeaconMesh.visible = false;
    activeBeaconMesh.renderOrder = 15;
    solidContentGroup.add(activeBeaconMesh);

    const ghostLines = new THREE.LineSegments(
      createGhostEdgesGeometry(initialSolid, propsRef.current.stickLengthCm),
      materials.ghostLineMaterial,
    );
    solidContentGroup.add(ghostLines);

    const guideFacesMesh = new THREE.Mesh(
      createFacesGeometry(
        initialSolid,
        propsRef.current.stickLengthCm,
        propsRef.current.explodeFactor,
      ),
      materials.guideFaceMaterial,
    );
    solidContentGroup.add(guideFacesMesh);

    const dualFacesMesh = new THREE.Mesh(
      createDualFacesGeometry(
        initialSolid,
        propsRef.current.stickLengthCm,
        propsRef.current.explodeFactor,
      ),
      materials.dualFaceMaterial,
    );
    dualFacesMesh.renderOrder = 2;
    solidContentGroup.add(dualFacesMesh);

    const syncSolidPivotCenter = (
      solid: PlatonicSolidSpec,
      stickLen: number,
    ) => {
      const specs = computeCraftSpecs(solid, stickLen);
      const pivotY = specs.solidHeightCm * 0.5;
      solidPivotGroup.position.set(0, pivotY, 0);
      solidContentGroup.position.set(0, -pivotY, 0);
    };

    const rebuildSolidGeometries = (
      solidOverride?: PlatonicSolidSpec,
      stickLenOverride?: number,
      explodeOverride?: number,
    ) => {
      const p = propsRef.current;
      const solid = solidOverride ?? PLATONIC_SOLIDS[p.solidId];
      const stickLen = stickLenOverride ?? p.stickLengthCm;
      const explode = explodeOverride ?? p.explodeFactor;

      syncSolidPivotCenter(solid, stickLen);

      ghostLines.geometry.dispose();
      ghostLines.geometry = createGhostEdgesGeometry(solid, stickLen);

      guideFacesMesh.geometry.dispose();
      guideFacesMesh.geometry = createFacesGeometry(solid, stickLen, explode);

      dualFacesMesh.geometry.dispose();
      dualFacesMesh.geometry = createDualFacesGeometry(solid, stickLen, explode);

      const specs = computeCraftSpecs(solid, stickLen);
      const shadowSpan = Math.max(18, specs.solidRadiusCm * 2.8);
      contactShadow.scale.set(shadowSpan / 34, shadowSpan / 34, 1);
    };

    const updateThreadInstances = (
      mesh: THREE.InstancedMesh,
      maxThreads: number,
      threads: Array<{
        from: Vec3;
        to: Vec3;
        progress: number;
        sagDepth: number;
        isActive: boolean;
        opacity: number;
        tint: number;
      }>,
      visible: boolean,
      radius: number,
      restColor: THREE.Color,
      activeColor: THREE.Color,
      skipActive = true,
    ) => {
      const opacityAttr = mesh.geometry.getAttribute(
        'instanceOpacity',
      ) as THREE.InstancedBufferAttribute;
      const hideInstances = (baseInst: number) => {
        for (let s = 0; s < SEGMENTS_PER_THREAD; s++) {
          mesh.setMatrixAt(baseInst + s, _zeroMatrix);
          opacityAttr.setX(baseInst + s, 0);
        }
      };

      for (let tIdx = 0; tIdx < maxThreads; tIdx++) {
        const t = threads[tIdx];
        const baseInst = tIdx * SEGMENTS_PER_THREAD;
        if (!visible || !t || t.progress <= 0.01 || (skipActive && t.isActive)) {
          hideInstances(baseInst);
          continue;
        }
        _vecA.set(t.from[0], t.from[1], t.from[2]);
        _vecB.set(t.to[0], t.to[1], t.to[2]);
        const span = _vecA.distanceTo(_vecB);
        if (span < 0.03) {
          hideInstances(baseInst);
          continue;
        }

        // tint 0 -> bright "being placed" colour, tint 1 -> resting colour
        _tmpColor.copy(restColor).lerp(activeColor, 1 - t.tint);
        const threadOpacity = Math.max(0, Math.min(1, t.opacity));
        for (let s = 0; s < SEGMENTS_PER_THREAD; s++) {
          const u0 = s / SEGMENTS_PER_THREAD;
          const u1 = (s + 1) / SEGMENTS_PER_THREAD;
          _segP0.lerpVectors(_vecA, _vecB, u0);
          _segP0.y -= t.sagDepth * 4 * u0 * (1 - u0);
          _segP1.lerpVectors(_vecA, _vecB, u1);
          _segP1.y -= t.sagDepth * 4 * u1 * (1 - u1);

          _dir.subVectors(_segP1, _segP0);
          const segLen = _dir.length();
          if (segLen < 0.004) {
            mesh.setMatrixAt(baseInst + s, _zeroMatrix);
            opacityAttr.setX(baseInst + s, 0);
            continue;
          }
          _mid.addVectors(_segP0, _segP1).multiplyScalar(0.5);
          _dir.normalize();
          _quat.setFromUnitVectors(_upY, _dir);
          _scale.set(radius, segLen * 1.04, radius);
          _mat4.compose(_mid, _quat, _scale);
          mesh.setMatrixAt(baseInst + s, _mat4);
          mesh.setColorAt(baseInst + s, _tmpColor);
          opacityAttr.setX(baseInst + s, threadOpacity);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      opacityAttr.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    const updateActiveOpaqueThread = (
      thread: { from: Vec3; to: Vec3; sagDepth: number } | undefined,
      radius: number,
      color: THREE.Color,
      emissiveIntensity: number,
    ) => {
      if (!thread) {
        for (const seg of activeThreadSegments) seg.visible = false;
        return;
      }
      _vecA.set(thread.from[0], thread.from[1], thread.from[2]);
      _vecB.set(thread.to[0], thread.to[1], thread.to[2]);
      const span = _vecA.distanceTo(_vecB);
      if (span < 0.02) {
        for (const seg of activeThreadSegments) seg.visible = false;
        return;
      }

      materials.activeThreadMaterial.color.copy(color);
      materials.activeThreadMaterial.emissive.copy(color);
      materials.activeThreadMaterial.emissiveIntensity = emissiveIntensity;

      for (let s = 0; s < SEGMENTS_PER_THREAD; s++) {
        const seg = activeThreadSegments[s];
        const u0 = s / SEGMENTS_PER_THREAD;
        const u1 = (s + 1) / SEGMENTS_PER_THREAD;
        _segP0.lerpVectors(_vecA, _vecB, u0);
        _segP0.y -= thread.sagDepth * 4 * u0 * (1 - u0);
        _segP1.lerpVectors(_vecA, _vecB, u1);
        _segP1.y -= thread.sagDepth * 4 * u1 * (1 - u1);

        _dir.subVectors(_segP1, _segP0);
        const segLen = _dir.length();
        if (segLen < 0.004) {
          seg.visible = false;
          continue;
        }
        _mid.addVectors(_segP0, _segP1).multiplyScalar(0.5);
        _dir.normalize();
        _quat.setFromUnitVectors(_upY, _dir);
        seg.position.copy(_mid);
        seg.quaternion.copy(_quat);
        seg.scale.set(radius, segLen * 1.05, radius);
        seg.visible = true;
      }
    };

    const setMaterialOpacity = (
      mat: THREE.MeshStandardMaterial,
      opacity: number,
    ) => {
      const nextTransparent = opacity < 0.995;
      if (mat.transparent !== nextTransparent) {
        mat.transparent = nextTransparent;
        mat.depthWrite = !nextTransparent;
        mat.needsUpdate = true;
      }
      mat.opacity = opacity;
    };

    let lastAnimState: SolidAnimationState | null = null;

    const applyAssemblyFrame = (
      progress01: number,
      explodeOverride?: number,
      solidOverride?: PlatonicSolidSpec,
      stickLenOverride?: number,
      showFaceThreadsOverride?: boolean,
      showDualFacesOverride?: boolean,
      showInfiniteDualOverride?: boolean,
      xrayInteriorOverride?: boolean,
      autoFadeOuterOverride?: boolean,
    ): SolidAnimationState => {
      const p = propsRef.current;
      const solid = solidOverride ?? PLATONIC_SOLIDS[p.solidId];
      const stickLen = stickLenOverride ?? p.stickLengthCm;
      const explode = explodeOverride ?? p.explodeFactor;
      const showFaceThreads = showFaceThreadsOverride ?? p.showFaceThreads;
      const showDualFaces = showDualFacesOverride ?? p.showDualFaces;
      const showInfiniteDual = showInfiniteDualOverride ?? p.showInfiniteDual;
      const xrayInterior = xrayInteriorOverride ?? p.xrayInterior;
      const autoFadeOuter = autoFadeOuterOverride ?? p.autoFadeOuter ?? true;
      const state = computeSolidAnimationState(
        solid,
        stickLen,
        progress01,
        explode,
      );
      lastAnimState = state;

      // Thread families carry their own per-instance opacity, so their materials
      // stay at full strength: an individual thread can never be dimmed by a
      // global material change while it is still being laid down.
      const fade = autoFadeOuter
        ? state.outerFade
        : {
            outerStickOpacity: 1,
            jointOpacity: 1,
            faceThreadOpacity: 1,
            midKnotOpacity: 1,
            dualThreadOpacity: 1,
            dualKnotOpacity: 1,
            dualFaceThreadOpacity: 1,
            infiniteThreadOpacity: 1,
            infiniteKnotOpacity: 1,
          };

      setMaterialOpacity(materials.woodDowelMaterial, fade.outerStickOpacity);
      setMaterialOpacity(materials.dowelTipMaterial, fade.outerStickOpacity);
      setMaterialOpacity(materials.jointRestMaterial, fade.jointOpacity);
      setMaterialOpacity(materials.jointCollarMaterial, fade.jointOpacity);
      materials.threadInstancedMaterial.opacity = 1;
      materials.dualThreadMaterial.opacity = 1;
      materials.dualFaceThreadMaterial.opacity = 1;
      materials.infiniteThreadMaterial.opacity = 1;
      setMaterialOpacity(materials.midKnotRestMaterial, fade.midKnotOpacity);
      setMaterialOpacity(materials.faceKnotRestMaterial, fade.dualKnotOpacity);
      setMaterialOpacity(
        materials.infiniteKnotRestMaterial,
        fade.infiniteKnotOpacity,
      );

      // Smoothly fade X-ray overlay to 0 as figure restores 100% opacity
      const tl = solid.timeline;
      let restoreFadeOut = 0;
      if (progress01 >= tl.restoreEndU) {
        restoreFadeOut = 1;
      } else if (progress01 > tl.restoreStartU) {
        restoreFadeOut =
          (progress01 - tl.restoreStartU) /
          Math.max(1e-5, tl.restoreEndU - tl.restoreStartU);
      }
      const xrayFactor = Math.max(0, 1 - restoreFadeOut);
      materials.dualXrayMaterial.opacity = 0.28 * xrayFactor;
      materials.infiniteXrayMaterial.opacity = 0.34 * xrayFactor;

      const pal = solid.threadPalette;
      _faceRestCol.setHex(pal.faceRestHex);
      _faceActCol.setHex(pal.faceActiveHex);
      _dualRestCol.setHex(pal.dualRestHex);
      _dualActCol.setHex(pal.dualActiveHex);
      _dualFaceRestCol.setHex(pal.dualFaceRestHex);
      _dualFaceActCol.setHex(pal.dualFaceActiveHex);
      _infRestCol.setHex(pal.infiniteRestHex);
      _infActCol.setHex(pal.infiniteActiveHex);

      materials.faceKnotRestMaterial.color.copy(_dualRestCol);
      materials.faceKnotRestMaterial.emissive.copy(_dualRestCol).multiplyScalar(0.18);
      materials.faceKnotActiveMaterial.color.copy(_dualActCol);
      materials.faceKnotActiveMaterial.emissive.copy(_dualActCol);
      materials.infiniteKnotRestMaterial.color.copy(_infRestCol);
      materials.infiniteKnotRestMaterial.emissive.copy(_infRestCol).multiplyScalar(0.18);
      materials.infiniteKnotActiveMaterial.color.copy(_infActCol);
      materials.infiniteKnotActiveMaterial.emissive.copy(_infActCol);

      // Slim natural rods + delicate soft exterior threads vs bold intense interior dual geometry
      const dowelRadius = Math.max(0.085, Math.min(0.145, stickLen * 0.01));
      const tipLen = dowelRadius * 1.35;
      const jointRadius = dowelRadius * 1.52;
      const faceThreadRadius = dowelRadius * 0.28;
      const midKnotRadius = dowelRadius * 0.62;
      const dualThreadRadius = dowelRadius * 0.68;
      const dualKnotRadius = dowelRadius * 0.96;
      const dualFaceThreadRadius = dowelRadius * 0.26;
      const infiniteThreadRadius = dowelRadius * 0.56;
      const infiniteKnotRadius = dowelRadius * 0.78;

      for (let i = 0; i < MAX_STICKS; i++) {
        const node = stickPool[i];
        const st = state.sticks[i];
        if (!st || st.progress <= 0.002) {
          node.group.visible = false;
          continue;
        }
        node.group.visible = true;

        _vecA.set(st.from[0], st.from[1], st.from[2]);
        _vecB.set(st.to[0], st.to[1], st.to[2]);
        _dir.subVectors(_vecB, _vecA);
        const fullLen = _dir.length();
        if (fullLen < 0.05) {
          node.group.visible = false;
          continue;
        }
        _mid.addVectors(_vecA, _vecB).multiplyScalar(0.5);
        _dir.normalize();
        _quat.setFromUnitVectors(_upY, _dir);

        node.group.position.copy(_mid);
        node.group.quaternion.copy(_quat);

        const shaftLen = Math.max(0.05, fullLen - tipLen * 2.2);
        node.shaft.scale.set(dowelRadius, shaftLen, dowelRadius);
        node.shaft.material = st.isActive
          ? materials.woodDowelActiveMaterial
          : materials.woodDowelMaterial;

        node.capA.position.set(0, shaftLen * 0.5 + tipLen * 0.5, 0);
        node.capA.scale.set(dowelRadius, tipLen, dowelRadius);
        node.capB.position.set(0, -(shaftLen * 0.5 + tipLen * 0.5), 0);
        node.capB.rotation.set(Math.PI, 0, 0);
        node.capB.scale.set(dowelRadius, tipLen, dowelRadius);
      }

      for (let i = 0; i < MAX_JOINTS; i++) {
        const node = jointPool[i];
        const j = state.joints[i];
        if (!j || j.scale <= 0.02) {
          node.group.visible = false;
          continue;
        }
        node.group.visible = true;
        node.group.position.set(j.position[0], j.position[1], j.position[2]);
        node.group.scale.setScalar(jointRadius * j.scale);
        node.core.material = j.isActive
          ? materials.jointActiveMaterial
          : materials.jointRestMaterial;
      }

      for (let i = 0; i < MAX_STICKS; i++) {
        const knot = midKnotPool[i];
        const mk = state.midKnots[i];
        if (!showFaceThreads || !mk || mk.scale <= 0.02) {
          knot.visible = false;
          continue;
        }
        knot.visible = true;
        knot.position.set(mk.position[0], mk.position[1], mk.position[2]);
        knot.scale.setScalar(midKnotRadius * mk.scale);
        knot.material = mk.isActive
          ? materials.midKnotActiveMaterial
          : materials.midKnotRestMaterial;
      }

      updateThreadInstances(
        faceThreadInstanced,
        MAX_FACE_THREADS,
        state.faceThreads,
        showFaceThreads,
        faceThreadRadius,
        _faceRestCol,
        _faceActCol,
        true,
      );

      updateThreadInstances(
        dualThreadInstanced,
        MAX_DUAL_THREADS,
        state.dualThreads,
        true,
        dualThreadRadius,
        _dualRestCol,
        _dualActCol,
        true,
      );

      updateThreadInstances(
        dualThreadXrayInstanced,
        MAX_DUAL_THREADS,
        state.dualThreads,
        xrayInterior && xrayFactor > 0.02,
        dualThreadRadius * 1.12,
        _dualRestCol,
        _dualActCol,
        true,
      );

      for (let i = 0; i < MAX_DUAL_KNOTS; i++) {
        const node = dualKnotPool[i];
        const k = state.dualKnots[i];
        if (!k || k.scale <= 0.03) {
          node.group.visible = false;
          continue;
        }
        node.group.visible = true;
        node.group.position.set(k.position[0], k.position[1], k.position[2]);
        node.group.scale.setScalar(dualKnotRadius * k.scale);
        node.core.material = k.isActive
          ? materials.faceKnotActiveMaterial
          : materials.faceKnotRestMaterial;
      }

      updateThreadInstances(
        dualFaceThreadInstanced,
        MAX_DUAL_FACE_THREADS,
        state.dualFaceThreads,
        showInfiniteDual && solid.hasInfiniteDual,
        dualFaceThreadRadius,
        _dualFaceRestCol,
        _dualFaceActCol,
        true,
      );

      for (let i = 0; i < MAX_DUAL_THREADS; i++) {
        const knot = dualMidKnotPool[i];
        const dmk = state.dualMidKnots[i];
        if (!showInfiniteDual || !solid.hasInfiniteDual || !dmk || dmk.scale <= 0.02) {
          knot.visible = false;
          continue;
        }
        knot.visible = true;
        knot.position.set(dmk.position[0], dmk.position[1], dmk.position[2]);
        knot.scale.setScalar(midKnotRadius * 0.85 * dmk.scale);
        knot.material = dmk.isActive
          ? materials.midKnotActiveMaterial
          : materials.midKnotRestMaterial;
      }

      updateThreadInstances(
        infiniteThreadInstanced,
        MAX_INFINITE_THREADS,
        state.infiniteThreads,
        showInfiniteDual && solid.hasInfiniteDual,
        infiniteThreadRadius,
        _infRestCol,
        _infActCol,
        true,
      );

      updateThreadInstances(
        infiniteThreadXrayInstanced,
        MAX_INFINITE_THREADS,
        state.infiniteThreads,
        showInfiniteDual && solid.hasInfiniteDual && xrayInterior && xrayFactor > 0.02,
        infiniteThreadRadius * 1.15,
        _infRestCol,
        _infActCol,
        true,
      );

      for (let i = 0; i < MAX_JOINTS; i++) {
        const knot = infiniteKnotPool[i];
        const ik = state.infiniteKnots[i];
        if (!showInfiniteDual || !solid.hasInfiniteDual || !ik || ik.scale <= 0.02) {
          knot.visible = false;
          continue;
        }
        knot.visible = true;
        knot.position.set(ik.position[0], ik.position[1], ik.position[2]);
        knot.scale.setScalar(infiniteKnotRadius * ik.scale);
        knot.material = ik.isActive
          ? materials.infiniteKnotActiveMaterial
          : materials.infiniteKnotRestMaterial;
      }

      // Render the single currently active thread 100% opaque + trajectory guide line
      const activePath = state.activeThreadPath;
      const showActiveThread =
        Boolean(activePath) &&
        ((activePath?.phase === 'face_threads' && showFaceThreads) ||
          activePath?.phase === 'dual_threads' ||
          ((activePath?.phase === 'dual_face_threads' ||
            activePath?.phase === 'infinite_dual') &&
            showInfiniteDual));

      if (showActiveThread && activePath) {
        let activeThreadState: { from: Vec3; to: Vec3; sagDepth: number } | undefined;
        let familyRadius = faceThreadRadius;
        let restHex = pal.faceRestHex;
        let actHex = pal.faceActiveHex;
        const tint = Math.max(0, Math.min(1, activePath.tint ?? 0));

        if (activePath.phase === 'face_threads') {
          activeThreadState = state.faceThreads.find((t) => t.isActive);
          familyRadius = faceThreadRadius;
          restHex = pal.faceRestHex;
          actHex = pal.faceActiveHex;
        } else if (activePath.phase === 'dual_threads') {
          activeThreadState = state.dualThreads.find((t) => t.isActive);
          familyRadius = dualThreadRadius;
          restHex = pal.dualRestHex;
          actHex = pal.dualActiveHex;
        } else if (activePath.phase === 'dual_face_threads') {
          activeThreadState = state.dualFaceThreads.find((t) => t.isActive);
          familyRadius = dualFaceThreadRadius;
          restHex = pal.dualFaceRestHex;
          actHex = pal.dualFaceActiveHex;
        } else if (activePath.phase === 'infinite_dual') {
          activeThreadState = state.infiniteThreads.find((t) => t.isActive);
          familyRadius = infiniteThreadRadius;
          restHex = pal.infiniteRestHex;
          actHex = pal.infiniteActiveHex;
        }

        // The active thread cools from its bright "being placed" colour and extra
        // thickness to exactly the resting colour/radius, so the hand-off to the
        // instanced mesh has no visible pop.
        _tmpColor.setHex(actHex);
        _tmpActiveColor.setHex(restHex).lerp(_tmpColor, 1 - tint);
        const activeRadius = familyRadius * (1.5 - 0.5 * tint);
        const activeEmissive = 0.35 * (1 - tint);

        updateActiveOpaqueThread(
          activeThreadState,
          activeRadius,
          _tmpActiveColor,
          activeEmissive,
        );

        const guideFade = 1 - tint;

        // Trajectory preview guide from start -> end during origin & introduce
        if (
          activePath.subPhase === 'origin' ||
          activePath.subPhase === 'introduce'
        ) {
          const posAttr = activeGuideGeo.getAttribute(
            'position',
          ) as THREE.BufferAttribute;
          posAttr.setXYZ(0, ...activePath.from);
          posAttr.setXYZ(1, ...activePath.to);
          posAttr.needsUpdate = true;
          activeGuideLine.visible = true;
        } else {
          activeGuideLine.visible = false;
        }

        activeOriginMat.opacity = 0.96 * guideFade;
        activePassMat.opacity = 0.94 * guideFade;
        materials.activeBeaconMaterial.opacity = 0.95 * guideFade;

        activeOriginMesh.visible = guideFade > 0.02;
        activeOriginMesh.position.set(...activePath.from);
        activeOriginMesh.scale.setScalar(
          dowelRadius * (activePath.subPhase === 'origin' ? 1.85 : 1.3),
        );

        if (activePath.passThrough && guideFade > 0.02) {
          activePassMesh.visible = true;
          activePassMesh.position.set(...activePath.passThrough);
          activePassMesh.scale.setScalar(dowelRadius * 1.5);
          activePassMesh.lookAt(camera.position);
        } else {
          activePassMesh.visible = false;
        }

        activeBeaconMesh.visible = guideFade > 0.02;
        activeBeaconMesh.position.set(...activePath.tip);
        activeBeaconMesh.scale.setScalar(
          dowelRadius * (activePath.subPhase === 'tie' ? 1.85 : 1.45),
        );
      } else {
        updateActiveOpaqueThread(undefined, faceThreadRadius, _faceActCol, 0);
        activeGuideLine.visible = false;
        activeOriginMesh.visible = false;
        activePassMesh.visible = false;
        activeBeaconMesh.visible = false;
      }

      ghostLines.visible = p.showGhost && explode < 0.02;
      guideFacesMesh.visible = p.showFaces;
      dualFacesMesh.visible =
        showDualFaces &&
        (state.completedDual ||
          state.placedDualThreadCount >= solid.dualEdges.length);

      return state;
    };

    let camGoalPos: THREE.Vector3 | null = null;
    let camGoalTarget: THREE.Vector3 | null = null;

    controls.addEventListener('start', () => {
      camGoalPos = null;
      camGoalTarget = null;
      if (!userManualCameraRef.current) {
        userManualCameraRef.current = true;
        propsRef.current.onUserCameraControl?.(true);
      }
    });
    controls.addEventListener('change', () => {
      if (!propsRef.current.isPlaying && !camGoalPos) {
        requestRender();
      }
    });

    let loopTimerId = 0;
    let loopRafId = 0;
    let staticRafId = 0;
    let loopRunning = false;
    let lastTickTime = performance.now();
    let lastUiReportTime = 0;

    function clearLoopTimers() {
      cancelAnimationFrame(loopRafId);
      clearTimeout(loopTimerId);
      loopRafId = 0;
      loopTimerId = 0;
    }

    function afterDraw(cb: () => void, holdMs = 35) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        loopTimerId = window.setTimeout(cb, holdMs);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (!loopRunning) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          loopTimerId = window.setTimeout(poll, 4);
        } else {
          if (sync) gl.deleteSync(sync);
          loopTimerId = window.setTimeout(cb, holdMs);
        }
      };
      loopTimerId = window.setTimeout(poll, 4);
    }

    function applyCameraAndTilt(dt: number, state: SolidAnimationState) {
      const p = propsRef.current;
      const solid = PLATONIC_SOLIDS[p.solidId];
      const metrics = getSolidCameraMetrics(solid, p.stickLengthCm);

      if (
        p.teacherSyncProgress !== null &&
        p.teacherSyncProgress !== undefined
      ) {
        const synced = getTeacherSyncedCameraPose(
          p.solidId,
          p.teacherSyncProgress,
          metrics.centerY,
          metrics.distance,
        );
        solidPivotGroup.rotation.set(...synced.tiltEulerRad);
        camera.position.set(...synced.position);
        controls.target.set(...synced.target);
        camGoalPos = null;
        camGoalTarget = null;
        return;
      }

      solidPivotGroup.rotation.set(0, 0, 0);

      if (
        p.isPlaying &&
        p.guidedCamera !== false &&
        !userManualCameraRef.current &&
        camGoalPos === null
      ) {
        const guided = computeGuidedTutorialCameraPose({
          centerY: metrics.centerY,
          distance: metrics.distance,
          progress: liveProgressRef.current,
          activeFocus: state.activeFocus,
          isStepPause: state.isStepPause,
          isRestoringOpacity: state.isRestoringOpacity,
        });
        const lambda = 3.2;
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          guided.position[0],
          lambda,
          dt,
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          guided.position[1],
          lambda,
          dt,
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          guided.position[2],
          lambda,
          dt,
        );
        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          guided.target[0],
          lambda,
          dt,
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          guided.target[1],
          lambda,
          dt,
        );
        controls.target.z = THREE.MathUtils.damp(
          controls.target.z,
          guided.target[2],
          lambda,
          dt,
        );
      } else if (camGoalPos && camGoalTarget) {
        const lambda = 7.5;
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          camGoalPos.x,
          lambda,
          dt,
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          camGoalPos.y,
          lambda,
          dt,
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          camGoalPos.z,
          lambda,
          dt,
        );
        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          camGoalTarget.x,
          lambda,
          dt,
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          camGoalTarget.y,
          lambda,
          dt,
        );
        controls.target.z = THREE.MathUtils.damp(
          controls.target.z,
          camGoalTarget.z,
          lambda,
          dt,
        );
        if (
          camera.position.distanceTo(camGoalPos) < 0.08 &&
          controls.target.distanceTo(camGoalTarget) < 0.08
        ) {
          camera.position.copy(camGoalPos);
          controls.target.copy(camGoalTarget);
          camGoalPos = null;
          camGoalTarget = null;
        }
      }
    }

    function stepLoop() {
      if (!loopRunning) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTickTime) / 1000);
      lastTickTime = now;

      const p = propsRef.current;
      const solid = PLATONIC_SOLIDS[p.solidId];
      const syncActive =
        p.teacherSyncProgress !== null && p.teacherSyncProgress !== undefined;

      if (syncActive) {
        liveProgressRef.current = 1;
        lastReportedProgressRef.current = 1;
      } else if (p.isPlaying) {
        const baseCycleSec = solid.timeline.totalSec;
        if (p.manualMode) {
          const prevU = liveProgressRef.current;
          if (prevU < 1) {
            const nextU = Math.min(
              1,
              prevU + (dt * p.playbackSpeed) / baseCycleSec,
            );
            const crossed = findCrossedStepEnd(solid, prevU, nextU);
            if (crossed) {
              liveProgressRef.current = crossed.endU;
              lastReportedProgressRef.current = crossed.endU;
              p.onProgressTick(crossed.endU);
              p.onManualStepComplete?.(crossed.stepIndex, crossed.endU);
            } else {
              liveProgressRef.current = nextU;
              if (now - lastUiReportTime > 120 || nextU >= 1) {
                lastUiReportTime = now;
                lastReportedProgressRef.current = nextU;
                p.onProgressTick(nextU);
              }
            }
          }
        } else if (liveProgressRef.current >= 1) {
          holdPauseRef.current += dt;
          if (holdPauseRef.current >= 2.2) {
            holdPauseRef.current = 0;
            liveProgressRef.current = 0;
          }
          if (now - lastUiReportTime > 120) {
            lastUiReportTime = now;
            lastReportedProgressRef.current = liveProgressRef.current;
            p.onProgressTick(liveProgressRef.current);
          }
        } else {
          liveProgressRef.current = Math.min(
            1,
            liveProgressRef.current + (dt * p.playbackSpeed) / baseCycleSec,
          );
          if (now - lastUiReportTime > 120 || liveProgressRef.current >= 1) {
            lastUiReportTime = now;
            lastReportedProgressRef.current = liveProgressRef.current;
            p.onProgressTick(liveProgressRef.current);
          }
        }
      } else {
        liveProgressRef.current = p.progress;
        lastReportedProgressRef.current = p.progress;
      }

      const animState = applyAssemblyFrame(liveProgressRef.current);
      applyCameraAndTilt(dt, animState);
      controls.update();
      renderer.render(scene, camera);

      if (p.isPlaying || camGoalPos !== null) {
        if (isSoftwareGl) afterDraw(stepLoop, 35);
        else loopRafId = requestAnimationFrame(stepLoop);
      } else {
        loopRunning = false;
      }
    }

    function ensureLoop() {
      cancelAnimationFrame(staticRafId);
      staticRafId = 0;
      if (loopRunning) return;
      loopRunning = true;
      lastTickTime = performance.now();
      if (isSoftwareGl) loopTimerId = window.setTimeout(stepLoop, 0);
      else loopRafId = requestAnimationFrame(stepLoop);
    }

    function requestRender() {
      if (loopRunning) {
        if (!propsRef.current.isPlaying && camGoalPos === null) {
          loopRunning = false;
          clearLoopTimers();
        } else {
          return;
        }
      }
      cancelAnimationFrame(staticRafId);
      staticRafId = requestAnimationFrame(() => {
        staticRafId = 0;
        const p = propsRef.current;
        const syncActive =
          p.teacherSyncProgress !== null &&
          p.teacherSyncProgress !== undefined;
        if (syncActive) {
          liveProgressRef.current = 1;
        } else if (!p.isPlaying) {
          liveProgressRef.current = p.progress;
          lastReportedProgressRef.current = p.progress;
        }
        const animState = applyAssemblyFrame(liveProgressRef.current);
        applyCameraAndTilt(0.016, animState);
        controls.update();
        renderer.render(scene, camera);
      });
    }

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      if (w < 2 || h < 2) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      const animState = applyAssemblyFrame(liveProgressRef.current);
      applyCameraAndTilt(0.016, animState);
      controls.update();
      renderer.render(scene, camera);
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
      handleResize();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener(
      'webglcontextrestored',
      handleContextRestored,
    );

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    syncSolidPivotCenter(initialSolid, propsRef.current.stickLengthCm);
    const initialState = applyAssemblyFrame(liveProgressRef.current);
    applyCameraAndTilt(0.016, initialState);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    controls.update();
    renderer.render(scene, camera);
    if (propsRef.current.isPlaying) {
      ensureLoop();
    } else {
      requestRender();
    }

    sceneApiRef.current = {
      requestRender: () => {
        if (propsRef.current.isPlaying || camGoalPos !== null) {
          ensureLoop();
        } else {
          requestRender();
        }
      },
      rebuildSolidGeometries: () => {
        userManualCameraRef.current = false;
        propsRef.current.onUserCameraControl?.(false);
        rebuildSolidGeometries();
        const p = propsRef.current;
        if (!p.isPlaying) {
          liveProgressRef.current = p.progress;
          lastReportedProgressRef.current = p.progress;
        }
        const animState = applyAssemblyFrame(liveProgressRef.current);
        applyCameraAndTilt(0.016, animState);
        controls.update();
        renderer.render(scene, camera);
        if (p.isPlaying) ensureLoop();
        else requestRender();
      },
      triggerCameraTransition: (preset: SolidCameraPreset) => {
        userManualCameraRef.current = false;
        propsRef.current.onUserCameraControl?.(false);
        const p = propsRef.current;
        const solid = PLATONIC_SOLIDS[p.solidId];
        let pos: [number, number, number];
        let target: [number, number, number];
        if (p.guidedCamera !== false && p.isPlaying) {
          const metrics = getSolidCameraMetrics(solid, p.stickLengthCm);
          const animState = applyAssemblyFrame(liveProgressRef.current);
          const guided = computeGuidedTutorialCameraPose({
            centerY: metrics.centerY,
            distance: metrics.distance,
            progress: liveProgressRef.current,
            activeFocus: animState.activeFocus,
            isStepPause: animState.isStepPause,
            isRestoringOpacity: animState.isRestoringOpacity,
          });
          pos = guided.position;
          target = guided.target;
        } else {
          const presetPose = getPresetCameraTargetAndPos(
            solid,
            p.stickLengthCm,
            preset,
          );
          pos = presetPose.pos;
          target = presetPose.target;
        }
        if (isSoftwareGl) {
          camera.position.set(...pos);
          controls.target.set(...target);
          controls.update();
          camGoalPos = null;
          camGoalTarget = null;
          requestRender();
        } else {
          camGoalPos = new THREE.Vector3(...pos);
          camGoalTarget = new THREE.Vector3(...target);
          ensureLoop();
        }
      },
      exportVideo: async (
        scope,
        perspective,
        quality,
        speed,
        maxSizeMb,
        onProgress,
      ) => {
        const p = propsRef.current;
        const initialSolid = PLATONIC_SOLIDS[p.solidId];
        const prevShowGhost = ghostLines.visible;
        const prevPivotRot = solidPivotGroup.rotation.clone();
        let lastExportSolidId: PlatonicSolidId = initialSolid.id;

        const idsToLoad: PlatonicSolidId[] =
          scope === 'all_solids' ? [...PLATONIC_SOLID_ORDER] : [initialSolid.id];
        const teacherImages: Partial<
          Record<PlatonicSolidId, HTMLImageElement | null>
        > = {};
        const teacherVideos: Partial<
          Record<PlatonicSolidId, HTMLVideoElement | null>
        > = {};

        await Promise.all(
          idsToLoad.flatMap((id) => [
            new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                teacherImages[id] = img;
                resolve();
              };
              img.onerror = () => {
                teacherImages[id] = null;
                resolve();
              };
              img.src = TEACHER_CLIP_SPECS[id].posterSrc;
            }),
            new Promise<void>((resolve) => {
              const video = document.createElement('video');
              video.muted = true;
              video.playsInline = true;
              video.preload = 'auto';
              let settled = false;
              const finish = (ok: boolean) => {
                if (settled) return;
                settled = true;
                teacherVideos[id] = ok ? video : null;
                resolve();
              };
              const timer = window.setTimeout(() => finish(false), 4500);
              video.addEventListener(
                'loadeddata',
                () => {
                  window.clearTimeout(timer);
                  finish(true);
                },
                { once: true },
              );
              video.addEventListener(
                'error',
                () => {
                  window.clearTimeout(timer);
                  finish(false);
                },
                { once: true },
              );
              video.src = TEACHER_CLIP_SPECS[id].videoSrc;
              video.load();
            }),
          ]),
        );

        const solidWeights = PLATONIC_SOLID_ORDER.map((id) =>
          getSolidChapterDurationSec(id, speed, true),
        );

        try {
          return await exportSceneVideo({
            renderer,
            scene,
            camera,
            prepareFrame: (clipProgress01) => {
              let targetSolid = initialSolid;
              let targetStickLen = p.stickLengthCm;
              let localCameraProgress = clipProgress01;
              let solidNumber = 1;
              const totalSolids =
                scope === 'all_solids' ? PLATONIC_SOLID_ORDER.length : 1;

              if (scope === 'all_solids') {
                const { solidIndex, segmentProgress } =
                  computeWeightedMultiSolidSegment(clipProgress01, solidWeights);
                const nextId = PLATONIC_SOLID_ORDER[solidIndex];
                targetSolid = PLATONIC_SOLIDS[nextId];
                targetStickLen = targetSolid.recommendedStickCm;
                localCameraProgress = segmentProgress;
                solidNumber = solidIndex + 1;
              }

              if (targetSolid.id !== lastExportSolidId) {
                lastExportSolidId = targetSolid.id;
                rebuildSolidGeometries(targetSolid, targetStickLen, 0);
              }

              const chapterDurationSec = getSolidChapterDurationSec(
                targetSolid.id,
                speed,
                true,
              );
              const assemblyProgress = computeAssemblyTimelineProgress(
                localCameraProgress,
                speed,
                chapterDurationSec,
                true,
              );
              const animState = applyAssemblyFrame(
                assemblyProgress,
                0,
                targetSolid,
                targetStickLen,
                true,
                p.showDualFaces,
                true,
                true,
                true,
              );

              const metrics = getSolidCameraMetrics(targetSolid, targetStickLen);
              const baseOverlay = getVideoOverlayMetadata(
                targetSolid,
                targetStickLen,
                assemblyProgress,
              );

              const chapterTitle =
                scope === 'all_solids'
                  ? `${baseOverlay.greekSubtitle} · Figura ${solidNumber}/${totalSolids}`
                  : baseOverlay.greekSubtitle;

              return {
                solidId: targetSolid.id,
                assemblyProgress,
                cameraProgress: localCameraProgress,
                chapterDurationSec,
                centerY: metrics.centerY,
                distance: metrics.distance,
                activeFocus: animState.activeFocus,
                isStepPause: animState.isStepPause,
                isRestoringOpacity: animState.isRestoringOpacity,
                applySolidTilt: (tiltEulerRad) => {
                  solidPivotGroup.rotation.set(...tiltEulerRad);
                },
                overlay: {
                  ...baseOverlay,
                  greekSubtitle: chapterTitle,
                },
                chapterIntro: {
                  chapterNumber: solidNumber,
                  totalChapters: totalSolids,
                  solidName: targetSolid.name,
                  dualName: targetSolid.dualName,
                  greekSubtitle: targetSolid.greekName,
                  specsLine: baseOverlay.specsLine,
                },
                teacherVideo: teacherVideos[targetSolid.id] ?? null,
                teacherImage: teacherImages[targetSolid.id] ?? null,
                comparisonTitle: targetSolid.name,
              };
            },
            restoreAfterExport: () => {
              solidPivotGroup.rotation.copy(prevPivotRot);
              ghostLines.visible = prevShowGhost;
              rebuildSolidGeometries();
              applyAssemblyFrame(liveProgressRef.current);
              handleResize();
            },
            options: {
              scope,
              solidId: initialSolid.id,
              perspective,
              quality,
              speed,
              threadCount:
                initialSolid.faceTensionThreads.length +
                initialSolid.dualEdges.length +
                initialSolid.dualFaceThreads.length +
                initialSolid.infiniteEdges.length,
              maxSizeMb,
              solidSlug:
                scope === 'all_solids'
                  ? '5-solidos-platonicos-tutorial'
                  : initialSolid.id,
              onProgress,
            },
          });
        } finally {
          for (const v of Object.values(teacherVideos)) {
            if (v) {
              v.pause();
              v.removeAttribute('src');
              v.load();
            }
          }
        }
      },
    };

    return () => {
      loopRunning = false;
      clearLoopTimers();
      cancelAnimationFrame(staticRafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        handleContextRestored,
      );
      controls.dispose();
      cylGeo.dispose();
      tipCapGeo.dispose();
      jointSphereGeo.dispose();
      jointCollarGeo.dispose();
      threadCylGeo.dispose();
      knotSphereGeo.dispose();
      knotCollarGeo.dispose();
      for (const tm of threadInstancedMeshes) {
        tm.geometry.dispose();
        tm.dispose();
      }
      activeGuideGeo.dispose();
      ghostLines.geometry.dispose();
      guideFacesMesh.geometry.dispose();
      dualFacesMesh.geometry.dispose();
      benchMesh.geometry.dispose();
      benchMat.dispose();
      gridHelper.geometry.dispose();
      for (const gm of gridMats) gm.dispose();
      contactShadowGeo.dispose();
      contactShadowMat.dispose();
      activeOriginMat.dispose();
      activePassMat.dispose();
      materials.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    sceneApiRef.current?.rebuildSolidGeometries();
  }, [props.solidId, props.stickLengthCm, props.explodeFactor]);

  // Zoom (field of view) can change at any time, even while the animation runs:
  // it only touches the projection matrix, never the assembly or camera path.
  useEffect(() => {
    const cam = cameraRef.current;
    if (!cam) return;
    const next = Math.max(
      MIN_CAMERA_FOV,
      Math.min(MAX_CAMERA_FOV, props.fov ?? DEFAULT_CAMERA_FOV),
    );
    if (Math.abs(cam.fov - next) < 0.01) return;
    cam.fov = next;
    cam.updateProjectionMatrix();
    sceneApiRef.current?.requestRender();
  }, [props.fov]);

  useEffect(() => {
    sceneApiRef.current?.triggerCameraTransition(props.cameraPreset);
  }, [
    props.solidId,
    props.stickLengthCm,
    props.cameraPreset,
    props.cameraPresetSeq,
    props.resetCameraSeq,
  ]);

  useEffect(() => {
    if (props.guidedCamera) {
      userManualCameraRef.current = false;
      props.onUserCameraControl?.(false);
    }
    sceneApiRef.current?.requestRender();
  }, [
    props.progress,
    props.isPlaying,
    props.manualMode,
    props.playbackSpeed,
    props.explodeFactor,
    props.showFaces,
    props.showFaceThreads,
    props.showDualFaces,
    props.showInfiniteDual,
    props.xrayInterior,
    props.autoFadeOuter,
    props.guidedCamera,
    props.teacherSyncProgress,
    props.showGhost,
  ]);

  if (useCanvas2DFallback) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#F1F4F8]">
        <PlatonicCanvas2DFallback
          solidId={props.solidId}
          stickLengthCm={props.stickLengthCm}
          progress={props.progress}
          isPlaying={props.isPlaying}
          manualMode={props.manualMode}
          playbackSpeed={props.playbackSpeed}
          explodeFactor={props.explodeFactor}
          showFaceThreads={props.showFaceThreads}
          showDualFaces={props.showDualFaces}
          showInfiniteDual={props.showInfiniteDual}
          showGhost={props.showGhost}
          cameraPreset={props.cameraPreset}
          cameraPresetSeq={props.cameraPresetSeq}
          resetCameraSeq={props.resetCameraSeq}
          fov={props.fov}
          onProgressTick={props.onProgressTick}
          onManualStepComplete={props.onManualStepComplete}
          onUserCameraControl={props.onUserCameraControl}
        />
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#F1F4F8]">
      <div ref={mountRef} className="h-full w-full" />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#F1F4F8]/95 p-6 text-center">
          <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-semibold text-[#0B0F19]">
              Contexto gráfico pausado
            </p>
            <p className="mt-1 text-xs text-slate-600">
              El navegador liberó memoria WebGL temporalmente. Recarga la pestaña para restaurar la vista 3D.
            </p>
          </div>
        </div>
      )}
    </div>
  );
});
