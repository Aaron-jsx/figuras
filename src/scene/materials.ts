import * as THREE from 'three';

export interface WorkshopMaterialSet {
  woodDowelMaterial: THREE.MeshStandardMaterial;
  woodDowelActiveMaterial: THREE.MeshStandardMaterial;
  dowelTipMaterial: THREE.MeshStandardMaterial;
  jointRestMaterial: THREE.MeshStandardMaterial;
  jointActiveMaterial: THREE.MeshStandardMaterial;
  jointCollarMaterial: THREE.MeshStandardMaterial;
  guideFaceMaterial: THREE.MeshStandardMaterial;
  dualFaceMaterial: THREE.MeshStandardMaterial;
  threadInstancedMaterial: THREE.MeshStandardMaterial;
  dualFaceThreadMaterial: THREE.MeshStandardMaterial;
  dualThreadMaterial: THREE.MeshStandardMaterial;
  dualXrayMaterial: THREE.MeshBasicMaterial;
  infiniteThreadMaterial: THREE.MeshStandardMaterial;
  infiniteXrayMaterial: THREE.MeshBasicMaterial;
  activeThreadMaterial: THREE.MeshStandardMaterial;
  activeGuideLineMaterial: THREE.LineBasicMaterial;
  midKnotRestMaterial: THREE.MeshStandardMaterial;
  midKnotActiveMaterial: THREE.MeshStandardMaterial;
  faceKnotRestMaterial: THREE.MeshStandardMaterial;
  faceKnotActiveMaterial: THREE.MeshStandardMaterial;
  infiniteKnotRestMaterial: THREE.MeshStandardMaterial;
  infiniteKnotActiveMaterial: THREE.MeshStandardMaterial;
  activeBeaconMaterial: THREE.MeshBasicMaterial;
  ghostLineMaterial: THREE.LineBasicMaterial;
  contactShadowTexture: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Enables a real per-instance opacity channel on an InstancedMesh material.
 *
 * The GPU receives one `instanceOpacity` float per instance, so every single
 * thread can fade independently: the one being laid down stays at 1.0 while the
 * previously placed ones ease down gradually. No sudden global dips.
 */
export function enablePerInstanceOpacity<T extends THREE.Material>(mat: T): T {
  mat.transparent = true;
  mat.depthWrite = false;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float instanceOpacity;
varying float vInstanceOpacity;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vInstanceOpacity = instanceOpacity;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vInstanceOpacity;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
gl_FragColor.a *= vInstanceOpacity;`,
      );
  };
  mat.needsUpdate = true;
  return mat;
}

function createWoodGrainTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich dark espresso-walnut dowel finish so outer frame frames the luminous threads inside
    ctx.fillStyle = '#4A3B32';
    ctx.fillRect(0, 0, 256, 128);
    for (let y = 0; y < 128; y += 2) {
      const tone = 56 + Math.sin(y * 0.35) * 10 + Math.cos(y * 0.14) * 6;
      ctx.fillStyle = `rgba(${Math.round(tone * 1.1)}, ${Math.round(tone * 0.85)}, ${Math.round(tone * 0.7)}, 0.34)`;
      ctx.fillRect(0, y, 256, 1.2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.06,
      size / 2,
      size / 2,
      size * 0.48,
    );
    grad.addColorStop(0, 'rgba(24, 24, 27, 0.22)');
    grad.addColorStop(0.55, 'rgba(24, 24, 27, 0.08)');
    grad.addColorStop(1, 'rgba(24, 24, 27, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWorkshopMaterialSet(
  maxAnisotropy: number,
): WorkshopMaterialSet {
  const woodTex = createWoodGrainTexture();
  woodTex.anisotropy = maxAnisotropy;

  const contactShadowTexture = createContactShadowTexture();

  const woodDowelMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: woodTex,
    roughness: 0.56,
    metalness: 0.08,
  });

  const woodDowelActiveMaterial = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: new THREE.Color(0x991b1b),
    emissiveIntensity: 0.22,
    roughness: 0.4,
    metalness: 0.08,
  });

  const dowelTipMaterial = new THREE.MeshStandardMaterial({
    color: 0x6b4c35,
    roughness: 0.65,
    metalness: 0.12,
  });

  const jointRestMaterial = new THREE.MeshStandardMaterial({
    color: 0xb45309,
    roughness: 0.32,
    metalness: 0.72,
  });

  const jointActiveMaterial = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    emissive: new THREE.Color(0xd97706),
    emissiveIntensity: 0.35,
    roughness: 0.28,
    metalness: 0.65,
  });

  const jointCollarMaterial = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.28,
    metalness: 0.85,
  });

  const guideFaceMaterial = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: new THREE.Color(0xe2e8f0),
    emissiveIntensity: 0.08,
    roughness: 0.35,
    metalness: 0.04,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Softened opacity so toggling Dual Faces never obscures inner threads
  const dualFaceMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.3,
    metalness: 0.06,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // White base color so per-instance colors on InstancedMesh multiply cleanly without env washout
  const threadInstancedMaterial = enablePerInstanceOpacity(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.18,
    }),
  );

  const dualFaceThreadMaterial = enablePerInstanceOpacity(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.74,
      metalness: 0.0,
      envMapIntensity: 0.18,
    }),
  );

  const dualThreadMaterial = enablePerInstanceOpacity(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.0,
      envMapIntensity: 0.15,
    }),
  );

  const dualXrayMaterial = enablePerInstanceOpacity(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.26,
      depthTest: false,
      depthWrite: false,
    }),
  );

  const infiniteThreadMaterial = enablePerInstanceOpacity(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.58,
      metalness: 0.0,
      envMapIntensity: 0.15,
    }),
  );

  const infiniteXrayMaterial = enablePerInstanceOpacity(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.32,
      depthTest: false,
      depthWrite: false,
    }),
  );

  // Dedicated 100%-opaque material for the single thread currently being placed
  const activeThreadMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 0.28,
    roughness: 0.42,
    metalness: 0.0,
    envMapIntensity: 0.15,
    transparent: false,
    depthWrite: true,
  });

  const activeGuideLineMaterial = new THREE.LineBasicMaterial({
    color: 0x0f766e,
    transparent: true,
    opacity: 0.55,
    depthTest: false,
    depthWrite: false,
  });

  const midKnotRestMaterial = new THREE.MeshStandardMaterial({
    color: 0x78716c,
    roughness: 0.45,
    metalness: 0.35,
  });

  const midKnotActiveMaterial = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.4,
  });

  const faceKnotRestMaterial = new THREE.MeshStandardMaterial({
    color: 0xbe123c,
    emissive: new THREE.Color(0x881337),
    emissiveIntensity: 0.25,
    roughness: 0.32,
    metalness: 0.35,
  });

  const faceKnotActiveMaterial = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: new THREE.Color(0xf43f5e),
    emissiveIntensity: 0.5,
    roughness: 0.25,
    metalness: 0.4,
  });

  const infiniteKnotRestMaterial = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    emissive: new THREE.Color(0x0369a1),
    emissiveIntensity: 0.3,
    roughness: 0.3,
    metalness: 0.4,
  });

  const infiniteKnotActiveMaterial = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x38bdf8),
    emissiveIntensity: 0.55,
    roughness: 0.22,
    metalness: 0.45,
  });

  const activeBeaconMaterial = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });

  const ghostLineMaterial = new THREE.LineBasicMaterial({
    color: 0x52525b,
    transparent: true,
    opacity: 0.18,
  });

  const allMats: THREE.Material[] = [
    woodDowelMaterial,
    woodDowelActiveMaterial,
    dowelTipMaterial,
    jointRestMaterial,
    jointActiveMaterial,
    jointCollarMaterial,
    guideFaceMaterial,
    dualFaceMaterial,
    threadInstancedMaterial,
    dualFaceThreadMaterial,
    dualThreadMaterial,
    dualXrayMaterial,
    infiniteThreadMaterial,
    infiniteXrayMaterial,
    activeThreadMaterial,
    activeGuideLineMaterial,
    midKnotRestMaterial,
    midKnotActiveMaterial,
    faceKnotRestMaterial,
    faceKnotActiveMaterial,
    infiniteKnotRestMaterial,
    infiniteKnotActiveMaterial,
    activeBeaconMaterial,
    ghostLineMaterial,
  ];

  return {
    woodDowelMaterial,
    woodDowelActiveMaterial,
    dowelTipMaterial,
    jointRestMaterial,
    jointActiveMaterial,
    jointCollarMaterial,
    guideFaceMaterial,
    dualFaceMaterial,
    threadInstancedMaterial,
    dualFaceThreadMaterial,
    dualThreadMaterial,
    dualXrayMaterial,
    infiniteThreadMaterial,
    infiniteXrayMaterial,
    activeThreadMaterial,
    activeGuideLineMaterial,
    midKnotRestMaterial,
    midKnotActiveMaterial,
    faceKnotRestMaterial,
    faceKnotActiveMaterial,
    infiniteKnotRestMaterial,
    infiniteKnotActiveMaterial,
    activeBeaconMaterial,
    ghostLineMaterial,
    contactShadowTexture,
    dispose: () => {
      woodTex.dispose();
      contactShadowTexture.dispose();
      for (const m of allMats) m.dispose();
    },
  };
}
