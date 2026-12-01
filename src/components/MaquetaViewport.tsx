import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  computeMaquetaAnimationState,
  findCrossedMaquetaStepEnd,
} from '../maquetas/cuboTensadoModel';
import type {
  ArchitecturalMaquetaSpec,
  MaquetaLayerId,
  MaquetaMembraneSpec,
  MaquetaOculusCoreSpec,
} from '../maquetas/maquetaTypes';
import {
  FrameTimeGovernor,
  type GraphicsQualityPreset,
  resolveGraphicsProfile,
} from '../scene/graphicsProfile';

export type MaquetaCameraPreset = '3_4' | 'zenith' | 'isometric' | 'interior';

export interface MaquetaSelectedComponent {
  id: string;
  label: string;
  category: string;
  material: string;
  stepIndex: number;
  estimated: boolean;
}

export interface MaquetaViewportProps {
  spec: ArchitecturalMaquetaSpec;
  progress: number;
  isPlaying: boolean;
  manualMode?: boolean;
  playbackSpeed: number;
  explodeFactor: number;
  visibleLayers: Record<MaquetaLayerId, boolean>;
  xrayOuter: boolean;
  autoFadeOuter?: boolean;
  guidedCamera?: boolean;
  highlightEstimated: boolean;
  qualityPreset?: GraphicsQualityPreset;
  cameraPreset: MaquetaCameraPreset;
  cameraPresetSeq: number;
  resetCameraSeq: number;
  fov: number;
  onProgressTick: (nextProgress: number) => void;
  onManualStepComplete?: (stepIndex: number, endU: number) => void;
  onPlaybackComplete: () => void;
  onSelectComponent: (item: MaquetaSelectedComponent | null) => void;
  onUserCameraControl?: (moved: boolean) => void;
}

interface PrecomputedMeshBuffers {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
  colors?: Float32Array;
}

const MAX_BATCH_MEMBRANES = 48;

const PRECOMPUTED_MEMBRANE_CACHE = new Map<string, PrecomputedMeshBuffers>();
const PRECOMPUTED_OCULUS_CACHE = new Map<string, PrecomputedMeshBuffers>();

