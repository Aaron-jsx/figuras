import { Vec3, add3, dist3, norm3, scale3, sub3 } from '../geometry/tetraMath';
import type {
  ArchitecturalMaquetaSpec,
  MaquetaAnchorSpec,
  MaquetaAnimationState,
  MaquetaBeamSpec,
  MaquetaMembraneSpec,
  MaquetaOculusCoreSpec,
  MaquetaStepSpec,
  MaquetaThreadSpec,
} from './maquetaTypes';

const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * Cubo Tensado · Membranas Anticlásticas y Óculo Central
 *
 * Reconstrucción geométrica y estructural basada en las 2 fotografías de referencia:
 * - Estructura cúbica exterior de listones de madera balsa (20 x 20 x 20 cm)
 * - 6 caras con retícula 2x2 de membranas estrelladas anticlásticas de 4 puntas
 *   (24 paneles en total: carmesí, coral, ocre dorado y marfil translúcido)
 * - Faldones perimetrales de remate en esquinas/aristas
 * - Núcleo central suspendido con doble óculo abierto (malla ocre-tostado)
 *   mantenido en equilibrio tensional (ΣF = 0) por ~64 hilos tensores blancos.
 */
const CUBE_SIZE = 20;
const HALF = CUBE_SIZE / 2; // 10 cm, cube sits from y=0..20 centered on x=0, z=0

const CUBE_VERTS: Vec3[] = [
  [-HALF, 0, HALF], // 0: front-left-bottom
  [HALF, 0, HALF], // 1: front-right-bottom
  [HALF, 0, -HALF], // 2: back-right-bottom
  [-HALF, 0, -HALF], // 3: back-left-bottom
  [-HALF, CUBE_SIZE, HALF], // 4: front-left-top
  [HALF, CUBE_SIZE, HALF], // 5: front-right-top
  [HALF, CUBE_SIZE, -HALF], // 6: back-right-top
  [-HALF, CUBE_SIZE, -HALF], // 7: back-left-top
];

const CUBE_CENTER: Vec3 = [0, HALF, 0];

const CUBE_EDGE_DEFS: Array<{ from: number; to: number; step: number; label: string }> = [
  // Step 0: Base square
  { from: 0, to: 1, step: 0, label: 'Base frontal' },
  { from: 1, to: 2, step: 0, label: 'Base derecha' },
  { from: 2, to: 3, step: 0, label: 'Base posterior' },
  { from: 3, to: 0, step: 0, label: 'Base izquierda' },
  // Step 0 (continued): 4 vertical pillars + top frame
  { from: 0, to: 4, step: 0, label: 'Pilar frontal izq.' },
  { from: 1, to: 5, step: 0, label: 'Pilar frontal der.' },
  { from: 2, to: 6, step: 0, label: 'Pilar posterior der.' },
  { from: 3, to: 7, step: 0, label: 'Pilar posterior izq.' },
  { from: 4, to: 5, step: 0, label: 'Viga superior frontal' },
  { from: 5, to: 6, step: 0, label: 'Viga superior derecha' },
  { from: 6, to: 7, step: 0, label: 'Viga superior posterior' },
  { from: 7, to: 4, step: 0, label: 'Viga superior izquierda' },
];

interface FaceFrameDef {
  id: string;
  name: string;
  /** Center of face in world cm */
  center: Vec3;
  /** Outward unit normal */
  normal: Vec3;
  /** Local tangent U (right on face) */
  uAxis: Vec3;
  /** Local tangent V (up on face) */
  vAxis: Vec3;
  /** Palette of the 4 quadrant star panels: [(-u,+v), (+u,+v), (-u,-v), (+u,-v)] */
  quadrantColors: [number, number, number, number];
  estimated?: boolean;
}

