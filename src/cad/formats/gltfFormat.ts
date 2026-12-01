import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { uid } from '../geometry2d';
import type { CadDocument, CadImportResult, CadLayer, CadSolid3D } from '../types';

function extractMeshesFromObject3D(
  root: THREE.Object3D,
  layerId: string,
  fallbackName: string,
): CadSolid3D[] {
  const solids: CadSolid3D[] = [];
  root.updateMatrixWorld(true);

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    const geo = obj.geometry.clone();
    geo.applyMatrix4(obj.matrixWorld);
    const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
    nonIndexed.computeVertexNormals();

    const posAttr = nonIndexed.getAttribute('position');
    const normAttr = nonIndexed.getAttribute('normal');
    if (!posAttr) return;

    const positions = Array.from(posAttr.array as Float32Array);
    const normals = normAttr
      ? Array.from(normAttr.array as Float32Array)
      : new Array(positions.length).fill(0);

    let hexColor = '#475569';
    if (obj.material && !Array.isArray(obj.material) && 'color' in obj.material) {
      const col = (obj.material as THREE.MeshStandardMaterial).color;
      if (col) hexColor = `#${col.getHexString()}`;
    }

    solids.push({
      id: uid('mesh3d'),
      name: obj.name || `${fallbackName} #${solids.length + 1}`,
      kind: 'imported',
      layerId,
      color: hexColor,
      opacity: 1,
      metalness: 0.2,
      roughness: 0.55,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      mesh: { positions, normals },
    });

    nonIndexed.dispose();
    geo.dispose();
  });

  return solids;
}

export async function importGltfOrGlbBytes(
  bytes: Uint8Array,
  fileName: string,
): Promise<CadImportResult> {
  const loader = new GLTFLoader();
  const layer: CadLayer = {
    id: 'layer-gltf',
    name: 'GLTF / GLB',
    color: '#1E40AF',
    visible: true,
    locked: false,
    lineWidth: 1.5,
  };
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const gltf = await loader.parseAsync(copy.buffer, '');
  const solids3d = extractMeshesFromObject3D(gltf.scene, layer.id, fileName);
  return {
    formatId: fileName.toLowerCase().endsWith('.glb') ? 'glb' : 'gltf',
    fileName,
    entities2d: [],
    solids3d,
    layers: [layer],
    summary: `Importado ${fileName}: ${solids3d.length} mallas 3D extraídas.`,
    warnings: solids3d.length === 0 ? ['La escena GLTF/GLB no contenía geometrías de malla.'] : [],
    metadata: { Formato: 'glTF 2.0', Mallas: solids3d.length },
  };
}

export async function importFbxBytes(
  bytes: Uint8Array,
  fileName: string,
): Promise<CadImportResult> {
  const loader = new FBXLoader();
  const layer: CadLayer = {
    id: 'layer-fbx',
    name: 'FBX Importado',
    color: '#0F766E',
    visible: true,
    locked: false,
    lineWidth: 1.5,
  };
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const group = loader.parse(copy.buffer, '');
  const solids3d = extractMeshesFromObject3D(group, layer.id, fileName);
  return {
    formatId: 'fbx',
    fileName,
    entities2d: [],
    solids3d,
    layers: [layer],
    summary: `Importado FBX: ${solids3d.length} objetos 3D.`,
    warnings: solids3d.length === 0 ? ['No se encontraron mallas dentro del archivo FBX.'] : [],
    metadata: { Formato: 'Autodesk FBX', Mallas: solids3d.length },
  };
}

export async function exportDocumentToGlbOrGltf(
  doc: CadDocument,
  binary: boolean,
): Promise<Uint8Array | string> {
  const group = new THREE.Group();
  group.name = doc.name;
  for (const solid of doc.solids3d) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(solid.mesh.positions, 3),
    );
    geo.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(solid.mesh.normals, 3),
    );
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(solid.color),
      metalness: solid.metalness,
      roughness: solid.roughness,
      transparent: solid.opacity < 0.99,
      opacity: solid.opacity,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = solid.name;
    mesh.position.set(solid.position.x, solid.position.y, solid.position.z);
    mesh.rotation.set(solid.rotation.x, solid.rotation.y, solid.rotation.z);
    mesh.scale.set(solid.scale.x, solid.scale.y, solid.scale.z);
    group.add(mesh);
  }

  const exporter = new GLTFExporter();
  const res = await exporter.parseAsync(group, { binary });
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      else o.material.dispose();
    }
  });

  if (res instanceof ArrayBuffer) {
    return new Uint8Array(res);
  }
  return JSON.stringify(res, null, 2);
}
