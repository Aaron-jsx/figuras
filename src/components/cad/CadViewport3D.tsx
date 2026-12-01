import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { entityToSegments } from '../../cad/geometry2d';
import type {
  CadDocument,
  CadSubObjectMode,
  CadTriangleMeshData,
  Vec3Obj,
} from '../../cad/types';
import {
  FrameTimeGovernor,
  type GraphicsQualityPreset,
  resolveGraphicsProfile,
} from '../../scene/graphicsProfile';

export interface SubObjectSelection {
  solidId: string;
  mode: CadSubObjectMode;
  anchorPoints: Vec3Obj[];
  summary: string;
}

export type CadGizmoMode = 'none' | 'translate' | 'rotate' | 'scale';
export type CadViewCubePreset =
  | 'iso'
  | 'top'
  | 'front'
  | 'right'
  | 'back'
  | 'left'
  | 'bottom';

export interface CadViewport3DProps {
  doc: CadDocument;
  selectedSolidIds: string[];
  gizmoMode: CadGizmoMode;
  qualityPreset?: GraphicsQualityPreset;
  fitSeq: number;
  onSelectSolidIds: (ids: string[]) => void;
  onSelectSubObject: (sub: SubObjectSelection | null) => void;
  onTransformSolid?: (
    solidId: string,
    position: Vec3Obj,
    rotation: Vec3Obj,
    scale: Vec3Obj,
  ) => void;
}

interface CachedSolidNode {
  meshDataRef: CadTriangleMeshData;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  geo: THREE.BufferGeometry;
  edgesGeo: THREE.EdgesGeometry;
  edgeMat: THREE.LineBasicMaterial;
  edgeLines: THREE.LineSegments;
}

const VIEW_ORIENTATIONS: Record<
  CadViewCubePreset,
  { dir: [number, number, number]; label: string }
> = {
  iso: { dir: [110, 88, 118], label: 'Isométrica' },
  top: { dir: [0, 175, 0.5], label: 'Superior' },
  bottom: { dir: [0, -175, 0.5], label: 'Inferior' },
  front: { dir: [0, 14, 175], label: 'Frontal' },
  back: { dir: [0, 14, -175], label: 'Posterior' },
  right: { dir: [175, 14, 0], label: 'Derecha' },
  left: { dir: [-175, 14, 0], label: 'Izquierda' },
};