const FACE_DEFS: FaceFrameDef[] = [
  {
    id: 'top',
    name: 'Cara superior (cenital)',
    center: [0, CUBE_SIZE, 0],
    normal: [0, 1, 0],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, -1],
    // Photo 1 & 2: rich crimson/burgundy & warm coral stars on top face
    quadrantColors: [0xa11c27, 0xb82730, 0xc93a32, 0x971923],
  },
  {
    id: 'front',
    name: 'Cara frontal izquierda',
    center: [0, HALF, HALF],
    normal: [0, 0, 1],
    uAxis: [1, 0, 0],
    vAxis: [0, 1, 0],
    // Photo 2 left-front face: deep crimson red panels
    quadrantColors: [0xa41d26, 0xba282d, 0x941921, 0xbf2d30],
  },
  {
    id: 'right',
    name: 'Cara frontal derecha',
    center: [HALF, HALF, 0],
    normal: [1, 0, 0],
    uAxis: [0, 0, -1],
    vAxis: [0, 1, 0],
    // Photo 2 right-front face: luminous cream/ivory & warm golden-ochre star
    quadrantColors: [0xf0e4cf, 0xf3ead8, 0xe8d9bf, 0xdfaa34],
  },
  {
    id: 'left',
    name: 'Cara lateral izquierda',
    center: [-HALF, HALF, 0],
    normal: [-1, 0, 0],
    uAxis: [0, 0, 1],
    vAxis: [0, 1, 0],
    // Photo 1 left edge: coral-terracotta & cream transitions
    quadrantColors: [0xc94635, 0xe05d3d, 0xeadcc6, 0xde8e37],
    estimated: true,
  },
  {
    id: 'back',
    name: 'Cara posterior',
    center: [0, HALF, -HALF],
    normal: [0, 0, -1],
    uAxis: [-1, 0, 0],
    vAxis: [0, 1, 0],
    // Photo 1 upper/inner glow: coral-amber & ochre gradient
    quadrantColors: [0xdd603c, 0xe47e42, 0xe7c160, 0xf0e4cf],
    estimated: true,
  },
  {
    id: 'bottom',
    name: 'Cara inferior (base)',
    center: [0, 0, 0],
    normal: [0, -1, 0],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    // Photo 1 lower edge: light cream & pale ochre opening for shadow projection
    quadrantColors: [0xefe3ce, 0xe5bb55, 0xf2e7d4, 0xe4d2b8],
    estimated: true,
  },
];