function getPrecomputedStarBuffers(
  specId: string,
  mem: MaquetaMembraneSpec,
): PrecomputedMeshBuffers {
  const key = `${specId}:v2:${mem.id}`;
  const cached = PRECOMPUTED_MEMBRANE_CACHE.get(key);
  if (cached) return cached;

  const radialSegs = 5;
  const angularSegs = 28;
  const center = new THREE.Vector3(...mem.center);
  const normal = new THREE.Vector3(...mem.outwardNormal).normalize();
  const tips = mem.tips.map((t) => new THREE.Vector3(...t));

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const chord = new THREE.Vector3();
  const bndOut = new THREE.Vector3();
  const getBoundaryPoint = (theta: number): THREE.Vector3 => {
    const normAng = ((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const sectorF = (normAng / (Math.PI * 2)) * 4;
    const i0 = Math.floor(sectorF) % 4;
    const i1 = (i0 + 1) % 4;
    const f = sectorF - Math.floor(sectorF);
    chord.lerpVectors(tips[i0], tips[i1], f);
    // Smooth catenary pinch creating sharp star spires & wide open arcs
    const pinch = Math.pow(Math.sin(f * Math.PI), 0.82) * mem.concavity;
    bndOut.lerpVectors(chord, center, pinch);
    return bndOut;
  };

  positions.push(center.x, center.y, center.z);
  uvs.push(0.5, 0.5);

  const pTmp = new THREE.Vector3();
  for (let r = 1; r <= radialSegs; r++) {
    const u = r / radialSegs;
    const radialEase = Math.pow(u, 0.84);
    for (let a = 0; a < angularSegs; a++) {
      const theta = (a / angularSegs) * Math.PI * 2;
      const bnd = getBoundaryPoint(theta);
      pTmp.lerpVectors(center, bnd, radialEase);
      // Strong 3D hyperbolic saddle wave along normal
      const saddleWave = Math.cos(theta * 2) * 0.36 * u * (1 - u);
      pTmp.addScaledVector(normal, saddleWave);
      positions.push(pTmp.x, pTmp.y, pTmp.z);
      uvs.push(0.5 + Math.cos(theta) * 0.5 * u, 0.5 + Math.sin(theta) * 0.5 * u);
    }
  }

  for (let a = 0; a < angularSegs; a++) {
    const nextA = (a + 1) % angularSegs;
    indices.push(0, 1 + a, 1 + nextA);
  }
  for (let r = 1; r < radialSegs; r++) {
    const ring0 = 1 + (r - 1) * angularSegs;
    const ring1 = 1 + r * angularSegs;
    for (let a = 0; a < angularSegs; a++) {
      const nextA = (a + 1) % angularSegs;
      const v00 = ring0 + a;
      const v01 = ring0 + nextA;
      const v10 = ring1 + a;
      const v11 = ring1 + nextA;
      indices.push(v00, v10, v11);
      indices.push(v00, v11, v01);
    }
  }

  const tmpGeo = new THREE.BufferGeometry();
  tmpGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  tmpGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  tmpGeo.setIndex(indices);
  tmpGeo.computeVertexNormals();

  const built: PrecomputedMeshBuffers = {
    positions: new Float32Array(positions),
    normals: new Float32Array((tmpGeo.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
  tmpGeo.dispose();
  PRECOMPUTED_MEMBRANE_CACHE.set(key, built);
  return built;
}

function getPrecomputedOculusBuffers(
  specId: string,
  core: MaquetaOculusCoreSpec,
): PrecomputedMeshBuffers {
  const cacheKey = `${specId}:v2`;
  const cached = PRECOMPUTED_OCULUS_CACHE.get(cacheKey);
  if (cached) return cached;

  const segsU = 48;
  const segsV = 12;
  const c = new THREE.Vector3(...core.center);
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const innerCol = new THREE.Color(core.secondaryColorHex);
  const outerCol = new THREE.Color(core.colorHex);
  const mixCol = new THREE.Color();

  for (let iv = 0; iv <= segsV; iv++) {
    const v = iv / segsV;
    const dv = (v - 0.5) * 2;
    const absDv = Math.abs(dv);
    const yOff = -dv * core.funnelDepthCm;
    const baseR =
      core.innerOculusRadiusCm +
      (core.outerRadiusCm - core.innerOculusRadiusCm) * Math.pow(absDv, 1.38);

    mixCol.copy(innerCol).lerp(outerCol, Math.pow(absDv, 0.72));

    for (let iu = 0; iu < segsU; iu++) {
      const theta = (iu / segsU) * Math.PI * 2;
      const rimStrength = Math.pow(absDv, 1.15);
      // 12 crisp sunburst cusps where tension threads pull the central oculus rim
      const cuspWave = Math.pow(
        0.5 + 0.5 * Math.cos(theta * 6 + (dv > 0 ? Math.PI / 6 : 0)),
        1.75,
      );
      const scallop = 0.82 + 0.44 * rimStrength * cuspWave;
      const crease = Math.sin(absDv * Math.PI * 2.5) * 0.08;
      const r = baseR * scallop + crease;
      positions.push(
        c.x + Math.cos(theta) * r,
        c.y + yOff,
        c.z + Math.sin(theta) * r,
      );
      colors.push(mixCol.r, mixCol.g, mixCol.b);
      uvs.push(iu / segsU, v);
    }
  }

  for (let iv = 0; iv < segsV; iv++) {
    const r0 = iv * segsU;
    const r1 = (iv + 1) * segsU;
    for (let iu = 0; iu < segsU; iu++) {
      const nextU = (iu + 1) % segsU;
      indices.push(r0 + iu, r1 + iu, r1 + nextU);
      indices.push(r0 + iu, r1 + nextU, r0 + nextU);
    }
  }

  const tmpGeo = new THREE.BufferGeometry();
  tmpGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  tmpGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  tmpGeo.setIndex(indices);
  tmpGeo.computeVertexNormals();

  const built: PrecomputedMeshBuffers = {
    positions: new Float32Array(positions),
    normals: new Float32Array((tmpGeo.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array),
    colors: new Float32Array(colors),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
  tmpGeo.dispose();
  PRECOMPUTED_OCULUS_CACHE.set(cacheKey, built);
  return built;
}

function geometryFromPrecomputed(buf: PrecomputedMeshBuffers): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(buf.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(buf.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(buf.uvs, 2));
  if (buf.colors) {
    geo.setAttribute('color', new THREE.BufferAttribute(buf.colors, 3));
  }
  geo.setIndex(new THREE.BufferAttribute(buf.indices, 1));
  return geo;
}

interface BatchedMembraneEntry {
  specIdx: number;
  batchIdx: number;
  spec: MaquetaMembraneSpec;
  meta: MaquetaSelectedComponent;
  triStart: number;
  triEnd: number;
  baseOpacity: number;
}

interface BatchedMembraneLayer {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  mat: THREE.MeshLambertMaterial;
  entries: BatchedMembraneEntry[];
  uMemState: THREE.Vector2[];
  uniformsRef: {
    uExplode: { value: number };
    uHighlightEst: { value: number };
  };
}

function createBatchedMembraneLayer(
  specId: string,
  items: Array<{ specIdx: number; spec: MaquetaMembraneSpec }>,
  tulleTex: THREE.CanvasTexture,
  renderOrder: number,
): BatchedMembraneLayer {
  let totalVerts = 0;
  let totalIndices = 0;
  const cachedBuffers = items.map(({ spec }) => getPrecomputedStarBuffers(specId, spec));
  for (const buf of cachedBuffers) {
    totalVerts += buf.positions.length / 3;
    totalIndices += buf.indices.length;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const aMemIdx = new Float32Array(totalVerts);
  const aMemPivot = new Float32Array(totalVerts * 3);
  const aMemOutward = new Float32Array(totalVerts * 3);
  const aMemEstimated = new Float32Array(totalVerts);
  const indices = new Uint16Array(totalIndices);

  const entries: BatchedMembraneEntry[] = [];
  const tmpColor = new THREE.Color();
  const tmpOutward = new THREE.Vector3();

  let vOffset = 0;
  let iOffset = 0;

  items.forEach(({ specIdx, spec }, batchIdx) => {
    const buf = cachedBuffers[batchIdx];
    const vertCount = buf.positions.length / 3;
    positions.set(buf.positions, vOffset * 3);
    normals.set(buf.normals, vOffset * 3);
    uvs.set(buf.uvs, vOffset * 2);

    tmpColor.setHex(spec.colorHex);
    tmpOutward.set(...spec.outwardNormal).normalize();
    const estVal = spec.estimated ? 1 : 0;

    for (let v = 0; v < vertCount; v++) {
      const vi = vOffset + v;
      aMemIdx[vi] = batchIdx;
      aMemEstimated[vi] = estVal;
      const vi3 = vi * 3;
      colors[vi3] = tmpColor.r;
      colors[vi3 + 1] = tmpColor.g;
      colors[vi3 + 2] = tmpColor.b;

      aMemPivot[vi3] = spec.center[0];
      aMemPivot[vi3 + 1] = spec.center[1];
      aMemPivot[vi3 + 2] = spec.center[2];

      aMemOutward[vi3] = tmpOutward.x;
      aMemOutward[vi3 + 1] = tmpOutward.y;
      aMemOutward[vi3 + 2] = tmpOutward.z;
    }

    const triStart = iOffset / 3;
    for (let k = 0; k < buf.indices.length; k++) {
      indices[iOffset + k] = buf.indices[k] + vOffset;
    }
    iOffset += buf.indices.length;
    const triEnd = iOffset / 3;

    entries.push({
      specIdx,
      batchIdx,
      spec,
      meta: {
        id: spec.id,
        label: spec.label,
        category: spec.kind === 'corner_collar' ? 'Faldón perimetral' : 'Membrana anticlástica',
        material: spec.materialName,
        stepIndex: spec.stepIndex,
        estimated: Boolean(spec.estimated),
      },
      triStart,
      triEnd,
      baseOpacity: spec.opacity,
    });

    vOffset += vertCount;
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aMemIdx', new THREE.BufferAttribute(aMemIdx, 1));
  geo.setAttribute('aMemPivot', new THREE.BufferAttribute(aMemPivot, 3));
  geo.setAttribute('aMemOutward', new THREE.BufferAttribute(aMemOutward, 3));
  geo.setAttribute('aMemEstimated', new THREE.BufferAttribute(aMemEstimated, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();

  const uMemState: THREE.Vector2[] = Array.from(
    { length: MAX_BATCH_MEMBRANES },
    () => new THREE.Vector2(1, 1),
  );
  const uniformsRef = {
    uExplode: { value: 0 },
    uHighlightEst: { value: 0 },
  };

  const mat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    vertexColors: true,
    map: tulleTex,
    transparent: true,
    opacity: 1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  mat.customProgramCacheKey = () => 'lesscad-batched-membrane-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMemState = { value: uMemState };
    shader.uniforms.uExplode = uniformsRef.uExplode;
    shader.uniforms.uHighlightEst = uniformsRef.uHighlightEst;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec2 uMemState[${MAX_BATCH_MEMBRANES}];
uniform float uExplode;
uniform float uHighlightEst;
attribute float aMemIdx;
attribute vec3 aMemPivot;
attribute vec3 aMemOutward;
attribute float aMemEstimated;
varying float vMemAlpha;
varying float vMemEst;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
int mIdx = clamp(int(aMemIdx + 0.5), 0, ${MAX_BATCH_MEMBRANES - 1});
vec2 mSt = uMemState[mIdx];
float mProg = mSt.x;
float mAlpha = mSt.y;
vMemAlpha = mAlpha;
vMemEst = aMemEstimated * uHighlightEst;
if (mProg <= 0.01 || mAlpha <= 0.01) {
  transformed = aMemPivot;
} else {
  float s = 0.08 + 0.92 * mProg;
  transformed = aMemPivot + (position - aMemPivot) * s + aMemOutward * (uExplode * 5.2);
}`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vMemAlpha;
varying float vMemEst;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (vMemAlpha <= 0.01) discard;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.059, 0.463, 0.431), vMemEst * 0.55);
diffuseColor.a *= vMemAlpha;`,
      );
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = renderOrder;
  mesh.frustumCulled = false;

  return { mesh, geo, mat, entries, uMemState, uniformsRef };
}

function createBalsaWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#E8CCA2';
    ctx.fillRect(0, 0, 256, 128);
    for (let y = 0; y < 128; y += 2) {
      const shade = Math.sin(y * 0.28) * 8 + Math.cos(y * 0.11) * 5;
      const r = Math.min(255, Math.max(0, Math.round(224 + shade)));
      const g = Math.min(255, Math.max(0, Math.round(194 + shade * 0.85)));
      const b = Math.min(255, Math.max(0, Math.round(148 + shade * 0.65)));
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.42)`;
      ctx.fillRect(0, y, 256, 1.4);
    }
    // Fine thread lashing tick marks near stick edges visible in Photo 1
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1;
    for (let x = 10; x < 256; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 4, 128);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createSheerTulleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 64, 64);
    // Subtle translucent organza micro-weave without dulling saturated crimson/ivory colors
    ctx.strokeStyle = 'rgba(248, 244, 238, 0.18)';
    ctx.lineWidth = 1;
    for (let i = -64; i < 128; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 64, 64);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + 64, 0);
      ctx.lineTo(i, 64);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

function createContactShadowTex(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.08,
      size / 2,
      size / 2,
      size * 0.48,
    );
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.22)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.08)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getCameraPose(
  spec: ArchitecturalMaquetaSpec,
  preset: MaquetaCameraPreset,
): { pos: [number, number, number]; target: [number, number, number] } {
  const cy = spec.dimensionsCm.height * 0.5;
  const span = Math.max(
    spec.dimensionsCm.width,
    spec.dimensionsCm.depth,
    spec.dimensionsCm.height,
  );
  const d = span * 2.88;
  switch (preset) {
    case 'zenith':
      return { pos: [0.01, cy + d * 1.15, 0.01], target: [0, cy, 0] };
    case 'isometric':
      return { pos: [d * 0.72, cy + d * 0.54, d * 0.72], target: [0, cy - 1.8, 0] };
    case 'interior':
      return { pos: [d * 0.34, cy + d * 0.16, d * 0.36], target: [0, cy, 0] };
    case '3_4':
    default:
      return { pos: [d * 0.66, cy + d * 0.42, d * 0.76], target: [0, cy - 1.9, 0] };
  }
}

export function MaquetaViewport(props: MaquetaViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const propsRef = useRef(props);
  propsRef.current = props;

  const liveProgressRef = useRef(props.progress);
  const lastReportedRef = useRef(props.progress);
  const requestRenderRef = useRef<() => void>(() => {});
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const userManualCameraRef = useRef(false);
  const camTransitionRef = useRef<{
    active: boolean;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    t: number;
  } | null>(null);

  const needSyncRef = useRef(true);

  useEffect(() => {
    if (Math.abs(props.progress - lastReportedRef.current) > 0.0005) {
      liveProgressRef.current = props.progress;
      lastReportedRef.current = props.progress;
    }
    needSyncRef.current = true;
    requestRenderRef.current();
  }, [
    props.progress,
    props.explodeFactor,
    props.visibleLayers,
    props.xrayOuter,
    props.autoFadeOuter,
    props.guidedCamera,
    props.highlightEstimated,
    props.isPlaying,
    props.manualMode,
    props.spec.id,
  ]);

  useEffect(() => {
    const cam = cameraRef.current;
    if (!cam) return;
    cam.fov = props.fov;
    cam.updateProjectionMatrix();
    requestRenderRef.current();
  }, [props.fov]);

  useEffect(() => {
    const cam = cameraRef.current;
    const ctrls = controlsRef.current;
    if (!cam || !ctrls) return;
    userManualCameraRef.current = false;
    const pose = getCameraPose(propsRef.current.spec, props.cameraPreset);
    camTransitionRef.current = {
      active: true,
      fromPos: cam.position.clone(),
      toPos: new THREE.Vector3(...pose.pos),
      fromTarget: ctrls.target.clone(),
      toTarget: new THREE.Vector3(...pose.target),
      t: 0,
    };
    requestRenderRef.current();
  }, [props.cameraPreset, props.cameraPresetSeq, props.resetCameraSeq]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const qualityProfile = resolveGraphicsProfile(props.qualityPreset ?? 'auto');
    const governor = new FrameTimeGovernor(qualityProfile);

    const width = Math.max(2, container.clientWidth || window.innerWidth);
    const height = Math.max(2, container.clientHeight || window.innerHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: qualityProfile.antialias,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(qualityProfile.pixelRatio);
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = qualityProfile.shadows;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // Shadows only re-bake when scene geometry/progress changes, NEVER on camera orbit
    renderer.shadowMap.autoUpdate = false;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('data-testid', 'maqueta-canvas');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f4f8);
    scene.fog = new THREE.Fog(0xf1f4f8, 95, 240);

    const spec = propsRef.current.spec;
    const initPose = getCameraPose(spec, propsRef.current.cameraPreset);
    const camera = new THREE.PerspectiveCamera(
      propsRef.current.fov,
      width / height,
      0.2,
      400,
    );
    camera.position.set(...initPose.pos);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initPose.target);
    controls.enableDamping = qualityProfile.enableDamping;
    controls.dampingFactor = 0.09;
    controls.enablePan = true;
    controls.minDistance = 8;
    controls.maxDistance = 120;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.update();
    controlsRef.current = controls;

    // 3-point studio lighting calibrated for bright architectural tulle & balsa wood
    scene.add(new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.48));
    const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.5);
    keyLight.position.set(22, 46, 20);
    if (qualityProfile.shadows) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(
        qualityProfile.shadowMapSize,
        qualityProfile.shadowMapSize,
      );
      keyLight.shadow.camera.left = -26;
      keyLight.shadow.camera.right = 26;
      keyLight.shadow.camera.top = 26;
      keyLight.shadow.camera.bottom = -26;
      keyLight.shadow.bias = -0.0006;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe0e7ff, 0.72);
    rimLight.position.set(-24, 18, -24);
    scene.add(rimLight);

    const balsaTex = createBalsaWoodTexture();
    const tulleTex = createSheerTulleTexture();
    const shadowTex = createContactShadowTex();

    // Lightweight Lambert floor receives shadows cleanly at minimal fragment shader cost
    const benchGeo = new THREE.PlaneGeometry(240, 240);
    const benchMat = new THREE.MeshLambertMaterial({
      color: 0xe9edf3,
    });
    const benchMesh = new THREE.Mesh(benchGeo, benchMat);
    benchMesh.rotation.x = -Math.PI / 2;
    benchMesh.position.y = -0.32;
    benchMesh.receiveShadow = qualityProfile.shadows;
    scene.add(benchMesh);

    const grid = new THREE.GridHelper(64, 16, 0xcbd5e1, 0xdde3ec);
    grid.position.y = -0.3;
    scene.add(grid);

    const contactGeo = new THREE.PlaneGeometry(34, 34);
    const contactMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
    const contactShadow = new THREE.Mesh(contactGeo, contactMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = -0.28;
    scene.add(contactShadow);

    const modelGroup = new THREE.Group();
    scene.add(modelGroup);

    const clickableMeshes: THREE.Object3D[] = [];
    const centerVec = new THREE.Vector3(0, spec.dimensionsCm.height * 0.5, 0);
    const upY = new THREE.Vector3(0, 1, 0);

    // 1. Beams batched into 1 InstancedMesh (1 draw call for all 12 balsa beams)
    const beamGeo = new THREE.BoxGeometry(1, 1, 1);
    const beamMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      map: balsaTex,
      transparent: false,
      opacity: 1,
    });
    const beamInstanced = new THREE.InstancedMesh(
      beamGeo,
      beamMat,
      Math.max(1, spec.beams.length),
    );
    beamInstanced.frustumCulled = false;
    beamInstanced.castShadow = qualityProfile.shadows;
    beamInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const beamBaseCol = new THREE.Color(0xffffff);
    const beamActiveCol = new THREE.Color(0xfef08a);
    const beamMetaList: MaquetaSelectedComponent[] = [];
    const beamPrecomputed = spec.beams.map((b, idx) => {
      const from = new THREE.Vector3(...b.from);
      const to = new THREE.Vector3(...b.to);
      const dir = new THREE.Vector3().subVectors(to, from);
      const len = dir.length();
      dir.normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(upY, dir);
      const mid = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
      const radialDir = new THREE.Vector3().subVectors(mid, centerVec).normalize();
      beamInstanced.setColorAt(idx, beamBaseCol);
      beamMetaList.push({
        id: b.id,
        label: b.label,
        category: 'Estructura cúbica',
        material: b.materialName,
        stepIndex: b.stepIndex,
        estimated: false,
      });
      return { from, to, radialDir, quat, len, thickness: b.thicknessCm };
    });
    if (beamInstanced.instanceColor) beamInstanced.instanceColor.needsUpdate = true;
    modelGroup.add(beamInstanced);
    clickableMeshes.push(beamInstanced);

    // 2. Anchor nodes batched into 2 InstancedMeshes
    const sphereGeo = new THREE.SphereGeometry(1, 8, 6);
    const cornerMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: false,
    });
    const collarMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: false,
    });

    const cornerAnchors: Array<{
      specIdx: number;
      basePos: THREE.Vector3;
      radialDir: THREE.Vector3;
      radius: number;
      estimated: boolean;
    }> = [];
    const cornerMetaList: MaquetaSelectedComponent[] = [];

    const collarAnchors: Array<{
      specIdx: number;
      basePos: THREE.Vector3;
      radialDir: THREE.Vector3;
      radius: number;
      estimated: boolean;
    }> = [];
    const collarMetaList: MaquetaSelectedComponent[] = [];

    spec.anchors.forEach((a, specIdx) => {
      const basePos = new THREE.Vector3(...a.position);
      const radialDir = new THREE.Vector3().subVectors(basePos, centerVec).normalize();
      const meta: MaquetaSelectedComponent = {
        id: a.id,
        label: a.label,
        category: a.kind === 'corner_joint' ? 'Unión de esquina' : 'Punto de anclaje',
        material:
          a.kind === 'corner_joint'
            ? 'Adhesivo cianoacrilato / cordel de refuerzo'
            : 'Nudo tensor / anilla de fijación',
        stepIndex: a.stepIndex,
        estimated: Boolean(a.estimated),
      };
      if (a.kind === 'corner_joint') {
        cornerAnchors.push({
          specIdx,
          basePos,
          radialDir,
          radius: a.radiusCm,
          estimated: Boolean(a.estimated),
        });
        cornerMetaList.push(meta);
      } else {
        collarAnchors.push({
          specIdx,
          basePos,
          radialDir,
          radius: a.radiusCm,
          estimated: Boolean(a.estimated),
        });
        collarMetaList.push(meta);
      }
    });

    const cornerInstanced = new THREE.InstancedMesh(
      sphereGeo,
      cornerMat,
      Math.max(1, cornerAnchors.length),
    );
    cornerInstanced.frustumCulled = false;
    const cornerDefaultCol = new THREE.Color(0xe6cfa8);
    for (let i = 0; i < cornerAnchors.length; i++) {
      cornerInstanced.setColorAt(i, cornerDefaultCol);
    }
    if (cornerInstanced.instanceColor) cornerInstanced.instanceColor.needsUpdate = true;
    modelGroup.add(cornerInstanced);
    clickableMeshes.push(cornerInstanced);

    const collarInstanced = new THREE.InstancedMesh(
      sphereGeo,
      collarMat,
      Math.max(1, collarAnchors.length),
    );
    collarInstanced.frustumCulled = false;
    const collarDefaultCol = new THREE.Color(0xe2e8f0);
    const estAnchorCol = new THREE.Color(0x0f766e);
    for (let i = 0; i < collarAnchors.length; i++) {
      collarInstanced.setColorAt(i, collarDefaultCol);
    }
    if (collarInstanced.instanceColor) collarInstanced.instanceColor.needsUpdate = true;
    modelGroup.add(collarInstanced);
    clickableMeshes.push(collarInstanced);

    // 3. Open-ended 5-sided Tension Threads (1 draw call, 60% fewer tris than capped 6-sided cylinders)
    const threadGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
    const threadMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: false,
    });
    const threadInstanced = new THREE.InstancedMesh(
      threadGeo,
      threadMat,
      Math.max(1, spec.threads.length),
    );
    threadInstanced.frustumCulled = false;
    threadInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const threadPrecomputed = spec.threads.map((t) => {
      const from = new THREE.Vector3(...t.from);
      const to = new THREE.Vector3(...t.to);
      const radA = new THREE.Vector3().subVectors(from, centerVec).normalize();
      const radB = new THREE.Vector3().subVectors(to, centerVec).normalize();
      const color = new THREE.Color(t.colorHex);
      return { from, to, radA, radB, color, spec: t };
    });
    for (let i = 0; i < threadPrecomputed.length; i++) {
      threadInstanced.setColorAt(i, threadPrecomputed[i].color);
    }
    if (threadInstanced.instanceColor) threadInstanced.instanceColor.needsUpdate = true;
    modelGroup.add(threadInstanced);

    // 4. Central 12-Spiked Sunburst Oculus Core (1 draw call)
    const oculusGeo = geometryFromPrecomputed(
      getPrecomputedOculusBuffers(spec.id, spec.oculusCore),
    );
    const oculusMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: tulleTex,
      transparent: true,
      opacity: spec.oculusCore.opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const oculusEstMat = new THREE.MeshLambertMaterial({
      color: 0x0f766e,
      map: tulleTex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const oculusMesh = new THREE.Mesh(oculusGeo, oculusMat);
    oculusMesh.renderOrder = 3;
    oculusMesh.userData.maquetaInfo = {
      id: 'oculus-core',
      label: 'Núcleo central de doble óculo',
      category: 'Núcleo suspendido',
      material: 'Malla textil ocre-tostado tensada por 12 cuernos',
      stepIndex: spec.oculusCore.stepIndex,
      estimated: true,
    } satisfies MaquetaSelectedComponent;
    modelGroup.add(oculusMesh);
    clickableMeshes.push(oculusMesh);

    // 5. ALL Star & Perimeter Collar Membranes GPU-batched into just 2 draw calls (Back Layer + Front Layer)!
    const backItems: Array<{ specIdx: number; spec: MaquetaMembraneSpec }> = [];
    const frontItems: Array<{ specIdx: number; spec: MaquetaMembraneSpec }> = [];
    spec.membranes.forEach((mem, specIdx) => {
      if (mem.stepIndex === 4) {
        frontItems.push({ specIdx, spec: mem });
      } else {
        backItems.push({ specIdx, spec: mem });
      }
    });

    const backBatch = createBatchedMembraneLayer(spec.id, backItems, tulleTex, 2);
    const frontBatch = createBatchedMembraneLayer(spec.id, frontItems, tulleTex, 4);
    modelGroup.add(backBatch.mesh);
    modelGroup.add(frontBatch.mesh);
    clickableMeshes.push(backBatch.mesh, frontBatch.mesh);

    const zeroMat4 = new THREE.Matrix4().makeScale(0, 0, 0);
    const tmpA = new THREE.Vector3();
    const tmpB = new THREE.Vector3();
    const tmpMid = new THREE.Vector3();
    const tmpDir = new THREE.Vector3();
    const tmpScale = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tmpMat4 = new THREE.Matrix4();
    const tmpGuidedPos = new THREE.Vector3();
    const tmpGuidedTarget = new THREE.Vector3();
    const estTint = new THREE.Color(0x0f766e);
    const activeThreadCol = new THREE.Color(0x1e40af);
    const dimmedThreadCol = new THREE.Color();

    let prevBeamOpacity = 1;
    let prevAnchorOpacity = 1;
    let prevHighlightEst = false;
    let lastActiveBeamIdx = -2;
    let lastActiveThreadIdx = -2;
    let lastThreadDimmed = false;

    const latestMemProgress = new Float32Array(spec.membranes.length);

    const applyFrame = (progress01: number) => {
      const p = propsRef.current;
      const state = computeMaquetaAnimationState(p.spec, progress01);
      const exp = p.explodeFactor;
      const layers = p.visibleLayers;
      const useAutoFade = p.autoFadeOuter !== false;

      const beamOpacity = p.xrayOuter
        ? 0.34
        : useAutoFade
          ? state.outerFade.beams
          : 1;
      if (Math.abs(beamOpacity - prevBeamOpacity) > 0.015) {
        prevBeamOpacity = beamOpacity;
        const needTrans = beamOpacity < 0.99;
        if (beamMat.transparent !== needTrans) {
          beamMat.transparent = needTrans;
          beamMat.depthWrite = !needTrans;
          beamMat.needsUpdate = true;
        }
        beamMat.opacity = beamOpacity;
      }

      const anchorOpacity = p.xrayOuter
        ? 0.35
        : useAutoFade
          ? state.outerFade.anchors
          : 1;
      if (Math.abs(anchorOpacity - prevAnchorOpacity) > 0.015) {
        prevAnchorOpacity = anchorOpacity;
        const needTrans = anchorOpacity < 0.99;
        if (cornerMat.transparent !== needTrans) {
          cornerMat.transparent = needTrans;
          cornerMat.depthWrite = !needTrans;
          cornerMat.needsUpdate = true;
          collarMat.transparent = needTrans;
          collarMat.depthWrite = !needTrans;
          collarMat.needsUpdate = true;
        }
        cornerMat.opacity = anchorOpacity;
        collarMat.opacity = anchorOpacity;
      }

      // 1. Beams InstancedMesh
      beamInstanced.visible = layers.structure;
      let activeBeamIdx = -1;
      if (layers.structure) {
        for (let idx = 0; idx < beamPrecomputed.length; idx++) {
          const bn = beamPrecomputed[idx];
          const anim = state.beams[idx];
          if (!anim || anim.progress <= 0.005) {
            beamInstanced.setMatrixAt(idx, zeroMat4);
            continue;
          }
          if (anim.isActive) activeBeamIdx = idx;
          const curLen = Math.max(0.05, bn.len * anim.progress);
          tmpMid.lerpVectors(bn.from, bn.to, anim.progress * 0.5);
          if (exp > 1e-4) tmpMid.addScaledVector(bn.radialDir, exp * 4.2);
          tmpScale.set(bn.thickness, curLen, bn.thickness);
          tmpMat4.compose(tmpMid, bn.quat, tmpScale);
          beamInstanced.setMatrixAt(idx, tmpMat4);
        }
        beamInstanced.instanceMatrix.needsUpdate = true;
        if (activeBeamIdx !== lastActiveBeamIdx) {
          lastActiveBeamIdx = activeBeamIdx;
          for (let idx = 0; idx < beamPrecomputed.length; idx++) {
            beamInstanced.setColorAt(
              idx,
              idx === activeBeamIdx ? beamActiveCol : beamBaseCol,
            );
          }
          if (beamInstanced.instanceColor) beamInstanced.instanceColor.needsUpdate = true;
        }
      }

      // 2. Corner & Collar Anchor InstancedMeshes
      cornerInstanced.visible = layers.structure;
      if (layers.structure) {
        for (let i = 0; i < cornerAnchors.length; i++) {
          const ca = cornerAnchors[i];
          const anim = state.anchors[ca.specIdx];
          if (!anim || anim.progress <= 0.01) {
            cornerInstanced.setMatrixAt(i, zeroMat4);
            continue;
          }
          tmpMid.copy(ca.basePos);
          if (exp > 1e-4) tmpMid.addScaledVector(ca.radialDir, exp * 4.2);
          tmpScale.setScalar(ca.radius * anim.progress);
          tmpQuat.identity();
          tmpMat4.compose(tmpMid, tmpQuat, tmpScale);
          cornerInstanced.setMatrixAt(i, tmpMat4);
        }
        cornerInstanced.instanceMatrix.needsUpdate = true;
      }

      const colorChanged = p.highlightEstimated !== prevHighlightEst;
      prevHighlightEst = p.highlightEstimated;

      collarInstanced.visible = layers.anchors;
      if (layers.anchors) {
        for (let i = 0; i < collarAnchors.length; i++) {
          const ca = collarAnchors[i];
          const anim = state.anchors[ca.specIdx];
          if (!anim || anim.progress <= 0.01) {
            collarInstanced.setMatrixAt(i, zeroMat4);
            continue;
          }
          tmpMid.copy(ca.basePos);
          if (exp > 1e-4) tmpMid.addScaledVector(ca.radialDir, exp * 2.6);
          tmpScale.setScalar(ca.radius * anim.progress);
          tmpQuat.identity();
          tmpMat4.compose(tmpMid, tmpQuat, tmpScale);
          collarInstanced.setMatrixAt(i, tmpMat4);
          if (colorChanged) {
            collarInstanced.setColorAt(
              i,
              p.highlightEstimated && ca.estimated ? estAnchorCol : collarDefaultCol,
            );
          }
        }
        collarInstanced.instanceMatrix.needsUpdate = true;
        if (colorChanged && collarInstanced.instanceColor) {
          collarInstanced.instanceColor.needsUpdate = true;
        }
      }

      // 3. Threads InstancedMesh (only upload instanceColor when color state actually changes!)
      threadInstanced.visible = layers.threads;
      if (layers.threads) {
        let activeThreadIdx = -1;
        for (let i = 0; i < threadPrecomputed.length; i++) {
          const tp = threadPrecomputed[i];
          const anim = state.threads[i];
          if (!anim || anim.progress <= 0.01) {
            threadInstanced.setMatrixAt(i, zeroMat4);
            continue;
          }
          if (anim.isActive) activeThreadIdx = i;
          tmpA.copy(tp.from);
          tmpB.copy(tp.to);
          if (exp > 1e-4) {
            tmpA.addScaledVector(tp.radA, exp * 2.1);
            tmpB.addScaledVector(tp.radB, exp * 2.1);
          }
          if (anim.progress < 0.999) {
            tmpB.lerpVectors(tmpA, tmpB, anim.progress);
          }
          tmpDir.subVectors(tmpB, tmpA);
          const segLen = tmpDir.length();
          if (segLen < 0.02) {
            threadInstanced.setMatrixAt(i, zeroMat4);
            continue;
          }
          tmpMid.addVectors(tmpA, tmpB).multiplyScalar(0.5);
          tmpDir.divideScalar(segLen);
          tmpQuat.setFromUnitVectors(upY, tmpDir);
          const rad = anim.isActive ? tp.spec.radiusCm * 1.45 : tp.spec.radiusCm;
          tmpScale.set(rad, segLen, rad);
          tmpMat4.compose(tmpMid, tmpQuat, tmpScale);
          threadInstanced.setMatrixAt(i, tmpMat4);
        }
        threadInstanced.instanceMatrix.needsUpdate = true;

        const isDimmedNow = useAutoFade && state.outerFade.outerThreads < 0.9;
        if (
          colorChanged ||
          activeThreadIdx !== lastActiveThreadIdx ||
          isDimmedNow !== lastThreadDimmed
        ) {
          lastActiveThreadIdx = activeThreadIdx;
          lastThreadDimmed = isDimmedNow;
          for (let i = 0; i < threadPrecomputed.length; i++) {
            const tp = threadPrecomputed[i];
            if (i === activeThreadIdx) {
              threadInstanced.setColorAt(i, activeThreadCol);
            } else if (p.highlightEstimated && tp.spec.estimated) {
              threadInstanced.setColorAt(i, estTint);
            } else if (isDimmedNow && tp.spec.group !== 'core_suspension') {
              dimmedThreadCol.copy(tp.color).lerp(benchMat.color, 0.45);
              threadInstanced.setColorAt(i, dimmedThreadCol);
            } else {
              threadInstanced.setColorAt(i, tp.color);
            }
          }
          if (threadInstanced.instanceColor) {
            threadInstanced.instanceColor.needsUpdate = true;
          }
        }
      }

      // 4. Oculus core
      const showOculus = layers.oculus_core && state.oculusProgress > 0.01;
      oculusMesh.visible = showOculus;
      if (showOculus) {
        const s = 0.08 + 0.92 * state.oculusProgress;
        oculusMesh.position.set(0, centerVec.y * (1 - s), 0);
        oculusMesh.scale.setScalar(s);
        oculusMesh.material = p.highlightEstimated ? oculusEstMat : oculusMat;
        oculusMat.opacity = p.spec.oculusCore.opacity;
      }

      // 5. Batched Back & Front Membrane Layers (2 draw calls total, zero matrix allocations!)
      const xrayFactor = p.xrayOuter ? 0.16 : 1;
      const updateBatch = (batch: BatchedMembraneLayer) => {
        batch.mesh.visible = layers.membranes;
        batch.uniformsRef.uExplode.value = exp;
        batch.uniformsRef.uHighlightEst.value = p.highlightEstimated ? 1 : 0;
        if (!layers.membranes) return;
        for (const entry of batch.entries) {
          const anim = state.membranes[entry.specIdx];
          const prog = anim ? anim.progress : 0;
          latestMemProgress[entry.specIdx] = prog;
          const alpha =
            prog <= 0.01
              ? 0
              : anim.isActive
                ? entry.baseOpacity
                : entry.baseOpacity * xrayFactor;
          batch.uMemState[entry.batchIdx].set(prog, alpha);
        }
      };
      updateBatch(backBatch);
      updateBatch(frontBatch);

      if (qualityProfile.shadows) {
        renderer.shadowMap.needsUpdate = true;
      }

      return state;
    };

    // Raycaster click inspection (supports InstancedMesh + triangle-range lookup on batched membranes!)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);

      for (const hit of hits) {
        if (!hit.object.visible) continue;

        if (hit.object === beamInstanced && hit.instanceId !== undefined) {
          const meta = beamMetaList[hit.instanceId];
          if (meta) {
            propsRef.current.onSelectComponent(meta);
            return;
          }
        }
        if (hit.object === cornerInstanced && hit.instanceId !== undefined) {
          const meta = cornerMetaList[hit.instanceId];
          if (meta) {
            propsRef.current.onSelectComponent(meta);
            return;
          }
        }
        if (hit.object === collarInstanced && hit.instanceId !== undefined) {
          const meta = collarMetaList[hit.instanceId];
          if (meta) {
            propsRef.current.onSelectComponent(meta);
            return;
          }
        }
        if (
          (hit.object === frontBatch.mesh || hit.object === backBatch.mesh) &&
          hit.faceIndex !== undefined
        ) {
          const batch = hit.object === frontBatch.mesh ? frontBatch : backBatch;
          const found = batch.entries.find(
            (ent) =>
              hit.faceIndex! >= ent.triStart &&
              hit.faceIndex! < ent.triEnd &&
              latestMemProgress[ent.specIdx] > 0.01,
          );
          if (found) {
            propsRef.current.onSelectComponent(found.meta);
            return;
          }
          continue;
        }
        if (hit.object.userData.maquetaInfo) {
          propsRef.current.onSelectComponent(
            hit.object.userData.maquetaInfo as MaquetaSelectedComponent,
          );
          return;
        }
      }
      propsRef.current.onSelectComponent(null);
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let rafId = 0;
    let fenceTimerId = 0;
    let needsRender = true;
    let renderBusy = false;
    let renderDirty = false;
    let isUpdatingControls = false;
    let lastTs = performance.now();
    let lastTickEmit = 0;
    let disposed = false;

    const perfWindow = window as unknown as {
      __LESSCAD_PERF__?: Record<string, unknown>;
    };
    const updatePerfMetrics = (frameMs: number) => {
      const nextDpr = governor.recordFrame(frameMs);
      if (nextDpr !== null) {
        renderer.setPixelRatio(nextDpr);
      }
      perfWindow.__LESSCAD_PERF__ = {
        ...(perfWindow.__LESSCAD_PERF__ ?? {}),
        maquetas: {
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          frameMs: Number(frameMs.toFixed(2)),
          estFps: frameMs > 0 ? Math.min(120, Math.round(1000 / frameMs)) : 60,
          pixelRatio: governor.getDpr(),
          gpuClass: qualityProfile.gpuClass,
        },
      };
    };

    const scheduleAfterDraw = (cb: () => void) => {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            fenceTimerId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            fenceTimerId = window.setTimeout(cb, 32);
          }
        };
        fenceTimerId = window.setTimeout(poll, 5);
      } else {
        fenceTimerId = window.setTimeout(cb, 32);
      }
    };

    const requestRender = () => {
      needsRender = true;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      if (!rafId) rafId = requestAnimationFrame(loop);
    };
    requestRenderRef.current = requestRender;

    const onControlsStart = () => {
      camTransitionRef.current = null;
      if (!userManualCameraRef.current) {
        userManualCameraRef.current = true;
        propsRef.current.onUserCameraControl?.(true);
      }
    };
    const onControlsChange = () => {
      if (isUpdatingControls) return;
      requestRender();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(2, entry.contentRect.width);
        const h = Math.max(2, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    const applyGuidedCamera = (
      dt: number,
      state: ReturnType<typeof computeMaquetaAnimationState>,
    ) => {
      const p = propsRef.current;
      if (
        !p.isPlaying ||
        p.guidedCamera === false ||
        userManualCameraRef.current ||
        camTransitionRef.current?.active
      ) {
        return false;
      }

      const span = Math.max(
        p.spec.dimensionsCm.width,
        p.spec.dimensionsCm.depth,
        p.spec.dimensionsCm.height,
      );
      const dist = span * (state.activeStepIndex === 2 || state.activeStepIndex === 3 ? 2.15 : 2.5);
      const focus = state.activeFocus;
      if (focus) {
        tmpGuidedTarget.set(
          focus[0] * 0.35,
          centerVec.y * 0.65 + focus[1] * 0.35 - 0.6,
          focus[2] * 0.35,
        );
      } else {
        tmpGuidedTarget.set(0, centerVec.y - 1.0, 0);
      }

      const angleBase =
        focus && (Math.abs(focus[0]) > 0.5 || Math.abs(focus[2]) > 0.5)
          ? Math.atan2(focus[0], focus[2])
          : 0.68 + liveProgressRef.current * 1.4;
      const elev =
        state.activeStepIndex === 0 ? 0.42 : state.activeStepIndex === 2 ? 0.32 : 0.46;
      tmpGuidedPos.set(
        Math.sin(angleBase) * dist * Math.cos(elev),
        centerVec.y + Math.sin(elev) * dist,
        Math.cos(angleBase) * dist * Math.cos(elev),
      );

      const lambda = 2.6;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, tmpGuidedPos.x, lambda, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, tmpGuidedPos.y, lambda, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, tmpGuidedPos.z, lambda, dt);
      controls.target.x = THREE.MathUtils.damp(controls.target.x, tmpGuidedTarget.x, lambda, dt);
      controls.target.y = THREE.MathUtils.damp(controls.target.y, tmpGuidedTarget.y, lambda, dt);
      controls.target.z = THREE.MathUtils.damp(controls.target.z, tmpGuidedTarget.z, lambda, dt);
      return true;
    };

    const loop = (now: number) => {
      rafId = 0;
      if (disposed) return;
      renderBusy = true;
      renderDirty = false;
      const frameStart = performance.now();
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const p = propsRef.current;
      let keepLooping = false;

      if (camTransitionRef.current?.active) {
        const tr = camTransitionRef.current;
        tr.t = Math.min(1, tr.t + dt * 3.2);
        const ease = tr.t * tr.t * (3 - 2 * tr.t);
        camera.position.lerpVectors(tr.fromPos, tr.toPos, ease);
        controls.target.lerpVectors(tr.fromTarget, tr.toTarget, ease);
        if (tr.t >= 1) tr.active = false;
        else keepLooping = true;
        needsRender = true;
      }

      if (p.isPlaying) {
        const prevU = liveProgressRef.current;
        const nextP = Math.min(
          1,
          prevU + (dt * p.playbackSpeed) / Math.max(8, p.spec.totalDurationSec),
        );

        if (p.manualMode) {
          const crossed = findCrossedMaquetaStepEnd(p.spec, prevU, nextP);
          if (crossed) {
            liveProgressRef.current = crossed.endU;
            lastReportedRef.current = crossed.endU;
            needSyncRef.current = true;
            p.onProgressTick(crossed.endU);
            p.onManualStepComplete?.(crossed.stepIndex, crossed.endU);
          } else {
            liveProgressRef.current = nextP;
            needSyncRef.current = true;
            if (now - lastTickEmit > 120 || nextP >= 1) {
              lastTickEmit = now;
              lastReportedRef.current = nextP;
              p.onProgressTick(nextP);
            }
            if (nextP >= 1) {
              p.onPlaybackComplete();
            } else {
              keepLooping = true;
            }
          }
        } else {
          liveProgressRef.current = nextP;
          needSyncRef.current = true;
          if (now - lastTickEmit > 120 || nextP >= 1) {
            lastTickEmit = now;
            lastReportedRef.current = nextP;
            p.onProgressTick(nextP);
          }
          if (nextP >= 1) {
            p.onPlaybackComplete();
          } else {
            keepLooping = true;
          }
        }
        needsRender = true;
      }

      if (needSyncRef.current) {
        needSyncRef.current = false;
        const curState = applyFrame(liveProgressRef.current);
        applyGuidedCamera(dt, curState);
        needsRender = true;
      }

      isUpdatingControls = true;
      const movedByDamping = controls.update();
      isUpdatingControls = false;
      if (movedByDamping && controls.enableDamping) {
        keepLooping = true;
        needsRender = true;
      }

      if (needsRender) {
        needsRender = false;
        renderer.render(scene, camera);
        updatePerfMetrics(performance.now() - frameStart);
      }

      const finish = () => {
        renderBusy = false;
        if (disposed) return;
        if (keepLooping || renderDirty) {
          renderDirty = false;
          if (!rafId) rafId = requestAnimationFrame(loop);
        }
      };

      if (qualityProfile.isSoftwareGl) {
        scheduleAfterDraw(finish);
      } else {
        finish();
      }
    };

    applyFrame(liveProgressRef.current);
    if (!qualityProfile.isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    renderer.render(scene, camera);
    updatePerfMetrics(16.6);

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (fenceTimerId) window.clearTimeout(fenceTimerId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      beamGeo.dispose();
      beamMat.dispose();
      beamInstanced.dispose();
      sphereGeo.dispose();
      cornerMat.dispose();
      collarMat.dispose();
      cornerInstanced.dispose();
      collarInstanced.dispose();
      threadGeo.dispose();
      threadMat.dispose();
      threadInstanced.dispose();
      oculusGeo.dispose();
      oculusMat.dispose();
      oculusEstMat.dispose();
      backBatch.geo.dispose();
      backBatch.mat.dispose();
      frontBatch.geo.dispose();
      frontBatch.mat.dispose();
      benchGeo.dispose();
      benchMat.dispose();
      contactGeo.dispose();
      contactMat.dispose();
      balsaTex.dispose();
      tulleTex.dispose();
      shadowTex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [props.spec, props.qualityPreset]);

  return (
    <div ref={mountRef} className="relative h-full w-full select-none">
      {contextLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#F1F4F8]/95 p-6 text-center">
          <p className="max-w-sm rounded-2xl border border-slate-200 bg-white p-4 text-sm font-medium text-slate-700 shadow-sm">
            El contexto WebGL de la maqueta está restaurándose…
          </p>
        </div>
      )}
    </div>
  );
}