export function CadViewport3D({
  doc,
  selectedSolidIds,
  gizmoMode,
  qualityPreset = 'auto',
  fitSeq,
  onSelectSolidIds,
  onSelectSubObject,
  onTransformSolid,
}: CadViewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const propsRef = useRef({
    doc,
    selectedSolidIds,
    gizmoMode,
    qualityPreset,
    onSelectSolidIds,
    onSelectSubObject,
    onTransformSolid,
  });
  propsRef.current = {
    doc,
    selectedSolidIds,
    gizmoMode,
    qualityPreset,
    onSelectSolidIds,
    onSelectSubObject,
    onTransformSolid,
  };

  const syncSceneRef = useRef<() => void>(() => {});
  const applyCamRef = useRef<() => void>(() => {});
  const setViewPresetRef = useRef<(preset: CadViewCubePreset) => void>(() => {});
  const applyQualityRef = useRef<() => void>(() => {});

  useEffect(() => {
    syncSceneRef.current();
  }, [doc, selectedSolidIds, gizmoMode]);

  useEffect(() => {
    applyCamRef.current();
  }, [doc.projection, fitSeq]);

  useEffect(() => {
    applyQualityRef.current();
  }, [qualityPreset]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initialProfile = resolveGraphicsProfile(propsRef.current.qualityPreset);
    const governor = new FrameTimeGovernor(initialProfile);
    let activeProfile = initialProfile;

    const width = Math.max(2, container.clientWidth || 800);
    const height = Math.max(2, container.clientHeight || 600);

    const renderer = new THREE.WebGLRenderer({
      antialias: initialProfile.antialias,
      powerPreference: 'default',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.localClippingEnabled = true;
    renderer.setPixelRatio(initialProfile.pixelRatio);
    renderer.setSize(width, height, false);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('data-testid', 'cad-viewport-3d');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f4f8);

    let envRenderTarget: THREE.WebGLRenderTarget | null = null;
    const ensurePmrem = (enable: boolean) => {
      if (enable && !envRenderTarget) {
        try {
          const pmrem = new THREE.PMREMGenerator(renderer);
          const env = new RoomEnvironment();
          envRenderTarget = pmrem.fromScene(env, 0.04);
          scene.environment = envRenderTarget.texture;
          env.dispose();
          pmrem.dispose();
        } catch {
          // Safe fallback
        }
      } else if (!enable && envRenderTarget) {
        scene.environment = null;
        envRenderTarget.dispose();
        envRenderTarget = null;
      }
    };
    ensurePmrem(initialProfile.enablePmrem);

    const perspCam = new THREE.PerspectiveCamera(40, width / height, 0.2, 2000);
    perspCam.position.set(110, 88, 120);

    const frustumHalf = 90;
    const aspect = width / height;
    const orthoCam = new THREE.OrthographicCamera(
      -frustumHalf * aspect,
      frustumHalf * aspect,
      frustumHalf,
      -frustumHalf,
      -1000,
      2000,
    );
    orthoCam.position.set(120, 120, 120);

    let activeCamera: THREE.Camera = perspCam;
    let controls = new OrbitControls(activeCamera, renderer.domElement);
    controls.enableDamping = activeProfile.enableDamping;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 10, 0);
    controls.update();

    let transformControls = new TransformControls(activeCamera, renderer.domElement);
    let gizmoDragging = false;
    scene.add(transformControls.getHelper());

    scene.add(new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.32));
    const key = new THREE.DirectionalLight(0xfffbeb, 1.45);
    key.position.set(80, 140, 90);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdbeafe, 0.78);
    fill.position.set(-90, 60, -80);
    scene.add(fill);

    const grid = new THREE.GridHelper(320, 32, 0x94a3b8, 0xdbe3ee);
    scene.add(grid);

    const axes = new THREE.AxesHelper(35);
    axes.position.set(0, 0.05, 0);
    scene.add(axes);

    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 20);
    const sectionHelper = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshBasicMaterial({
        color: 0x0f766e,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    sectionHelper.visible = false;
    scene.add(sectionHelper);

    const contentGroup = new THREE.Group();
    scene.add(contentGroup);
    const plan2dGroup = new THREE.Group();
    scene.add(plan2dGroup);

    // Incremental GPU cache so selection & XYZ edits perform ZERO geometry rebuilds
    const solidCache = new Map<string, CachedSolidNode>();
    let cachedEntitiesRef: unknown = null;
    let cachedLayersVisibilityKey = '';
    let planGeo: THREE.BufferGeometry | null = null;
    let planMat: THREE.LineBasicMaterial | null = null;
    let planLines: THREE.LineSegments | null = null;
    let clickableMeshes: THREE.Mesh[] = [];
    let geometryRebuildCount = 0;

    // Smooth camera preset transition state
    let camAnimGoalPos: THREE.Vector3 | null = null;
    let camAnimGoalTarget: THREE.Vector3 | null = null;

    let rafId = 0;
    let needsDampingFrame = false;
    let lastFrameTimestamp = performance.now();

    const requestRender = () => {
      if (!rafId) rafId = requestAnimationFrame(renderFrame);
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      const tStart = performance.now();

      // Smooth ViewCube camera animation
      if (camAnimGoalPos && camAnimGoalTarget) {
        activeCamera.position.lerp(camAnimGoalPos, 0.22);
        controls.target.lerp(camAnimGoalTarget, 0.22);
        if (
          activeCamera.position.distanceTo(camAnimGoalPos) < 0.25 &&
          controls.target.distanceTo(camAnimGoalTarget) < 0.15
        ) {
          activeCamera.position.copy(camAnimGoalPos);
          controls.target.copy(camAnimGoalTarget);
          camAnimGoalPos = null;
          camAnimGoalTarget = null;
        } else {
          needsDampingFrame = true;
        }
        controls.update();
      } else if (controls.enableDamping && needsDampingFrame) {
        needsDampingFrame = controls.update();
      }

      renderer.render(scene, activeCamera);

      const frameMs = performance.now() - tStart;
      const nextDpr = governor.recordFrame(frameMs);
      if (nextDpr !== null && !activeProfile.isSoftwareGl) {
        renderer.setPixelRatio(nextDpr);
      }

      const dt = Math.max(1, now - lastFrameTimestamp);
      lastFrameTimestamp = now;

      const perfRoot = ((window as unknown as { __LESSCAD_PERF__?: Record<string, unknown> })
        .__LESSCAD_PERF__ ??= {});
      perfRoot.cad3d = {
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        rebuildCount: geometryRebuildCount,
        cachedSolids: solidCache.size,
        frameMs: Number(frameMs.toFixed(2)),
        estFps: Math.min(120, Math.round(1000 / dt)),
        dpr: renderer.getPixelRatio(),
        gpuClass: activeProfile.gpuClass,
      };

      if (needsDampingFrame || camAnimGoalPos) {
        requestRender();
      }
    };

    const bindOrbitControls = () => {
      controls.addEventListener('change', () => {
        if (controls.enableDamping) needsDampingFrame = true;
        requestRender();
      });
      controls.addEventListener('start', () => {
        camAnimGoalPos = null;
        camAnimGoalTarget = null;
      });
    };

    const bindTransformControls = () => {
      transformControls.addEventListener('change', requestRender);
      transformControls.addEventListener('dragging-changed', (event) => {
        const isDragging = Boolean(event.value);
        gizmoDragging = isDragging;
        controls.enabled = !isDragging;
        if (!isDragging) {
          const obj = transformControls.object as THREE.Mesh | undefined;
          const sid = obj?.userData?.solidId as string | undefined;
          if (sid && obj && propsRef.current.onTransformSolid) {
            propsRef.current.onTransformSolid(
              sid,
              {
                x: Number(obj.position.x.toFixed(2)),
                y: Number(obj.position.y.toFixed(2)),
                z: Number(obj.position.z.toFixed(2)),
              },
              {
                x: Number(obj.rotation.x.toFixed(3)),
                y: Number(obj.rotation.y.toFixed(3)),
                z: Number(obj.rotation.z.toFixed(3)),
              },
              {
                x: Number(obj.scale.x.toFixed(3)),
                y: Number(obj.scale.y.toFixed(3)),
                z: Number(obj.scale.z.toFixed(3)),
              },
            );
          }
        }
        requestRender();
      });
    };

    bindOrbitControls();
    bindTransformControls();

    applyQualityRef.current = () => {
      activeProfile = resolveGraphicsProfile(propsRef.current.qualityPreset);
      ensurePmrem(activeProfile.enablePmrem);
      renderer.setPixelRatio(activeProfile.pixelRatio);
      controls.enableDamping = activeProfile.enableDamping;
      requestRender();
    };

    setViewPresetRef.current = (preset: CadViewCubePreset) => {
      const target = new THREE.Vector3(0, 10, 0);
      if (solidCache.size > 0) {
        const box = new THREE.Box3();
        for (const node of solidCache.values()) {
          if (node.mesh.visible) box.expandByObject(node.mesh);
        }
        if (!box.isEmpty()) {
          box.getCenter(target);
        }
      }
      const [dx, dy, dz] = VIEW_ORIENTATIONS[preset].dir;
      camAnimGoalTarget = target;
      camAnimGoalPos = target.clone().add(new THREE.Vector3(dx, dy, dz));
      requestRender();
    };

    const applyProjection = () => {
      const p = propsRef.current.doc;
      const w = Math.max(2, container.clientWidth);
      const h = Math.max(2, container.clientHeight);
      const asp = w / h;
      const oldTarget = controls.target.clone();
      const attachedObj = transformControls.object;
      controls.dispose();
      scene.remove(transformControls.getHelper());
      transformControls.getHelper().dispose();
      transformControls.dispose();

      if (p.projection === 'perspective') {
        perspCam.aspect = asp;
        perspCam.updateProjectionMatrix();
        activeCamera = perspCam;
        controls = new OrbitControls(perspCam, renderer.domElement);
      } else {
        const fh = 88;
        orthoCam.left = -fh * asp;
        orthoCam.right = fh * asp;
        orthoCam.top = fh;
        orthoCam.bottom = -fh;
        if (p.projection === 'isometric') {
          orthoCam.position.set(140, 114, 140);
        } else {
          orthoCam.position.set(0, 220, 0.01);
        }
        orthoCam.updateProjectionMatrix();
        activeCamera = orthoCam;
        controls = new OrbitControls(orthoCam, renderer.domElement);
      }
      controls.enableDamping = activeProfile.enableDamping;
      controls.dampingFactor = 0.08;
      controls.target.copy(oldTarget);
      controls.update();
      bindOrbitControls();

      transformControls = new TransformControls(activeCamera, renderer.domElement);
      scene.add(transformControls.getHelper());
      bindTransformControls();
      if (attachedObj && propsRef.current.gizmoMode !== 'none') {
        transformControls.setMode(propsRef.current.gizmoMode);
        transformControls.attach(attachedObj);
      }
      requestRender();
    };
    applyCamRef.current = applyProjection;

    const syncScene = () => {
      const { doc: d, selectedSolidIds: selIds, gizmoMode: gMode } = propsRef.current;

      // Update section plane
      if (d.sectionPlane.enabled) {
        const sign = d.sectionPlane.invert ? 1 : -1;
        if (d.sectionPlane.axis === 'x') {
          clipPlane.set(new THREE.Vector3(sign, 0, 0), -sign * d.sectionPlane.offset);
          sectionHelper.rotation.set(0, Math.PI / 2, 0);
          sectionHelper.position.set(d.sectionPlane.offset, 10, 0);
        } else if (d.sectionPlane.axis === 'z') {
          clipPlane.set(new THREE.Vector3(0, 0, sign), -sign * d.sectionPlane.offset);
          sectionHelper.rotation.set(0, 0, 0);
          sectionHelper.position.set(0, 10, d.sectionPlane.offset);
        } else {
          clipPlane.set(new THREE.Vector3(0, sign, 0), -sign * d.sectionPlane.offset);
          sectionHelper.rotation.set(Math.PI / 2, 0, 0);
          sectionHelper.position.set(0, d.sectionPlane.offset, 0);
        }
        sectionHelper.visible = true;
      } else {
        sectionHelper.visible = false;
      }

      const layerMap = new Map(d.layers.map((l) => [l.id, l]));
      const visKey = d.layers.map((l) => `${l.id}:${l.visible ? 1 : 0}`).join('|');

      // Incremental 2D plan lines cache
      if (cachedEntitiesRef !== d.entities2d || cachedLayersVisibilityKey !== visKey) {
        cachedEntitiesRef = d.entities2d;
        cachedLayersVisibilityKey = visKey;

        if (planLines) {
          plan2dGroup.remove(planLines);
          planLines = null;
        }
        planGeo?.dispose();
        planGeo = null;
        planMat?.dispose();
        planMat = null;

        const linePts: number[] = [];
        for (const ent of d.entities2d) {
          const layer = layerMap.get(ent.layerId);
          if (layer && !layer.visible) continue;
          for (const [a, b] of entityToSegments(ent)) {
            linePts.push(a.x, 0.08, -a.y, b.x, 0.08, -b.y);
          }
        }
        if (linePts.length > 0) {
          planGeo = new THREE.BufferGeometry();
          planGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
          planMat = new THREE.LineBasicMaterial({
            color: 0x64748b,
            transparent: true,
            opacity: 0.48,
          });
          planLines = new THREE.LineSegments(planGeo, planMat);
          plan2dGroup.add(planLines);
        }
      }

      // Incremental 3D solids cache
      const currentIds = new Set(d.solids3d.map((s) => s.id));
      for (const [id, cached] of solidCache.entries()) {
        if (!currentIds.has(id)) {
          if (transformControls.object === cached.mesh) {
            transformControls.detach();
          }
          contentGroup.remove(cached.mesh);
          cached.geo.dispose();
          cached.edgesGeo.dispose();
          cached.mat.dispose();
          cached.edgeMat.dispose();
          solidCache.delete(id);
        }
      }

      const selSet = new Set(selIds);
      const activePlanes = d.sectionPlane.enabled ? [clipPlane] : [];
      const isWire = d.shading === 'wireframe';
      const isXray = d.shading === 'xray';
      clickableMeshes = [];

      for (const solid of d.solids3d) {
        const layer = layerMap.get(solid.layerId);
        const visible = !layer || layer.visible;
        const isSel = selSet.has(solid.id);

        let cached = solidCache.get(solid.id);
        if (!cached || cached.meshDataRef !== solid.mesh) {
          if (cached) {
            if (transformControls.object === cached.mesh) transformControls.detach();
            contentGroup.remove(cached.mesh);
            cached.geo.dispose();
            cached.edgesGeo.dispose();
            cached.mat.dispose();
            cached.edgeMat.dispose();
          }
          geometryRebuildCount++;

          const geo = new THREE.BufferGeometry();
          geo.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(solid.mesh.positions, 3),
          );
          if (solid.mesh.normals.length === solid.mesh.positions.length) {
            geo.setAttribute(
              'normal',
              new THREE.Float32BufferAttribute(solid.mesh.normals, 3),
            );
          } else {
            geo.computeVertexNormals();
          }

          const mat = new THREE.MeshStandardMaterial({
            color: isSel ? '#2563EB' : solid.color,
            roughness: d.shading === 'solid' ? 0.85 : solid.roughness,
            metalness: d.shading === 'solid' ? 0.05 : solid.metalness,
            transparent: isXray || solid.opacity < 0.99,
            opacity: isXray ? 0.32 : solid.opacity,
            wireframe: isWire,
            side: THREE.DoubleSide,
            clippingPlanes: activePlanes,
            clipShadows: true,
          });

          const mesh = new THREE.Mesh(geo, mat);
          mesh.userData.solidId = solid.id;

          const edgesGeo = new THREE.EdgesGeometry(geo, 22);
          const edgeMat = new THREE.LineBasicMaterial({
            color: isSel ? 0x1e40af : 0x0f172a,
            transparent: true,
            opacity: isSel ? 0.92 : 0.25,
            clippingPlanes: activePlanes,
          });
          const edgeLines = new THREE.LineSegments(edgesGeo, edgeMat);
          mesh.add(edgeLines);
          contentGroup.add(mesh);

          cached = {
            meshDataRef: solid.mesh,
            mesh,
            mat,
            geo,
            edgesGeo,
            edgeMat,
            edgeLines,
          };
          solidCache.set(solid.id, cached);
        } else {
          // O(1) in-place update without touching GPU geometry buffers
          cached.mat.color.set(isSel ? '#2563EB' : solid.color);
          cached.mat.roughness = d.shading === 'solid' ? 0.85 : solid.roughness;
          cached.mat.metalness = d.shading === 'solid' ? 0.05 : solid.metalness;
          const nextTransparent = isXray || solid.opacity < 0.99;
          if (cached.mat.transparent !== nextTransparent) {
            cached.mat.transparent = nextTransparent;
            cached.mat.needsUpdate = true;
          }
          cached.mat.opacity = isXray ? 0.32 : solid.opacity;
          cached.mat.wireframe = isWire;
          cached.mat.clippingPlanes = activePlanes;

          cached.edgeMat.color.setHex(isSel ? 0x1e40af : 0x0f172a);
          cached.edgeMat.opacity = isSel ? 0.92 : 0.25;
          cached.edgeMat.clippingPlanes = activePlanes;
        }

        cached.mesh.visible = visible;
        if (!gizmoDragging || transformControls.object !== cached.mesh) {
          cached.mesh.position.set(solid.position.x, solid.position.y, solid.position.z);
          cached.mesh.rotation.set(solid.rotation.x, solid.rotation.y, solid.rotation.z);
          cached.mesh.scale.set(solid.scale.x, solid.scale.y, solid.scale.z);
        }
        if (visible) {
          clickableMeshes.push(cached.mesh);
        }
      }

      // Attach TransformControls gizmo cleanly when 1 solid is selected in object mode
      if (
        gMode !== 'none' &&
        d.subObjectMode === 'object' &&
        selIds.length === 1
      ) {
        const target = solidCache.get(selIds[0]);
        if (target && target.mesh.visible) {
          transformControls.setMode(gMode);
          if (transformControls.object !== target.mesh) {
            transformControls.attach(target.mesh);
          }
        } else {
          transformControls.detach();
        }
      } else {
        transformControls.detach();
      }

      requestRender();
    };

    syncSceneRef.current = syncScene;
    syncScene();

    // Raycasting for object & sub-object selection
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    const onDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      if (gizmoDragging) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      // Ignore clicks directly over transform gizmo handles
      if (transformControls.axis) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, activeCamera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      const hit = hits[0];
      if (!hit) {
        propsRef.current.onSelectSolidIds([]);
        propsRef.current.onSelectSubObject(null);
        return;
      }
      const solidId = hit.object.userData.solidId as string;
      const curSel = propsRef.current.selectedSolidIds;
      if (e.shiftKey) {
        propsRef.current.onSelectSolidIds(
          curSel.includes(solidId)
            ? curSel.filter((id) => id !== solidId)
            : [...curSel, solidId],
        );
      } else {
        propsRef.current.onSelectSolidIds([solidId]);
      }

      const mode = propsRef.current.doc.subObjectMode;
      const solid = propsRef.current.doc.solids3d.find((s) => s.id === solidId);
      if (mode !== 'object' && solid && hit.face) {
        const posAttr = (hit.object as THREE.Mesh).geometry.getAttribute('position');
        const va = new THREE.Vector3().fromBufferAttribute(posAttr, hit.face.a);
        const vb = new THREE.Vector3().fromBufferAttribute(posAttr, hit.face.b);
        const vc = new THREE.Vector3().fromBufferAttribute(posAttr, hit.face.c);
        const localHit = hit.object.worldToLocal(hit.point.clone());
        if (mode === 'vertex') {
          const verts = [va, vb, vc].sort(
            (p1, p2) => p1.distanceTo(localHit) - p2.distanceTo(localHit),
          );
          const v = verts[0];
          propsRef.current.onSelectSubObject({
            solidId,
            mode: 'vertex',
            anchorPoints: [{ x: v.x, y: v.y, z: v.z }],
            summary: `Vértice (${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)})`,
          });
        } else if (mode === 'edge') {
          const pairs: Array<[THREE.Vector3, THREE.Vector3]> = [
            [va, vb],
            [vb, vc],
            [vc, va],
          ];
          pairs.sort((e1, e2) => {
            const m1 = new THREE.Vector3().addVectors(e1[0], e1[1]).multiplyScalar(0.5);
            const m2 = new THREE.Vector3().addVectors(e2[0], e2[1]).multiplyScalar(0.5);
            return m1.distanceTo(localHit) - m2.distanceTo(localHit);
          });
          propsRef.current.onSelectSubObject({
            solidId,
            mode: 'edge',
            anchorPoints: [
              { x: pairs[0][0].x, y: pairs[0][0].y, z: pairs[0][0].z },
              { x: pairs[0][1].x, y: pairs[0][1].y, z: pairs[0][1].z },
            ],
            summary: `Arista (${pairs[0][0].distanceTo(pairs[0][1]).toFixed(1)} ${propsRef.current.doc.units})`,
          });
        } else {
          propsRef.current.onSelectSubObject({
            solidId,
            mode: 'face',
            anchorPoints: [
              { x: va.x, y: va.y, z: va.z },
              { x: vb.x, y: vb.y, z: vb.z },
              { x: vc.x, y: vc.y, z: vc.z },
            ],
            summary: `Cara triangular #${hit.faceIndex ?? 0}`,
          });
        }
      } else {
        propsRef.current.onSelectSubObject(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onLost);
    renderer.domElement.addEventListener('webglcontextrestored', onRestored);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(2, entry.contentRect.width);
        const h = Math.max(2, entry.contentRect.height);
        const asp = w / h;
        perspCam.aspect = asp;
        perspCam.updateProjectionMatrix();
        const fh = 88;
        orthoCam.left = -fh * asp;
        orthoCam.right = fh * asp;
        orthoCam.top = fh;
        orthoCam.bottom = -fh;
        orthoCam.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        requestRender();
      }
    });
    ro.observe(container);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      transformControls.detach();
      transformControls.getHelper().dispose();
      transformControls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
      for (const cached of solidCache.values()) {
        cached.geo.dispose();
        cached.edgesGeo.dispose();
        cached.mat.dispose();
        cached.edgeMat.dispose();
      }
      solidCache.clear();
      planGeo?.dispose();
      planMat?.dispose();
      envRenderTarget?.dispose();
      sectionHelper.geometry.dispose();
      (sectionHelper.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  const handleSelectView = useCallback((preset: CadViewCubePreset) => {
    setViewPresetRef.current(preset);
  }, []);

  return (
    <div ref={mountRef} className="relative h-full w-full select-none">
      {/* Interactive 3D Orientation ViewCube Widget */}
      <div
        data-testid="cad-viewcube"
        aria-label="Cubo de orientación 3D"
        className="pointer-events-auto absolute top-2.5 right-2.5 z-10 flex flex-col items-end gap-1"
      >
        <div className="rounded-xl border border-slate-900/12 bg-white/95 p-1.5 shadow-[0_8px_22px_rgba(15,23,42,0.10)]">
          <div className="grid grid-cols-3 gap-0.5 font-mono-tabular text-[10px] font-bold">
            <span />
            <button
              type="button"
              onClick={() => handleSelectView('top')}
              title="Vista Superior (Planta)"
              className="grid h-7 w-9 place-items-center rounded-md bg-slate-100 text-slate-700 hover:bg-[#1E40AF] hover:text-white"
            >
              SUP
            </button>
            <button
              type="button"
              onClick={() => handleSelectView('iso')}
              title="Vista Isométrica"
              className="grid h-7 w-9 place-items-center rounded-md bg-[#0B0F19] text-white hover:bg-[#1E40AF]"
            >
              ISO
            </button>
            <button
              type="button"
              onClick={() => handleSelectView('left')}
              title="Vista Izquierda"
              className="grid h-7 w-9 place-items-center rounded-md bg-slate-100 text-slate-700 hover:bg-[#1E40AF] hover:text-white"
            >
              IZQ
            </button>
            <button
              type="button"
              onClick={() => handleSelectView('front')}
              title="Vista Frontal"
              className="grid h-7 w-9 place-items-center rounded-md bg-slate-200/80 text-[#0B0F19] hover:bg-[#1E40AF] hover:text-white"
            >
              FRT
            </button>
            <button
              type="button"
              onClick={() => handleSelectView('right')}
              title="Vista Derecha"
              className="grid h-7 w-9 place-items-center rounded-md bg-slate-100 text-slate-700 hover:bg-[#1E40AF] hover:text-white"
            >
              DER
            </button>
            <span />
            <button
              type="button"
              onClick={() => handleSelectView('back')}
              title="Vista Posterior"
              className="grid h-7 w-9 place-items-center rounded-md bg-slate-100 text-slate-700 hover:bg-[#1E40AF] hover:text-white"
            >
              POS
            </button>
            <button
              type="button"
              onClick={() => handleSelectView('bottom')}
              title="Vista Inferior"
              className="grid h-7 w-9 place-items-center rounded-md bg-slate-100 text-slate-700 hover:bg-[#1E40AF] hover:text-white"
            >
              INF
            </button>
          </div>
        </div>
      </div>

      {contextLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#F1F4F8]/95 p-6 text-center">
          <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm font-medium text-slate-700">
            Restaurando visor 3D CAD…
          </p>
        </div>
      )}
    </div>
  );
}