function buildCuboTensadoModel(): ArchitecturalMaquetaSpec {
  const beams: MaquetaBeamSpec[] = CUBE_EDGE_DEFS.map((edge, idx) => ({
    id: `beam-${idx}`,
    label: edge.label,
    from: CUBE_VERTS[edge.from],
    to: CUBE_VERTS[edge.to],
    // Tactile ~8mm balsa sticks on 20 cm cube matching Photo 2 proportions
    thicknessCm: 0.82,
    profile: 'square',
    stepIndex: 0,
    orderInStep: idx,
    materialName: 'Listón de madera balsa 8×8 mm',
  }));

  const anchors: MaquetaAnchorSpec[] = [];
  // 8 corner joints
  CUBE_VERTS.forEach((pos, idx) => {
    anchors.push({
      id: `corner-${idx}`,
      label: `Nudo vértice V${idx + 1}`,
      position: pos,
      kind: 'corner_joint',
      radiusCm: 0.56,
      stepIndex: 0,
    });
  });

  // Edge midpoint & quarter-point collar rings along the 12 cube edges (thread lashing wraps)
  CUBE_EDGE_DEFS.forEach((edge, eIdx) => {
    const a = CUBE_VERTS[edge.from];
    const b = CUBE_VERTS[edge.to];
    for (const t of [0.25, 0.5, 0.75]) {
      anchors.push({
        id: `collar-${eIdx}-${t}`,
        label: `Anclaje arista ${eIdx + 1} (${Math.round(t * 100)}%)`,
        position: lerp3(a, b, t),
        kind: 'edge_collar',
        radiusCm: 0.22,
        stepIndex: 1,
      });
    }
  });

  // Central suspended Oculus Core (Step 2)
  // Prominent 12-spike toasted-ochre sunburst funnel matching Photo 1 center (~52% cube span)
  const oculusOuterR = 5.25;
  const oculusInnerR = 1.25;
  const oculusHorns: Vec3[] = [];
  for (let i = 0; i < 12; i++) {
    const az = (i * Math.PI * 2) / 12;
    const elevLayer = i % 2 === 0 ? 0.42 : -0.42;
    const rHoriz = oculusOuterR * (i % 2 === 0 ? 1.0 : 0.9);
    const pt: Vec3 = [
      CUBE_CENTER[0] + Math.cos(az) * rHoriz,
      CUBE_CENTER[1] + elevLayer * oculusOuterR * 0.65,
      CUBE_CENTER[2] + Math.sin(az) * rHoriz,
    ];
    oculusHorns.push(pt);
    anchors.push({
      id: `oculus-horn-${i}`,
      label: `Cuerno de anclaje núcleo N${i + 1}`,
      position: pt,
      kind: 'oculus_horn',
      radiusCm: 0.16,
      stepIndex: 2,
      estimated: true,
    });
  }

  const oculusCore: MaquetaOculusCoreSpec = {
    center: CUBE_CENTER,
    outerRadiusCm: oculusOuterR,
    innerOculusRadiusCm: oculusInnerR,
    funnelDepthCm: 3.35,
    horns: oculusHorns,
    colorHex: 0xb67e45,
    secondaryColorHex: 0x8f592b,
    opacity: 0.88,
    stepIndex: 2,
    estimatedNote:
      'La geometría interna profunda del túnel de doble óculo (caras ocultas y anillos internos posteriores) se reconstruye en equilibrio tensional simétrico ΣF = 0 a partir de la vista cenital.',
  };

  // Build threads (Step 1: perimeter & face cross-guides; Step 3: core suspension guy-wires)
  const threads: MaquetaThreadSpec[] = [];
  let threadSeq = 0;

  // Step 1: Face structural tension grid threads (crossing diagonals & midlines)
  for (const face of FACE_DEFS) {
    const pC = face.center;
    const u = face.uAxis;
    const v = face.vAxis;
    const cTL = add3(pC, add3(scale3(u, -HALF), scale3(v, HALF)));
    const cTR = add3(pC, add3(scale3(u, HALF), scale3(v, HALF)));
    const cBL = add3(pC, add3(scale3(u, -HALF), scale3(v, -HALF)));
    const cBR = add3(pC, add3(scale3(u, HALF), scale3(v, -HALF)));
    const mT = add3(pC, scale3(v, HALF));
    const mB = add3(pC, scale3(v, -HALF));
    const mL = add3(pC, scale3(u, -HALF));
    const mR = add3(pC, scale3(u, HALF));

    // Face nexus pulled inward (~1.25 cm) under tension from internal guy-wires
    const faceNexus = sub3(pC, scale3(face.normal, 1.25));
    anchors.push({
      id: `nexus-${face.id}`,
      label: `Nudo central de cara (${face.name})`,
      position: faceNexus,
      kind: 'face_nexus',
      radiusCm: 0.16,
      stepIndex: 1,
      estimated: face.estimated,
    });

    const midPairs: Array<[Vec3, Vec3, string]> = [
      [mL, faceNexus, `Tensor axial izq. ${face.id}`],
      [mR, faceNexus, `Tensor axial der. ${face.id}`],
      [mT, faceNexus, `Tensor axial sup. ${face.id}`],
      [mB, faceNexus, `Tensor axial inf. ${face.id}`],
      [cTL, faceNexus, `Diagonal V-NO ${face.id}`],
      [cTR, faceNexus, `Diagonal V-NE ${face.id}`],
      [cBL, faceNexus, `Diagonal V-SO ${face.id}`],
      [cBR, faceNexus, `Diagonal V-SE ${face.id}`],
    ];
    for (const [a, b, label] of midPairs) {
      threads.push({
        id: `thread-${threadSeq}`,
        label,
        from: a,
        to: b,
        group: 'face_cross',
        colorHex: 0xffffff,
        radiusCm: 0.036,
        stepIndex: 1,
        orderInStep: threadSeq,
        estimated: face.estimated,
      });
      threadSeq++;
    }
  }

  // Step 3: Internal core suspension threads connecting oculus horns to cube anchors & face nexuses
  let coreThreadOrder = 0;
  for (let i = 0; i < oculusHorns.length; i++) {
    const horn = oculusHorns[i];
    const sortedTargets = [...CUBE_VERTS]
      .map((v, idx) => ({ v, idx, d: dist3(horn, v) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 2);

    for (const tgt of sortedTargets) {
      threads.push({
        id: `core-thread-${i}-${tgt.idx}`,
        label: `Tirante de suspensión núcleo N${i + 1} → V${tgt.idx + 1}`,
        from: horn,
        to: tgt.v,
        group: 'core_suspension',
        colorHex: 0xffffff,
        radiusCm: 0.04,
        stepIndex: 3,
        orderInStep: coreThreadOrder++,
        estimated: true,
      });
    }
  }

  // Link each face nexus straight inward to the nearest oculus horn
  for (const face of FACE_DEFS) {
    const faceNexus = sub3(face.center, scale3(face.normal, 1.25));
    let nearest = oculusHorns[0];
    let bestD = Infinity;
    for (const horn of oculusHorns) {
      const d = dist3(faceNexus, horn);
      if (d < bestD) {
        bestD = d;
        nearest = horn;
      }
    }
    threads.push({
      id: `nexus-core-${face.id}`,
      label: `Tensor de profundidad ${face.name} → Óculo`,
      from: faceNexus,
      to: nearest,
      group: 'core_suspension',
      colorHex: 0xffffff,
      radiusCm: 0.042,
      stepIndex: 3,
      orderInStep: coreThreadOrder++,
      estimated: face.estimated,
    });
  }

  // Step 4 & Step 5: 24 Deeply Scalloped 4-Pointed Anticlastic Star Membranes (4 quadrants x 6 faces)
  // + 8 Perimeter Arched Collar Membranes framing the outer cube edges (Photo 1)
  const membranes: MaquetaMembraneSpec[] = [];
  let memSeq = 0;

  const quadrantOffsets: Array<[number, number, string]> = [
    [-1, 1, 'NO'],
    [1, 1, 'NE'],
    [-1, -1, 'SO'],
    [1, -1, 'SE'],
  ];

  for (let fIdx = 0; fIdx < FACE_DEFS.length; fIdx++) {
    const face = FACE_DEFS[fIdx];
    const isPrimaryVisible = fIdx < 3; // top, front, right visible directly in photo 2
    const stepForFace = isPrimaryVisible ? 4 : 5;

    for (let q = 0; q < 4; q++) {
      const [su, sv, qLabel] = quadrantOffsets[q];
      // Slight pinwheel offset seen in Photo 1 (breaks rigid grid into dynamic diamond stars)
      const twistSign = (q === 0 || q === 3) ? 1 : -1;
      const qCenter2D = add3(
        face.center,
        add3(
          scale3(face.uAxis, su * HALF * 0.54),
          scale3(face.vAxis, sv * HALF * 0.54),
        ),
      );
      // Pull star dish center inward by 1.65 cm for strong 3D anticlastic dish
      const starCenter = sub3(qCenter2D, scale3(face.normal, 1.65));

      // Tip 0: Outer cube corner anchor (0.91*HALF, pulled slightly inward along corner diagonal)
      const tipCorner = sub3(
        add3(
          face.center,
          add3(
            scale3(face.uAxis, su * (HALF - 0.85)),
            scale3(face.vAxis, sv * (HALF - 0.85)),
          ),
        ),
        scale3(face.normal, 0.35),
      );
      // Tip 1: U-edge beam anchor (~15% offset from midline for sleek diamond proportion)
      const tipEdgeU = sub3(
        add3(
          face.center,
          add3(
            scale3(face.uAxis, su * (HALF - 0.45)),
            scale3(face.vAxis, sv * (1.45 + 0.35 * twistSign)),
          ),
        ),
        scale3(face.normal, 0.48),
      );
      // Tip 2: Deep inner tip pulled toward the central oculus horns while leaving center hole unobstructed
      const tipInner = sub3(
        add3(
          face.center,
          add3(scale3(face.uAxis, su * 2.15), scale3(face.vAxis, sv * 2.15)),
        ),
        scale3(face.normal, 3.05),
      );
      // Tip 3: V-edge beam anchor (~15% offset from midline)
      const tipEdgeV = sub3(
        add3(
          face.center,
          add3(
            scale3(face.uAxis, su * (1.45 - 0.35 * twistSign)),
            scale3(face.vAxis, sv * (HALF - 0.45)),
          ),
        ),
        scale3(face.normal, 0.48),
      );

      membranes.push({
        id: `star-${face.id}-${q}`,
        label: `Membrana estrellada ${face.id.toUpperCase()}-${qLabel}`,
        faceName: face.name,
        tips: [tipCorner, tipEdgeU, tipInner, tipEdgeV],
        center: starCenter,
        outwardNormal: face.normal,
        // Concavity (0.60) balances sleek 4-pointed catenary stars with faithful diamond silhouette
        concavity: 0.6,
        colorHex: face.quadrantColors[q],
        opacity: 0.82,
        stepIndex: stepForFace,
        orderInStep: memSeq++,
        kind: 'star_panel',
        materialName: 'Tul / organza tensada translúcida',
        estimated: face.estimated,
      });

      // Tension tie threads anchoring all 4 star tips directly onto structural frame / oculus / nexus
      const outerFrameCorner = add3(
        face.center,
        add3(scale3(face.uAxis, su * HALF), scale3(face.vAxis, sv * HALF)),
      );
      const edgeMidU = add3(face.center, scale3(face.uAxis, su * HALF));
      const edgeMidV = add3(face.center, scale3(face.vAxis, sv * HALF));
      const faceNexus = sub3(face.center, scale3(face.normal, 1.25));

      const tipTies: Array<[Vec3, Vec3, string]> = [
        [tipCorner, outerFrameCorner, `Tirante esquina ${face.id.toUpperCase()}-${qLabel}`],
        [tipEdgeU, edgeMidU, `Tirante arista U ${face.id.toUpperCase()}-${qLabel}`],
        [tipEdgeV, edgeMidV, `Tirante arista V ${face.id.toUpperCase()}-${qLabel}`],
        [tipInner, faceNexus, `Tirante núcleo cara ${face.id.toUpperCase()}-${qLabel}`],
      ];
      for (const [a, b, tieLabel] of tipTies) {
        threads.push({
          id: `star-tie-${face.id}-${q}-${memSeq}-${threads.length}`,
          label: tieLabel,
          from: a,
          to: b,
          group: 'perimeter_guy',
          colorHex: 0xffffff,
          radiusCm: 0.034,
          stepIndex: stepForFace,
          orderInStep: memSeq,
          estimated: face.estimated,
        });
      }
    }
  }

  // Perimeter beige/ivory & golden-ochre arched border collars wrapping outer top corners & edges (Photo 1)
  const topFace = FACE_DEFS[0];
  for (let q = 0; q < 4; q++) {
    const [su, sv, qLabel] = quadrantOffsets[q];
    const cornerPos = add3(
      topFace.center,
      add3(scale3(topFace.uAxis, su * (HALF - 0.12)), scale3(topFace.vAxis, sv * (HALF - 0.12))),
    );
    const collarCenter = add3(
      topFace.center,
      add3(scale3(topFace.uAxis, su * (HALF - 1.65)), scale3(topFace.vAxis, sv * (HALF - 1.65))),
    );
    const tipA = add3(
      topFace.center,
      add3(scale3(topFace.uAxis, su * (HALF - 4.8)), scale3(topFace.vAxis, sv * (HALF - 0.18))),
    );
    const tipB = add3(
      topFace.center,
      add3(scale3(topFace.uAxis, su * (HALF - 0.18)), scale3(topFace.vAxis, sv * (HALF - 4.8))),
    );
    const tipIn = sub3(
      add3(topFace.center, add3(scale3(topFace.uAxis, su * (HALF - 2.65)), scale3(topFace.vAxis, sv * (HALF - 2.65)))),
      scale3(topFace.normal, 0.72),
    );
    membranes.push({
      id: `collar-mem-${q}`,
      label: `Faldón perimetral esquina ${qLabel}`,
      faceName: 'Perímetro superior',
      tips: [cornerPos, tipA, tipIn, tipB],
      center: sub3(collarCenter, [0, 0.28, 0]),
      outwardNormal: topFace.normal,
      concavity: 0.48,
      colorHex: q % 2 === 0 ? 0xe5d4bb : 0xe5ba52,
      opacity: 0.74,
      stepIndex: 5,
      orderInStep: memSeq++,
      kind: 'corner_collar',
      materialName: 'Malla elástica marfil / ocre',
    });
  }

  // 4 Edge-midpoint arched perimeter collars along top beams (creates oval edge cutouts seen in Photo 1)
  const edgeBridgeDirs: Array<[number, number, string]> = [
    [0, 1, 'Norte'],
    [1, 0, 'Este'],
    [0, -1, 'Sur'],
    [-1, 0, 'Oeste'],
  ];
  for (let e = 0; e < 4; e++) {
    const [du, dv, eLabel] = edgeBridgeDirs[e];
    const perpU = -dv;
    const perpV = du;
    const edgeMid = add3(
      topFace.center,
      add3(scale3(topFace.uAxis, du * (HALF - 0.14)), scale3(topFace.vAxis, dv * (HALF - 0.14))),
    );
    const tipLeft = add3(
      edgeMid,
      add3(scale3(topFace.uAxis, perpU * 4.4), scale3(topFace.vAxis, perpV * 4.4)),
    );
    const tipRight = add3(
      edgeMid,
      add3(scale3(topFace.uAxis, -perpU * 4.4), scale3(topFace.vAxis, -perpV * 4.4)),
    );
    const tipInward = sub3(
      add3(
        topFace.center,
        add3(scale3(topFace.uAxis, du * (HALF - 2.6)), scale3(topFace.vAxis, dv * (HALF - 2.6))),
      ),
      scale3(topFace.normal, 0.85),
    );
    const collarMid = sub3(
      add3(
        topFace.center,
        add3(scale3(topFace.uAxis, du * (HALF - 1.35)), scale3(topFace.vAxis, dv * (HALF - 1.35))),
      ),
      scale3(topFace.normal, 0.25),
    );
    membranes.push({
      id: `collar-edge-${e}`,
      label: `Arco perimetral ${eLabel}`,
      faceName: 'Perímetro superior',
      tips: [tipLeft, edgeMid, tipRight, tipInward],
      center: collarMid,
      outwardNormal: topFace.normal,
      concavity: 0.46,
      colorHex: e === 0 ? 0x8e1b26 : e === 1 ? 0xdf7b48 : 0xe6d5bc,
      opacity: 0.78,
      stepIndex: 5,
      orderInStep: memSeq++,
      kind: 'corner_collar',
      materialName: 'Malla tensada perimetral',
      estimated: e !== 0,
    });
  }

  const steps: MaquetaStepSpec[] = [
    {
      index: 0,
      layer: 'structure',
      title: 'Armazón cúbico exterior de madera (12 listones)',
      shortLabel: 'Cubo (12)',
      instruction:
        'Ensambla el cubo rígido de 20 × 20 × 20 cm con 12 listones de madera balsa de 5 mm formando ángulos de 90° en los 8 nudos.',
      structuralNote:
        'La rigidez a compresión del cubo exterior absorbe toda la pre-tensión acumulada por los hilos y las membranas textiles.',
    },
    {
      index: 1,
      layer: 'anchors',
      title: 'Anclajes perimetrales y retícula tensora de caras',
      shortLabel: 'Retícula',
      instruction:
        'Fija los anillos de anclaje al 25%, 50% y 75% de cada arista y tiende las cruces y diagonales blancas en las 6 caras, convergiendo en los 6 nudos centrales.',
      structuralNote:
        'Cada nudo central de cara se hunde ~0.95 cm hacia el interior al equilibrarse con los tirantes de profundidad.',
    },
    {
      index: 2,
      layer: 'oculus_core',
      title: 'Núcleo central suspendido con óculo abierto',
      shortLabel: 'Óculo',
      instruction:
        'Confecciona el núcleo textil ocre-tostado de doble embudo con abertura central (óculo) y 12 cuernos radiales de anclaje en el centro del cubo.',
      structuralNote:
        'El óculo permanece abierto gracias a la tracción radial opuesta de sus 12 cuernos en equilibrio estático.',
      estimatedPartsNote: oculusCore.estimatedNote,
    },
    {
      index: 3,
      layer: 'threads',
      title: 'Tirantes internos de suspensión en 3D',
      shortLabel: 'Tirantes',
      instruction:
        'Tensa los hilos blancos desde los 12 cuernos del óculo central hacia los 8 vértices del cubo y hacia los 6 nudos de cara.',
      structuralNote:
        'Este sistema espacial de tirantes suspende el núcleo en gravedad cero aparente sin ningún soporte rígido interior.',
      estimatedPartsNote:
        'Los tirantes internos hacia la cara inferior y posterior se han calculado por simetría triaxial para cerrar ΣF = 0.',
    },
    {
      index: 4,
      layer: 'membranes',
      title: 'Membranas anticlásticas principales (caras visibles)',
      shortLabel: 'Membranas I',
      instruction:
        'Coloca los 12 paneles estrellados de tul/malla en las 3 caras principales (carmesí y coral arriba/frente izq.; marfil y ocre en frente der.), tensando sus 4 puntas.',
      structuralNote:
        'Al tirar de la punta interior hacia el núcleo, cada estrella adquiere doble curvatura inversa (anticlástica) que evita arrugas.',
    },
    {
      index: 5,
      layer: 'membranes',
      title: 'Cierre de caras secundarias y faldones perimetrales',
      shortLabel: 'Cierre II',
      instruction:
        'Completa las 12 estrellas de las caras laterales, posterior y base junto con los faldones marfil/ocre de esquina para cerrar el volumen tensado.',
      structuralNote:
        'Con todas las caras equilibradas, la luz atraviesa las capas translúcidas proyectando la sombra reticular vista en referencia cenital.',
      estimatedPartsNote:
        'La distribución cromática de las caras posteriores/inferior se estimó armonizando las tonalidades visibles por transparencia en la foto cenital.',
    },
  ];

  return {
    id: 'cubo-tensado',
    code: 'MQ-01',
    title: 'Cubo Tensado · Óculo Central',
    subtitle: 'Estructura cúbica con 24 membranas estrelladas anticlásticas',
    category: 'Tensoestructura modular',
    createdAt: '2026-12-01',
    dimensionsCm: { width: CUBE_SIZE, depth: CUBE_SIZE, height: CUBE_SIZE },
    summary:
      'Maqueta arquitectónica de tensoestructura espacial compuesta por un bastidor cúbico de madera balsa, retícula de hilos blancos, núcleo suspendido con doble óculo central y 24 membranas textiles de curvatura anticlástica.',
    structuralSystem:
      'Bastidor rígido a compresión + red espacial de cables a tracción pura (ΣF = 0) + membranas pretensadas de doble curvatura.',
    referencePhotos: [
      {
        id: 'ref-zenith',
        src: '/assets/aistudio/image_b6a6f001.png',
        title: 'Referencia 01 · Vista cenital y sombra',
        caption:
          'Permite medir la abertura del óculo central, las proporciones de los faldones perimetrales y la superposición translúcida de capas.',
        cameraPreset: 'zenith',
      },
      {
        id: 'ref-isometric',
        src: '/assets/aistudio/image_1264decd.png',
        title: 'Referencia 02 · Perspectiva 3/4 de taller',
        caption:
          'Muestra el bastidor de listones de madera, los nudos de esquina, la paleta carmesí/marfil/ocre por cara y la inclinación de las estrellas.',
        cameraPreset: 'isometric',
      },
    ],
    materials: [
      {
        name: 'Listones de madera balsa o pino',
        spec: 'Sección cuadrada 8 × 8 mm · corte exacto 20 cm',
        quantity: '12 piezas (2.40 m totales)',
        role: 'Marco cúbico resistente a compresión',
      },
      {
        name: 'Tul / organza elástica translúcida',
        spec: 'Carmesí, coral, ocre dorado, marfil y tostado',
        quantity: '24 estrellas + 8 faldones/arcos + núcleo óculo',
        role: 'Membranas anticlásticas y difusión lumínica',
      },
      {
        name: 'Hilo de algodón encerado / nylon blanco',
        spec: 'Calibre 0.4 mm alta resistencia a tracción',
        quantity: '~16 metros con margen de nudos y puntas',
        role: 'Cables de suspensión y anclaje de las 4 puntas',
      },
      {
        name: 'Adhesivo cianoacrilato / silicona puntual',
        spec: 'Secado rápido transparente',
        quantity: '8 nudos de esquina + micro-amarres',
        role: 'Fijación rígida del bastidor y sellado de nudos',
      },
    ],
    beams,
    anchors,
    threads,
    membranes,
    oculusCore,
    steps,
    totalDurationSec: 72,
  };
}

export const CUBO_TENSADO_MODEL: ArchitecturalMaquetaSpec = buildCuboTensadoModel();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function classifySubPhase(itemProgress: number): 'anchor' | 'place' | 'tension' | 'fix' {
  if (itemProgress < 0.25) return 'anchor';
  if (itemProgress < 0.62) return 'place';
  if (itemProgress < 0.88) return 'tension';
  return 'fix';
}

/**
 * Computes deterministic step-by-step animation state for any ArchitecturalMaquetaSpec.
 * Divides [0, 1] evenly across the spec's steps and staggers individual elements 1-by-1,
 * computing active element focus, 4-stage sub-phase, and interior visibility fading.
 */
export function computeMaquetaAnimationState(
  spec: ArchitecturalMaquetaSpec,
  progress01: number,
): MaquetaAnimationState {
  const p = Math.max(0, Math.min(1, progress01));
  const stepCount = Math.max(1, spec.steps.length);
  const stepSpan = 1 / stepCount;
  const rawStep = Math.min(stepCount - 1, Math.floor(p / stepSpan));
  const activeStepIndex = p >= 0.999 ? stepCount - 1 : rawStep;

  const evalItem = (
    stepIndex: number,
    orderInStep: number,
    totalInStep: number,
  ): { progress: number; isActive: boolean } => {
    const sStart = stepIndex * stepSpan;
    const sEnd = (stepIndex + 1) * stepSpan;
    if (p <= sStart) return { progress: 0, isActive: false };
    if (p >= sEnd) return { progress: 1, isActive: false };
    const localU = (p - sStart) / stepSpan;
    const count = Math.max(1, totalInStep);
    const slot = 1 / count;
    const start = orderInStep * slot * 0.85;
    const end = Math.min(1, start + Math.max(slot * 1.15, 0.12));
    const itemP = smoothstep(start, end, localU);
    return {
      progress: itemP,
      isActive: itemP > 0.01 && itemP < 0.99,
    };
  };

  // Precompute per-step counts for beams, threads and membranes
  const beamsPerStep = new Map<number, number>();
  for (const b of spec.beams) {
    beamsPerStep.set(b.stepIndex, (beamsPerStep.get(b.stepIndex) ?? 0) + 1);
  }
  const beamOrderInStep = new Map<number, number>();
  const beams = spec.beams.map((b) => {
    const ord = beamOrderInStep.get(b.stepIndex) ?? 0;
    beamOrderInStep.set(b.stepIndex, ord + 1);
    const res = evalItem(b.stepIndex, ord, beamsPerStep.get(b.stepIndex) ?? 1);
    return { id: b.id, ...res };
  });

  const anchors = spec.anchors.map((a) => {
    const sStart = a.stepIndex * stepSpan;
    const prog = smoothstep(sStart, sStart + stepSpan * 0.35, p);
    return { id: a.id, progress: prog, isActive: prog > 0.01 && prog < 0.99 };
  });

  const threadsPerStep = new Map<number, number>();
  for (const t of spec.threads) {
    threadsPerStep.set(t.stepIndex, (threadsPerStep.get(t.stepIndex) ?? 0) + 1);
  }
  const threadOrderInStep = new Map<number, number>();
  const threads = spec.threads.map((t) => {
    const ord = threadOrderInStep.get(t.stepIndex) ?? 0;
    threadOrderInStep.set(t.stepIndex, ord + 1);
    const res = evalItem(t.stepIndex, ord, threadsPerStep.get(t.stepIndex) ?? 1);
    return { id: t.id, ...res };
  });

  const memPerStep = new Map<number, number>();
  for (const m of spec.membranes) {
    memPerStep.set(m.stepIndex, (memPerStep.get(m.stepIndex) ?? 0) + 1);
  }
  const memOrderInStep = new Map<number, number>();
  const membranes = spec.membranes.map((m) => {
    const ord = memOrderInStep.get(m.stepIndex) ?? 0;
    memOrderInStep.set(m.stepIndex, ord + 1);
    const res = evalItem(m.stepIndex, ord, memPerStep.get(m.stepIndex) ?? 1);
    return { id: m.id, ...res };
  });

  const ocStart = spec.oculusCore.stepIndex * stepSpan;
  const ocEnd = (spec.oculusCore.stepIndex + 1) * stepSpan;
  const oculusProgress = smoothstep(ocStart, ocEnd, p);
  const oculusActive = oculusProgress > 0.01 && oculusProgress < 0.99;

  // Determine currently active focal element & world target for guided camera + 4-stage caption
  let activeElement: MaquetaAnimationState['activeElement'] = null;
  let activeFocus: Vec3 | null = null;

  const activeBeamIdx = beams.findIndex((b) => b.isActive);
  if (activeBeamIdx >= 0) {
    const specBeam = spec.beams[activeBeamIdx];
    activeElement = {
      id: specBeam.id,
      label: specBeam.label,
      category: 'Estructura cúbica',
      subPhase: classifySubPhase(beams[activeBeamIdx].progress),
      stepIndex: specBeam.stepIndex,
    };
    activeFocus = lerp3(specBeam.from, specBeam.to, 0.5);
  } else if (oculusActive) {
    activeElement = {
      id: 'oculus-core',
      label: 'Núcleo central de doble óculo',
      category: 'Núcleo suspendido',
      subPhase: classifySubPhase(oculusProgress),
      stepIndex: spec.oculusCore.stepIndex,
    };
    activeFocus = spec.oculusCore.center;
  } else {
    const activeMemIdx = membranes.findIndex((m) => m.isActive);
    if (activeMemIdx >= 0) {
      const specMem = spec.membranes[activeMemIdx];
      activeElement = {
        id: specMem.id,
        label: specMem.label,
        category: specMem.kind === 'corner_collar' ? 'Faldón perimetral' : 'Membrana anticlástica',
        subPhase: classifySubPhase(membranes[activeMemIdx].progress),
        stepIndex: specMem.stepIndex,
      };
      activeFocus = specMem.center;
    } else {
      const activeThreadIdx = threads.findIndex((t) => t.isActive);
      if (activeThreadIdx >= 0) {
        const specThread = spec.threads[activeThreadIdx];
        activeElement = {
          id: specThread.id,
          label: specThread.label,
          category: 'Hilo tensor',
          subPhase: classifySubPhase(threads[activeThreadIdx].progress),
          stepIndex: specThread.stepIndex,
        };
        activeFocus = lerp3(specThread.from, specThread.to, 0.5);
      }
    }
  }

  // Interior steps (2: Oculus, 3: Internal guy-wires) dim completed outer beams/face-threads gently
  // when autoFadeOuter is active; final 4% smoothly restores full structural opacity.
  const isInteriorStep = activeStepIndex === 2 || activeStepIndex === 3;
  const isRestoringOpacity = p > 0.96 && p < 1;
  const interiorFadeRamp = isInteriorStep
    ? smoothstep(2 * stepSpan, 2 * stepSpan + 0.04, p)
    : 0;
  const restoreAlpha = p >= 0.96 ? 1 : isInteriorStep ? 1 - 0.62 * interiorFadeRamp : 1;

  const isStepPause =
    p > 0.01 &&
    p < 0.99 &&
    spec.steps.some((_, idx) => Math.abs(p - (idx + 1) * stepSpan) < 0.004);

  return {
    activeStepIndex,
    beams,
    anchors,
    threads,
    membranes,
    oculusProgress,
    oculusActive,
    placedBeamCount: beams.filter((b) => b.progress >= 0.99).length,
    placedThreadCount: threads.filter((t) => t.progress >= 0.99).length,
    placedMembraneCount: membranes.filter((m) => m.progress >= 0.99).length,
    activeElement,
    activeFocus,
    isStepPause,
    isRestoringOpacity,
    outerFade: {
      beams: restoreAlpha,
      anchors: restoreAlpha,
      outerThreads: isInteriorStep ? Math.max(0.28, restoreAlpha) : 1,
      outerMembranes: 1,
    },
  };
}

export function getMaquetaStepRange(
  spec: ArchitecturalMaquetaSpec,
  stepIndex: number,
): { startU: number; endU: number } {
  const count = Math.max(1, spec.steps.length);
  const clamped = Math.max(0, Math.min(count - 1, stepIndex));
  return {
    startU: clamped / count,
    endU: (clamped + 1) / count,
  };
}

export function findCrossedMaquetaStepEnd(
  spec: ArchitecturalMaquetaSpec,
  prevU: number,
  nextU: number,
): { stepIndex: number; endU: number } | null {
  const eps = 1e-4;
  for (let i = 0; i < spec.steps.length; i++) {
    const { endU } = getMaquetaStepRange(spec, i);
    if (prevU < endU - eps && nextU >= endU - eps) {
      return { stepIndex: i, endU };
    }
  }
  return null;
}
