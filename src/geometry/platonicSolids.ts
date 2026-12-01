import {
  Vec3,
  centroid3,
  cross3,
  dist3,
  dot3,
  norm3,
  sub3,
} from './tetraMath';

export type PlatonicSolidId =
  | 'tetraedro'
  | 'cubo'
  | 'octaedro'
  | 'dodecaedro'
  | 'icosaedro';

export type AssemblyStepPhase =
  | 'outer'
  | 'face_threads'
  | 'dual_threads'
  | 'dual_face_threads'
  | 'infinite_dual';

export type ThreadSubPhase = 'origin' | 'introduce' | 'tie' | 'pause';

export interface SolidEdgeSpec {
  id: number;
  from: number;
  to: number;
  stepIndex: number;
  orderInStep: number;
}

export interface FaceTensionThreadSpec {
  id: number;
  faceIndex: number;
  dualVertex: number;
  fromLabel: string;
  toLabel: string;
  fromUnit: Vec3;
  toUnit: Vec3;
  vertexIndexFrom?: number;
  vertexIndexTo?: number;
  edgeMidpointIndexFrom?: number;
  edgeMidpointIndexTo?: number;
  centroidU: number;
  chordRatio: number;
}

export interface DualEdgeSpec {
  id: number;
  from: number;
  to: number;
}

export interface AssemblyStepSpec {
  index: number;
  phase: AssemblyStepPhase;
  title: string;
  shortLabel: string;
  instruction: string;
  craftTip: string;
  edgeIndices: number[];
  vertexIndices: number[];
}

export interface SolidThreadPalette {
  faceRestHex: number;
  faceActiveHex: number;
  dualRestHex: number;
  dualActiveHex: number;
  dualFaceRestHex: number;
  dualFaceActiveHex: number;
  infiniteRestHex: number;
  infiniteActiveHex: number;
}

/**
 * One single, coherent thread palette shared by every Platonic solid so a colour
 * always means the same thing, whatever figure is on screen:
 *
 * - Exterior face webs: soft, desaturated linen/hemp tones (never shouty).
 * - Dual 1 (first interior solid): intense sapphire blue.
 * - Dual 1 face web (second interior web): intense violet.
 * - 3rd moment "Infinito": intense crimson.
 *
 * The three interior tiers are strongly saturated and far apart in hue, so they
 * stay distinguishable even when they overlap in projection, while every
 * exterior thread stays quietly in the background.
 */
export const THREAD_PALETTE = {
  exteriorRest: 0xb49a80,
  exteriorActive: 0xd8a262,
  dualRest: 0x1d4ed8,
  dualActive: 0x3b82f6,
  dualWebRest: 0x7e22ce,
  dualWebActive: 0xa855f7,
  infiniteRest: 0xbe123c,
  infiniteActive: 0xfb7185,
} as const;

export const SOLID_THREAD_PALETTE: SolidThreadPalette = {
  faceRestHex: THREAD_PALETTE.exteriorRest,
  faceActiveHex: THREAD_PALETTE.exteriorActive,
  dualRestHex: THREAD_PALETTE.dualRest,
  dualActiveHex: THREAD_PALETTE.dualActive,
  dualFaceRestHex: THREAD_PALETTE.dualWebRest,
  dualFaceActiveHex: THREAD_PALETTE.dualWebActive,
  infiniteRestHex: THREAD_PALETTE.infiniteRest,
  infiniteActiveHex: THREAD_PALETTE.infiniteActive,
};

export interface ThreadTierLegendEntry {
  id: 'exterior' | 'dual' | 'dualFace' | 'infinite';
  label: string;
  shortLabel: string;
  hint: string;
  hex: number;
}

/** Legend used by the UI and by the exported video overlay. */
export const THREAD_TIER_LEGEND: ThreadTierLegendEntry[] = [
  {
    id: 'exterior',
    label: 'Hilos exteriores (caras)',
    shortLabel: 'Exterior',
    hint: 'tono suave',
    hex: THREAD_PALETTE.exteriorRest,
  },
  {
    id: 'dual',
    label: 'Dual 1 interior',
    shortLabel: 'Dual 1',
    hint: 'azul intenso',
    hex: THREAD_PALETTE.dualRest,
  },
  {
    id: 'dualFace',
    label: 'Red interior del dual',
    shortLabel: 'Red dual',
    hint: 'violeta intenso',
    hex: THREAD_PALETTE.dualWebRest,
  },
  {
    id: 'infinite',
    label: '3.er momento (∞)',
    shortLabel: '3.er momento',
    hint: 'carmesí intenso',
    hex: THREAD_PALETTE.infiniteRest,
  },
];

export interface TimelinePhaseWindow {
  startU: number;
  endU: number;
  pauseEndU: number;
}

export interface StickSlotWindow {
  edgeId: number;
  stepIndex: number;
  startU: number;
  endU: number;
}

export interface ThreadSlotWindow {
  index: number;
  startU: number;
  endU: number;
}

export interface SolidTimelineSchedule {
  totalSec: number;
  outerEndU: number;
  face: TimelinePhaseWindow;
  dual: TimelinePhaseWindow;
  dualFace: TimelinePhaseWindow;
  infinite: TimelinePhaseWindow;
  restoreStartU: number;
  restoreEndU: number;
  stickSlots: StickSlotWindow[];
  faceSlots: ThreadSlotWindow[];
  dualSlots: ThreadSlotWindow[];
  dualFaceSlots: ThreadSlotWindow[];
  infiniteSlots: ThreadSlotWindow[];
  stepEndU: number[];
  pauseRangesU: Array<[number, number]>;
}

export interface PlatonicSolidSpec {
  id: PlatonicSolidId;
  name: string;
  greekName: string;
  dualId: PlatonicSolidId;
  dualName: string;
  dualSummary: string;
  subtitle: string;
  faceShape: string;
  faceCount: number;
  edgeCount: number;
  vertexCount: number;
  vertexValence: number;
  faceInteriorAngleDeg: number;
  dihedralAngleDeg: number;
  recommendedStickCm: number;
  difficulty: 'Fácil' | 'Intermedio' | 'Avanzado';
  rigidityNote: string;
  jointAdvice: string;
  /** Whether the teacher's physical model builds a 3rd nested dual ("Infinito") */
  hasInfiniteDual: boolean;
  /** Exact thread & dual color palette matching the teacher's physical sculpture */
  threadPalette: SolidThreadPalette;
  /** Normalized vertices with edgeLength = 1.0 and minY = 0.0 */
  unitVertices: Vec3[];
  /** Ordered outer edges matching construction steps */
  edges: SolidEdgeSpec[];
  /** Polygon faces (indices into unitVertices) ordered CCW looking from outside */
  faces: number[][];
  /** Exact face centroids (= inscribed dual solid vertices) */
  dualVertices: Vec3[];
  /** Full tension chords passing strictly through outer face centroids */
  faceTensionThreads: FaceTensionThreadSpec[];
  /** Edges of the inscribed dual solid connecting adjacent face centroids */
  dualEdges: DualEdgeSpec[];
  /** Polygon faces of the inscribed dual solid ordered CCW looking from outside */
  dualFaces: number[][];
  /** Face-web chords inside Dual 1 faces locating 3rd-moment centroids (Cubo & Octaedro only) */
  dualFaceThreads: FaceTensionThreadSpec[];
  /** 3rd moment ("Infinito"): vertices of the 2nd nested dual inside Dual 1 */
  infiniteVertices: Vec3[];
  /** Edges of the 3rd moment nested dual solid */
  infiniteEdges: DualEdgeSpec[];
  /** Dual edge length divided by outer edge length */
  dualEdgeRatio: number;
  /** 3rd moment dual edge length divided by outer edge length */
  infiniteEdgeRatio: number;
  /** Average length of one face-web tension chord divided by outer edge length */
  faceThreadRatio: number;
  /** Ordered physical stick + thread construction steps */
  steps: AssemblyStepSpec[];
  /** Deterministic pedagogical schedule with per-thread & inter-step pause windows */
  timeline: SolidTimelineSchedule;
}

export interface AnimatedStickState {
  id: number;
  from: Vec3;
  to: Vec3;
  targetFrom: Vec3;
  targetTo: Vec3;
  progress: number; // 0 = hidden, 0..1 = placing, 1 = seated
  isActive: boolean;
  stepIndex: number;
}

export interface AnimatedJointState {
  id: number;
  position: Vec3;
  scale: number; // 0..1
  isActive: boolean;
  appearStep: number;
}

export interface AnimatedThreadState {
  id: number;
  from: Vec3;
  to: Vec3;
  progress: number; // 0 = hidden, 0..1 = sub-phase slot progress
  tension: number; // 0 = slack gravity sag, 1 = taut static equilibrium
  sagDepth: number; // physical downward sag at midpoint in cm
  isActive: boolean;
  subPhase: ThreadSubPhase;
  /**
   * 1 while the thread is being laid down (origin → introduce → tie → pause),
   * and only then eased down towards its family's baseline so previously
   * placed threads make room for the next one. Never below the family floor.
   */
  opacity: number;
  /** 0 = highlighted "active" colour, 1 = resting colour of its family. */
  tint: number;
}

export interface AnimatedDualKnotState {
  id: number;
  position: Vec3;
  scale: number; // 0..1
  isActive: boolean;
}

export interface OuterFadeState {
  outerStickOpacity: number;
  jointOpacity: number;
  faceThreadOpacity: number;
  midKnotOpacity: number;
  dualThreadOpacity: number;
  dualKnotOpacity: number;
  dualFaceThreadOpacity: number;
  infiniteThreadOpacity: number;
  infiniteKnotOpacity: number;
}

export interface ActiveThreadPathInfo {
  phase: Exclude<AssemblyStepPhase, 'outer'>;
  subPhase: ThreadSubPhase;
  subPhaseLabel: string;
  from: Vec3;
  passThrough?: Vec3;
  to: Vec3;
  tip: Vec3;
  outwardNormal: Vec3;
  fromLabel: string;
  passThroughLabel?: string;
  toLabel: string;
  lengthCm: number;
  progress: number;
  /** 0 = bright "being placed" colour, 1 = resting colour of its tier. */
  tint: number;
}

export interface ActiveFocusInfo {
  point: Vec3;
  originPoint?: Vec3;
  targetPoint?: Vec3;
  outwardNormal: Vec3;
  phase: AssemblyStepPhase;
  subPhase?: ThreadSubPhase;
  isMacroTieOff: boolean;
}

export interface SolidAnimationState {
  sticks: AnimatedStickState[];
  joints: AnimatedJointState[];
  midKnots: AnimatedDualKnotState[];
  faceThreads: AnimatedThreadState[];
  dualKnots: AnimatedDualKnotState[];
  dualThreads: AnimatedThreadState[];
  dualMidKnots: AnimatedDualKnotState[];
  dualFaceThreads: AnimatedThreadState[];
  infiniteKnots: AnimatedDualKnotState[];
  infiniteThreads: AnimatedThreadState[];
  outerFade: OuterFadeState;
  activeThreadPath?: ActiveThreadPathInfo;
  activeFocus?: ActiveFocusInfo;
  isRestoringOpacity: boolean;
  isStepPause: boolean;
  activeStepIndex: number;
  placedStickCount: number;
  placedJointCount: number;
  placedFaceThreadCount: number;
  placedDualThreadCount: number;
  placedDualFaceThreadCount: number;
  placedInfiniteThreadCount: number;
  completedOuter: boolean;
  completedDual: boolean;
  completedInfinite: boolean;
}

export interface SolidCraftSpecs {
  stickLengthCm: number;
  stickCount: number;
  jointCount: number;
  sticksPerJoint: number;
  totalStickLengthCm: number;
  totalMetersWithWaste: number;
  solidHeightCm: number;
  solidRadiusCm: number;
  faceAngleDeg: number;
  dihedralAngleDeg: number;
  faceThreadCount: number;
  faceThreadEachCm: number;
  dualEdgeCount: number;
  dualVertexCount: number;
  dualEdgeCm: number;
  dualFaceThreadCount: number;
  infiniteEdgeCount: number;
  infiniteEdgeCm: number;
  totalFaceThreadMeters: number;
  totalDualThreadMeters: number;
  totalThreadMetersWithWaste: number;
}

const PHI = (1 + Math.sqrt(5)) / 2;

function extractDualTopology(
  unitVertices: Vec3[],
  edges: Array<{ from: number; to: number }>,
  faces: number[][],
): {
  dualVertices: Vec3[];
  dualEdges: DualEdgeSpec[];
  dualFaces: number[][];
  sortedFaces: number[][];
} {
  const rawCentroids = faces.map((face, origFaceIdx) => ({
    origFaceIdx,
    face,
    pos: centroid3(face.map((vi) => unitVertices[vi])),
  }));

  rawCentroids.sort((a, b) => {
    const dy = a.pos[1] - b.pos[1];
    if (Math.abs(dy) > 1e-4) return dy;
    return Math.atan2(a.pos[2], a.pos[0]) - Math.atan2(b.pos[2], b.pos[0]);
  });

  const dualVertices: Vec3[] = rawCentroids.map((entry) => entry.pos);
  const sortedFaces = rawCentroids.map((entry) => entry.face);

  const edgeToFaces = new Map<string, number[]>();
  for (let sortedIdx = 0; sortedIdx < sortedFaces.length; sortedIdx++) {
    const face = sortedFaces[sortedIdx];
    for (let k = 0; k < face.length; k++) {
      const a = face[k];
      const b = face[(k + 1) % face.length];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const list = edgeToFaces.get(key) ?? [];
      list.push(sortedIdx);
      edgeToFaces.set(key, list);
    }
  }

  const dualEdgesRaw: Array<{ from: number; to: number; midY: number }> = [];
  const seenPairs = new Set<string>();
  for (const edge of edges) {
    const key =
      edge.from < edge.to
        ? `${edge.from}_${edge.to}`
        : `${edge.to}_${edge.from}`;
    const pair = edgeToFaces.get(key);
    if (!pair || pair.length !== 2) continue;
    const [fA, fB] = pair[0] < pair[1] ? [pair[0], pair[1]] : [pair[1], pair[0]];
    const pairKey = `${fA}_${fB}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    const midY = (dualVertices[fA][1] + dualVertices[fB][1]) * 0.5;
    dualEdgesRaw.push({ from: fA, to: fB, midY });
  }

  dualEdgesRaw.sort((a, b) => a.midY - b.midY);
  const dualEdges: DualEdgeSpec[] = dualEdgesRaw.map((item, id) => ({
    id,
    from: item.from,
    to: item.to,
  }));

  const center = centroid3(unitVertices);
  const dualFaces: number[][] = [];
  for (let vIdx = 0; vIdx < unitVertices.length; vIdx++) {
    const incidentDualVerts: number[] = [];
    for (let sortedIdx = 0; sortedIdx < sortedFaces.length; sortedIdx++) {
      if (sortedFaces[sortedIdx].includes(vIdx)) {
        incidentDualVerts.push(sortedIdx);
      }
    }
    const normal = norm3(sub3(unitVertices[vIdx], center));
    const refAxis: Vec3 =
      Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const tangentU = norm3(cross3(refAxis, normal));
    const tangentV = norm3(cross3(normal, tangentU));

    const dualCenter = centroid3(incidentDualVerts.map((d) => dualVertices[d]));
    incidentDualVerts.sort((a, b) => {
      const da = sub3(dualVertices[a], dualCenter);
      const db = sub3(dualVertices[b], dualCenter);
      const angA = Math.atan2(dot3(da, tangentV), dot3(da, tangentU));
      const angB = Math.atan2(dot3(db, tangentV), dot3(db, tangentU));
      return angA - angB;
    });
    dualFaces.push(incidentDualVerts);
  }

  return { dualVertices, dualEdges, dualFaces, sortedFaces };
}

function buildFaceWebChords(
  vertices: Vec3[],
  edges: Array<{ id: number; from: number; to: number }>,
  sortedFaces: number[][],
  centroids: Vec3[],
  vertexPrefix: string,
  midpointPrefix: string,
  diagonalsOnlyOnSquares: boolean,
): FaceTensionThreadSpec[] {
  const edgeKeyToId = new Map<string, number>();
  for (const edge of edges) {
    const key =
      edge.from < edge.to
        ? `${edge.from}_${edge.to}`
        : `${edge.to}_${edge.from}`;
    edgeKeyToId.set(key, edge.id);
  }

  const midPointOf = (a: number, b: number): Vec3 => [
    (vertices[a][0] + vertices[b][0]) * 0.5,
    (vertices[a][1] + vertices[b][1]) * 0.5,
    (vertices[a][2] + vertices[b][2]) * 0.5,
  ];
  const edgeIdOf = (a: number, b: number): number | undefined =>
    edgeKeyToId.get(a < b ? `${a}_${b}` : `${b}_${a}`);
  const midLabelOf = (a: number, b: number): string =>
    a < b
      ? `${midpointPrefix}${a + 1}-${b + 1}`
      : `${midpointPrefix}${b + 1}-${a + 1}`;

  const threads: FaceTensionThreadSpec[] = [];
  let threadId = 0;

  for (let sortedIdx = 0; sortedIdx < sortedFaces.length; sortedIdx++) {
    const face = sortedFaces[sortedIdx];
    const cPos = centroids[sortedIdx];
    const pushChord = (
      fromUnit: Vec3,
      toUnit: Vec3,
      fromLabel: string,
      toLabel: string,
      vertexIndexFrom?: number,
      vertexIndexTo?: number,
      edgeMidpointIndexFrom?: number,
      edgeMidpointIndexTo?: number,
    ) => {
      const chordRatio = dist3(fromUnit, toUnit);
      const centroidU =
        chordRatio > 1e-6 ? dist3(fromUnit, cPos) / chordRatio : 0.5;
      threads.push({
        id: threadId++,
        faceIndex: sortedIdx,
        dualVertex: sortedIdx,
        fromLabel,
        toLabel,
        fromUnit,
        toUnit,
        vertexIndexFrom,
        vertexIndexTo,
        edgeMidpointIndexFrom,
        edgeMidpointIndexTo,
        centroidU,
        chordRatio,
      });
    };

    if (face.length === 3) {
      for (let k = 0; k < 3; k++) {
        const vA = face[k];
        const opp1 = face[(k + 1) % 3];
        const opp2 = face[(k + 2) % 3];
        pushChord(
          vertices[vA],
          midPointOf(opp1, opp2),
          `${vertexPrefix}${vA + 1}`,
          midLabelOf(opp1, opp2),
          vA,
          undefined,
          undefined,
          edgeIdOf(opp1, opp2),
        );
      }
    } else if (face.length === 4) {
      pushChord(
        vertices[face[0]],
        vertices[face[2]],
        `${vertexPrefix}${face[0] + 1}`,
        `${vertexPrefix}${face[2] + 1}`,
        face[0],
        face[2],
      );
      pushChord(
        vertices[face[1]],
        vertices[face[3]],
        `${vertexPrefix}${face[1] + 1}`,
        `${vertexPrefix}${face[3] + 1}`,
        face[1],
        face[3],
      );
      if (!diagonalsOnlyOnSquares) {
        pushChord(
          midPointOf(face[0], face[1]),
          midPointOf(face[2], face[3]),
          midLabelOf(face[0], face[1]),
          midLabelOf(face[2], face[3]),
          undefined,
          undefined,
          edgeIdOf(face[0], face[1]),
          edgeIdOf(face[2], face[3]),
        );
        pushChord(
          midPointOf(face[1], face[2]),
          midPointOf(face[3], face[0]),
          midLabelOf(face[1], face[2]),
          midLabelOf(face[3], face[0]),
          undefined,
          undefined,
          edgeIdOf(face[1], face[2]),
          edgeIdOf(face[3], face[0]),
        );
      }
    } else if (face.length === 5) {
      for (let k = 0; k < 5; k++) {
        const vA = face[k];
        const opp1 = face[(k + 2) % 5];
        const opp2 = face[(k + 3) % 5];
        pushChord(
          vertices[vA],
          midPointOf(opp1, opp2),
          `${vertexPrefix}${vA + 1}`,
          midLabelOf(opp1, opp2),
          vA,
          undefined,
          undefined,
          edgeIdOf(opp1, opp2),
        );
      }
    }
  }

  return threads;
}

/**
 * Derives exact mathematical dual geometry matching the teacher's physical models:
 * - Outer face webs passing strictly through face centroids
 * - Dual 1 connecting adjacent face centroids
 * - For Cubo & Octaedro only: Dual 1 face webs (medians on Octahedron, diagonals on Cube)
 *   + authentic 3rd-moment nested Dual 2 ("Infinito") without any invented radial spokes
 */
function buildDualGeometry(
  unitVertices: Vec3[],
  edges: SolidEdgeSpec[],
  faces: number[][],
  hasInfiniteDual: boolean,
): {
  hasInfiniteDual: boolean;
  dualVertices: Vec3[];
  faceTensionThreads: FaceTensionThreadSpec[];
  dualEdges: DualEdgeSpec[];
  dualFaces: number[][];
  dualFaceThreads: FaceTensionThreadSpec[];
  infiniteVertices: Vec3[];
  infiniteEdges: DualEdgeSpec[];
  dualEdgeRatio: number;
  infiniteEdgeRatio: number;
  faceThreadRatio: number;
} {
  const { dualVertices, dualEdges, dualFaces, sortedFaces } =
    extractDualTopology(unitVertices, edges, faces);

  // Outer square faces (Cubo) use only the 2 corner-to-corner diagonals per face
  const faceTensionThreads = buildFaceWebChords(
    unitVertices,
    edges,
    sortedFaces,
    dualVertices,
    'V',
    'M',
    true,
  );

  let dualFaceThreads: FaceTensionThreadSpec[] = [];
  let infiniteVertices: Vec3[] = [];
  let infiniteEdges: DualEdgeSpec[] = [];

  if (hasInfiniteDual) {
    const secondDual = extractDualTopology(dualVertices, dualEdges, dualFaces);
    infiniteVertices = secondDual.dualVertices;
    infiniteEdges = secondDual.dualEdges;
    dualFaceThreads = buildFaceWebChords(
      dualVertices,
      dualEdges,
      secondDual.sortedFaces,
      infiniteVertices,
      'C',
      'CM',
      true,
    );
  }

  const dualEdgeRatio =
    dualEdges.length > 0
      ? dist3(dualVertices[dualEdges[0].from], dualVertices[dualEdges[0].to])
      : 0;
  const infiniteEdgeRatio =
    infiniteEdges.length > 0
      ? dist3(
          infiniteVertices[infiniteEdges[0].from],
          infiniteVertices[infiniteEdges[0].to],
        )
      : 0;
  const faceThreadRatio =
    faceTensionThreads.length > 0
      ? faceTensionThreads.reduce((acc, t) => acc + t.chordRatio, 0) /
        faceTensionThreads.length
      : 0;

  return {
    hasInfiniteDual,
    dualVertices,
    faceTensionThreads,
    dualEdges,
    dualFaces,
    dualFaceThreads,
    infiniteVertices,
    infiniteEdges,
    dualEdgeRatio,
    infiniteEdgeRatio,
    faceThreadRatio,
  };
}

function buildTetrahedronData() {
  const R = 1 / Math.sqrt(3);
  const H = Math.sqrt(2 / 3);
  const unitVertices: Vec3[] = [
    [R * Math.cos(0), 0, R * Math.sin(0)],
    [R * Math.cos((2 * Math.PI) / 3), 0, R * Math.sin((2 * Math.PI) / 3)],
    [R * Math.cos((4 * Math.PI) / 3), 0, R * Math.sin((4 * Math.PI) / 3)],
    [0, H, 0],
  ];

  const rawEdges: Array<[number, number, number]> = [
    [0, 1, 0],
    [1, 2, 0],
    [2, 0, 0],
    [0, 3, 1],
    [1, 3, 1],
    [2, 3, 1],
  ];

  const stepCounts = [0, 0];
  const edges: SolidEdgeSpec[] = rawEdges.map(([from, to, stepIndex], id) => ({
    id,
    from,
    to,
    stepIndex,
    orderInStep: stepCounts[stepIndex]++,
  }));

  const faces = [
    [0, 2, 1],
    [0, 1, 3],
    [1, 2, 3],
    [2, 0, 3],
  ];

  const dual = buildDualGeometry(unitVertices, edges, faces, false);

  const steps: AssemblyStepSpec[] = [
    {
      index: 0,
      phase: 'outer',
      title: 'Base triangular plana',
      shortLabel: 'Base (3)',
      instruction:
        'Coloca 3 palitos iguales sobre la mesa formando un triángulo equilátero de 60° en cada esquina y únelos en los 3 nudos.',
      craftTip:
        'Apoya los 3 palitos planos para que la base no quede torcida al levantar la pirámide.',
      edgeIndices: [0, 1, 2],
      vertexIndices: [0, 1, 2],
    },
    {
      index: 1,
      phase: 'outer',
      title: 'Trípode exterior completo',
      shortLabel: 'Armazón (3)',
      instruction:
        'Levanta uno por uno los 3 palitos inclinados desde cada vértice de la base hasta amarrarlos en el vértice superior V4.',
      craftTip:
        'Un armazón solo de triángulos queda completamente rígido para tensar los hilos sin doblarse.',
      edgeIndices: [3, 4, 5],
      vertexIndices: [3],
    },
    {
      index: 2,
      phase: 'face_threads',
      title: 'Medianas rojas en caras (vértice → punto medio)',
      shortLabel: 'Red caras (12)',
      instruction:
        'En cada cara triangular traza 3 hilos rojos desde cada esquina hasta la mitad exacta del palito opuesto: su cruce ubica cada centroide.',
      craftTip:
        'Amarra el hilo en la mitad de cada palito y ténsalo recto hasta la esquina contraria.',
      edgeIndices: [],
      vertexIndices: [],
    },
    {
      index: 3,
      phase: 'dual_threads',
      title: 'Tetraedro verde invertido en el interior',
      shortLabel: 'Dual (6)',
      instruction:
        'Con hilo verde tenso une entre sí los 4 centros de cara (C1–C4): nace un tetraedro invertido suspendido a escala 1:3 y hueco por dentro.',
      craftTip:
        'Cada hilo verde mide un tercio del palito exterior y queda perfectamente limpio sin hilos extra.',
      edgeIndices: [],
      vertexIndices: [],
    },
  ];

  return { unitVertices, edges, faces, steps, ...dual };
}

function buildCubeData() {
  const s = 0.5;
  const unitVertices: Vec3[] = [
    [-s, 0, s],
    [s, 0, s],
    [s, 0, -s],
    [-s, 0, -s],
    [-s, 1, s],
    [s, 1, s],
    [s, 1, -s],
    [-s, 1, -s],
  ];

  const rawEdges: Array<[number, number, number]> = [
    [0, 1, 0],
    [1, 2, 0],
    [2, 3, 0],
    [3, 0, 0],
    [0, 4, 1],
    [1, 5, 1],
    [2, 6, 1],
    [3, 7, 1],
    [4, 5, 2],
    [5, 6, 2],
    [6, 7, 2],
    [7, 4, 2],
  ];

  const stepCounts = [0, 0, 0];
  const edges: SolidEdgeSpec[] = rawEdges.map(([from, to, stepIndex], id) => ({
    id,
    from,
    to,
    stepIndex,
    orderInStep: stepCounts[stepIndex]++,
  }));

  const faces = [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [1, 2, 6, 5],
    [2, 3, 7, 6],
    [3, 0, 4, 7],
  ];

  const dual = buildDualGeometry(unitVertices, edges, faces, true);

  const steps: AssemblyStepSpec[] = [
    {
      index: 0,
      phase: 'outer',
      title: 'Base cuadrada a 90°',
      shortLabel: 'Base (4)',
      instruction:
        'Arma el cuadrado base con 4 palitos y 4 nudos a 90° exactos sobre la mesa.',
      craftTip:
        'Comprueba con una escuadra que cada esquina mida 90° antes de colocar los pilares.',
      edgeIndices: [0, 1, 2, 3],
      vertexIndices: [0, 1, 2, 3],
    },
    {
      index: 1,
      phase: 'outer',
      title: 'Cuatro pilares verticales',
      shortLabel: 'Pilares (4)',
      instruction:
        'Levanta de uno en uno los 4 palitos verticales desde las esquinas de la base.',
      craftTip:
        'Mantén los pilares bien perpendiculares a la mesa mientras amarras arriba.',
      edgeIndices: [4, 5, 6, 7],
      vertexIndices: [4, 5, 6, 7],
    },
    {
      index: 2,
      phase: 'outer',
      title: 'Marco superior del cubo',
      shortLabel: 'Tapa (4)',
      instruction:
        'Cierra la parte superior con 4 palitos horizontales para terminar el cubo exterior.',
      craftTip:
        'Deja firmes los 8 nudos para resistir la tensión de las diagonales sin torcerse.',
      edgeIndices: [8, 9, 10, 11],
      vertexIndices: [],
    },
    {
      index: 3,
      phase: 'face_threads',
      title: 'Diagonales en las 6 caras (12 hilos)',
      shortLabel: 'Caras (12)',
      instruction:
        'Tensa únicamente las 2 diagonales esquina a esquina en cada cara cuadrada para ubicar los 6 centroides (C1–C6).',
      craftTip:
        'Solo van diagonales de vértice a vértice, sin nudos a mitad de palito.',
      edgeIndices: [],
      vertexIndices: [],
    },
    {
      index: 4,
      phase: 'dual_threads',
      title: 'Octaedro interior (Dual 1 · 12 hilos)',
      shortLabel: 'Octaedro (12)',
      instruction:
        'Conecta cada centro de cara con sus 4 vecinos: dentro del cubo queda suspendido un octaedro de 8 triángulos.',
      craftTip:
        'Cada arista del octaedro interior mide L / √2 (70.7% del palito exterior).',
      edgeIndices: [],
      vertexIndices: [],
    },
    {
      index: 5,
      phase: 'dual_face_threads',
      title: 'Medianas en caras del octaedro (24 hilos)',
      shortLabel: 'Red oct. (24)',
      instruction:
        'En cada triángulo del octaedro interior traza sus 3 medianas (vértice C → punto medio opuesto) para hallar los 8 centros D1–D8.',
      craftTip:
        'Así localizas geométricamente los vértices del cubo más pequeño del 3er momento.',
      edgeIndices: [],
      vertexIndices: [],
    },
    {
      index: 6,
      phase: 'infinite_dual',
      title: 'Cubo rojo 3er momento (∞ · 12 hilos)',
      shortLabel: 'Cubo ∞ (12)',
      instruction:
        'Une los 8 centros D1–D8 con hilo rojo tenso para revelar el cubo del 3er nivel en el corazón del modelo.',
      craftTip:
        'Cubo → Octaedro → Cubo: coincide exactamente con el doble anidamiento del profesor.',
      edgeIndices: [],
      vertexIndices: [],
    },
  ];

  return { unitVertices, edges, faces, steps, ...dual };
}

function buildOctahedronData() {
  const R = 1 / Math.sqrt(3);
  const H = Math.sqrt(2 / 3);
  const unitVertices: Vec3[] = [
    [R * Math.cos(0), 0, R * Math.sin(0)],
    [R * Math.cos((2 * Math.PI) / 3), 0, R * Math.sin((2 * Math.PI) / 3)],
    [R * Math.cos((4 * Math.PI) / 3), 0, R * Math.sin((4 * Math.PI) / 3)],
    [R * Math.cos(Math.PI / 3), H, R * Math.sin(Math.PI / 3)],
    [R * Math.cos(Math.PI), H, R * Math.sin(Math.PI)],
    [R * Math.cos((5 * Math.PI) / 3), H, R * Math.sin((5 * Math.PI) / 3)],
  ];

  const rawEdges: Array<[number, number, number]> = [
    [0, 1, 0],
    [1, 2, 0],
    [2, 0, 0],
    [0, 3, 1],
    [1, 3, 1],
    [1, 4, 1],
    [2, 4, 1],
    [2, 5, 1],
    [0, 5, 1],
    [3, 4, 2],
    [4, 5, 2],
    [5, 3, 2],
  ];

  const stepCounts = [0, 0, 0];
  const edges: SolidEdgeSpec[] = rawEdges.map(([from, to, stepIndex], id) => ({
    id,
    from,
    to,
    stepIndex,
    orderInStep: stepCounts[stepIndex]++,
  }));

  const faces = [
    [0, 2, 1],
    [3, 4, 5],
    [0, 1, 3],
    [1, 4, 3],
    [1, 2, 4],
    [2, 5, 4],
    [2, 0, 5],
    [0, 3, 5],
  ];

  const dual = buildDualGeometry(unitVertices, edges, faces, true);

  const steps: AssemblyStepSpec[] = [
    {
      index: 0,
      phase: 'outer',
      title: 'Base triangular en la mesa',
      shortLabel: 'Base (3)',
      instruction:
        'Arma un triángulo equilátero plano con 3 palitos y 3 nudos sobre la mesa.',
      craftTip:
        'Apoyar sobre una cara mantiene el octaedro firme mientras colocas el resto.',
      edgeIndices: [0, 1, 2],
      vertexIndices: [0, 1, 2],
    },
    {
      index: 1,
      phase: 'outer',
      title: 'Muros triangulares en zigzag',
      shortLabel: 'Zigzag (6)',
      instruction:
        'Levanta uno por uno 6 palitos inclinados formando triángulos laterales hasta obtener los 3 vértices superiores.',
      craftTip:
        'Cada triángulo lateral bloquea el armazón con máxima rigidez.',
      edgeIndices: [3, 4, 5, 6, 7, 8],
      vertexIndices: [3, 4, 5],
    },
    {
      index: 2,
      phase: 'outer',
      title: 'Triángulo superior de cierre',
      shortLabel: 'Tapa (3)',
      instruction:
        'Cierra los últimos 3 palitos en la parte superior para completar el octaedro exterior.',
      craftTip: 'Comprueba que cada uno de los 6 nudos reúna 4 palitos.',
      edgeIndices: [9, 10, 11],
      vertexIndices: [],
    },
    {
      index: 3,
      phase: 'face_threads',
      title: 'Medianas en las 8 caras (24 hilos)',
      shortLabel: 'Caras (24)',
      instruction:
        'Tensa 3 medianas en cada cara triangular (vértice → mitad del palito opuesto) para ubicar los 8 centroides C1–C8.',
      craftTip: 'Anuda en la mitad de cada palito antes de cruzar por el centro.',
      edgeIndices: [],
      vertexIndices: [],
    },
    {
      index: 4,
      phase: 'dual_threads',
      title: 'Cubo interior (Dual 1 · 12 hilos)',
      shortLabel: 'Cubo (12)',
      instruction:
        'Une los 8 centroides adyacentes para tejer un cubo perfecto de 6 caras cuadradas dentro del octaedro.',
      craftTip:
        'Cada hilo del cubo interior forma ángulos rectos exactos de 90°.',
      edgeIndices: [],
      vertexIndices: [],
    },
    {
      index: 5,
      phase: 'dual_face_threads',
      title: 'Diagonales en las caras del cubo (12 hilos)',
      shortLabel: 'Red cubo (12)',
      instruction:
        'Traza las 2 diagonales en cada cuadrado del cubo interior para marcar los 6 centros D1–D6.',
      craftTip:
        'El cruce de cada par de diagonales ubica el vértice exacto del octaedro central.',
      edgeIndices: [],
      vertexIndices: [],
    },
    {
      index: 6,
      phase: 'infinite_dual',
      title: 'Octaedro rojo 3er momento (∞ · 12 hilos)',
      shortLabel: 'Octaedro ∞ (12)',
      instruction:
        'Conecta con hilo rojo los 6 centros D1–D6 para cerrar el octaedro interior del 3er momento.',
      craftTip:
        'Octaedro → Cubo → Octaedro: ciclo dual exacto mostrado por el profesor.',
      edgeIndices: [],
      vertexIndices: [],
    },
  ];

  return { unitVertices, edges, faces, steps, ...dual };
}

function buildDodecahedronData() {
  const invPhi = 1 / PHI;
  const rawCanonical: Vec3[] = [
    [-1, -1, -1],
    [-1, -1, 1],
    [-1, 1, -1],
    [-1, 1, 1],
    [1, -1, -1],
    [1, -1, 1],
    [1, 1, -1],
    [1, 1, 1],
    [0, -invPhi, -PHI],
    [0, -invPhi, PHI],
    [0, invPhi, -PHI],
    [0, invPhi, PHI],
    [-invPhi, -PHI, 0],
    [-invPhi, PHI, 0],
    [invPhi, -PHI, 0],
    [invPhi, PHI, 0],
    [-PHI, 0, -invPhi],
    [-PHI, 0, invPhi],
    [PHI, 0, -invPhi],
    [PHI, 0, invPhi],
  ];

  const norm = Math.hypot(PHI, 1);
  const scale = PHI / 2;
  const rotated: Vec3[] = rawCanonical.map(([x, y, z]) => {
    const ny = -(y * PHI + z) / norm;
    const nz = (y - z * PHI) / norm;
    return [x * scale, ny * scale, nz * scale];
  });

  let minY = Infinity;
  for (const v of rotated) {
    if (v[1] < minY) minY = v[1];
  }
  const grounded: Vec3[] = rotated.map(([x, y, z]) => [x, y - minY, z]);

  const indexed = grounded.map((v, oldIdx) => ({ v, oldIdx }));
  indexed.sort((a, b) => a.v[1] - b.v[1]);

  const layers: Array<Array<{ v: Vec3; oldIdx: number }>> = [
    indexed.slice(0, 5),
    indexed.slice(5, 10),
    indexed.slice(10, 15),
    indexed.slice(15, 20),
  ];

  for (const layer of layers) {
    layer.sort((a, b) => {
      const angA = Math.atan2(a.v[2], a.v[0]);
      const angB = Math.atan2(b.v[2], b.v[0]);
      return angA - angB;
    });
  }

  const ordered = layers.flat();
  const unitVertices: Vec3[] = ordered.map((item) => item.v);

  const isEdge = (i: number, j: number) =>
    Math.abs(dist3(unitVertices[i], unitVertices[j]) - 1.0) < 1e-4;

  const rawEdges: Array<[number, number, number]> = [];
  for (let k = 0; k < 5; k++) rawEdges.push([k, (k + 1) % 5, 0]);
  for (let i = 0; i < 5; i++) {
    for (let j = 5; j < 10; j++) {
      if (isEdge(i, j)) rawEdges.push([i, j, 1]);
    }
  }
  for (let i = 5; i < 10; i++) {
    for (let j = 10; j < 15; j++) {
      if (isEdge(i, j)) rawEdges.push([i, j, 2]);
    }
  }
  for (let i = 10; i < 15; i++) {
    for (let j = 15; j < 20; j++) {
      if (isEdge(i, j)) rawEdges.push([i, j, 3]);
    }
  }
  for (let k = 0; k < 5; k++) rawEdges.push([15 + k, 15 + ((k + 1) % 5), 4]);

  const stepCounts = [0, 0, 0, 0, 0];
  const edges: SolidEdgeSpec[] = rawEdges.map(([from, to, stepIndex], id) => ({
    id,
    from,
    to,
    stepIndex,
    orderInStep: stepCounts[stepIndex]++,
  }));

  const faces: number[][] = [];
  faces.push([0, 1, 2, 3, 4]);
  faces.push([15, 19, 18, 17, 16]);
  for (let k = 0; k < 5; k++) {
    const b0 = k;
    const b1 = (k + 1) % 5;
    const m0 = [5, 6, 7, 8, 9].find((j) => isEdge(b0, j))!;
    const m1 = [5, 6, 7, 8, 9].find((j) => isEdge(b1, j))!;
    const uMid = [10, 11, 12, 13, 14].find(
      (u) => isEdge(m0, u) && isEdge(m1, u),
    )!;
    faces.push([b1, b0, m0, uMid, m1]);
  }
  for (let k = 0; k < 5; k++) {
    const t0 = 15 + k;
    const t1 = 15 + ((k + 1) % 5);
    const u0 = [10, 11, 12, 13, 14].find((j) => isEdge(t0, j))!;
    const u1 = [10, 11, 12, 13, 14].find((j) => isEdge(t1, j))!;
    const mLow = [5, 6, 7, 8, 9].find((m) => isEdge(u0, m) && isEdge(u1, m))!;
    faces.push([t0, t1, u1, mLow, u0]);
  }

  const dual = buildDualGeometry(unitVertices, edges, faces, false);

  const steps: AssemblyStepSpec[] = [
    {
      index: 0,
      phase: 'outer',
      title: 'Pentágono base (108°)',
      shortLabel: 'Base (5)',
      instruction:
        'Arma un pentágono regular plano con 5 palitos y 5 nudos a 108° sobre la mesa.',
      craftTip:
        'Usa la plantilla 2D de 108° para que los cinco lados cierren sin forzar nudos.',
      edgeIndices: edges.filter((e) => e.stepIndex === 0).map((e) => e.id),
      vertexIndices: [0, 1, 2, 3, 4],
    },
    {
      index: 1,
      phase: 'outer',
      title: 'Cinco brazos abiertos (116.6°)',
      shortLabel: 'Brazos (5)',
      instruction:
        'Eleva 5 palitos inclinados hacia afuera desde cada vértice de la base.',
      craftTip:
        'Todos los brazos mantienen el mismo ángulo diedro de 116.57°.',
      edgeIndices: edges.filter((e) => e.stepIndex === 1).map((e) => e.id),
      vertexIndices: [5, 6, 7, 8, 9],
    },
    {
      index: 2,
      phase: 'outer',
      title: 'Cinturón ecuatorial en zigzag',
      shortLabel: 'Cinturón (10)',
      instruction:
        'Coloca uno por uno los 10 palitos formando 5 picos en V invertida para cerrar los pentágonos laterales.',
      craftTip: 'Avanza cerrando un pentágono lateral completo cada vez.',
      edgeIndices: edges.filter((e) => e.stepIndex === 2).map((e) => e.id),
      vertexIndices: [10, 11, 12, 13, 14],
    },
    {
      index: 3,
      phase: 'outer',
      title: 'Corona y cierre superior',
      shortLabel: 'Cierre (10)',
      instruction:
        'Coloca los 5 palitos ascendentes y remata con el pentágono superior para completar las 12 caras.',
      craftTip: 'Verifica que los 20 nudos reúnan 3 palitos cada uno.',
      edgeIndices: edges
        .filter((e) => e.stepIndex === 3 || e.stepIndex === 4)
        .map((e) => e.id),
      vertexIndices: [15, 16, 17, 18, 19],
    },
    {
      index: 4,
      phase: 'face_threads',
      title: 'Medianas en los 12 pentágonos (60 hilos)',
      shortLabel: 'Caras (60)',
      instruction:
        'Traza 5 hilos por cada pentágono desde cada vértice a la mitad de su arista opuesta hasta fijar los 12 centros.',
      craftTip:
        'Cada estrella pentagonal ubica con precisión un vértice del icosaedro interior.',
      edgeIndices: [],
      vertexIndices: [],
    },
    {
      index: 5,
      phase: 'dual_threads',
      title: 'Icosaedro rojo interior (30 hilos)',
      shortLabel: 'Dual (30)',
      instruction:
        'Conecta con cordón rojo cada centro pentagonal con sus 5 vecinos: en el interior nace un icosaedro limpio.',
      craftTip:
        'En cada uno de los 12 centros confluyen exactamente 5 hilos formando 20 triángulos.',
      edgeIndices: [],
      vertexIndices: [],
    },
  ];

  return { unitVertices, edges, faces, steps, ...dual };
}

function buildIcosahedronData() {
  const R = 1 / (2 * Math.sin(Math.PI / 5));
  const dyCap = Math.sqrt(1 - R * R);
  const dHorizSq = 2 * R * R * (1 - Math.cos(Math.PI / 5));
  const dyBelt = Math.sqrt(1 - dHorizSq);

  const unitVertices: Vec3[] = [[0, 0, 0]];
  for (let k = 0; k < 5; k++) {
    const az = (k * 2 * Math.PI) / 5;
    unitVertices.push([R * Math.cos(az), dyCap, R * Math.sin(az)]);
  }
  for (let k = 0; k < 5; k++) {
    const az = (k * 2 * Math.PI) / 5 + Math.PI / 5;
    unitVertices.push([R * Math.cos(az), dyCap + dyBelt, R * Math.sin(az)]);
  }
  unitVertices.push([0, 2 * dyCap + dyBelt, 0]);

  const rawEdges: Array<[number, number, number]> = [];
  for (let k = 0; k < 5; k++) rawEdges.push([1 + k, 1 + ((k + 1) % 5), 0]);
  for (let k = 0; k < 5; k++) rawEdges.push([1 + k, 0, 1]);
  for (let k = 0; k < 5; k++) {
    const lowA = 1 + k;
    const lowB = 1 + ((k + 1) % 5);
    const up = 6 + k;
    rawEdges.push([lowA, up, 2]);
    rawEdges.push([lowB, up, 2]);
  }
  for (let k = 0; k < 5; k++) rawEdges.push([6 + k, 6 + ((k + 1) % 5), 3]);
  for (let k = 0; k < 5; k++) rawEdges.push([6 + k, 11, 4]);

  const stepCounts = [0, 0, 0, 0, 0];
  const edges: SolidEdgeSpec[] = rawEdges.map(([from, to, stepIndex], id) => ({
    id,
    from,
    to,
    stepIndex,
    orderInStep: stepCounts[stepIndex]++,
  }));

  const faces: number[][] = [];
  for (let k = 0; k < 5; k++) {
    const lA = 1 + k;
    const lB = 1 + ((k + 1) % 5);
    const uA = 6 + k;
    const uB = 6 + ((k + 1) % 5);
    faces.push([0, lA, lB]);
    faces.push([lB, lA, uA]);
    faces.push([uA, uB, lB]);
    faces.push([11, uB, uA]);
  }

  const dual = buildDualGeometry(unitVertices, edges, faces, false);

  const steps: AssemblyStepSpec[] = [
    {
      index: 0,
      phase: 'outer',
      title: 'Anillo y polo sur (10 palitos)',
      shortLabel: 'Polo sur (10)',
      instruction:
        'Arma el pentágono inferior de 5 palitos y ciérralo por debajo con 5 palitos hacia el vértice sur.',
      craftTip:
        'Apoya la cúpula inferior sobre una base hueca mientras colocas el tambor central.',
      edgeIndices: edges
        .filter((e) => e.stepIndex === 0 || e.stepIndex === 1)
        .map((e) => e.id),
      vertexIndices: [0, 1, 2, 3, 4, 5],
    },
    {
      index: 1,
      phase: 'outer',
      title: 'Tambor central de 10 triángulos',
      shortLabel: 'Tambor (10)',
      instruction:
        'Levanta uno por uno 10 palitos en zigzag creando 5 nudos altos desfasados 36°.',
      craftTip: 'Cada triángulo lateral bloquea firmemente la geometría.',
      edgeIndices: edges.filter((e) => e.stepIndex === 2).map((e) => e.id),
      vertexIndices: [6, 7, 8, 9, 10],
    },
    {
      index: 2,
      phase: 'outer',
      title: 'Anillo superior y polo norte',
      shortLabel: 'Polo norte (10)',
      instruction:
        'Cierra el anillo superior y remata con los 5 últimos palitos hacia el polo norte.',
      craftTip: 'Comprueba que los 12 vértices reúnan 5 palitos cada uno.',
      edgeIndices: edges
        .filter((e) => e.stepIndex === 3 || e.stepIndex === 4)
        .map((e) => e.id),
      vertexIndices: [11],
    },
    {
      index: 3,
      phase: 'face_threads',
      title: 'Medianas en 20 triángulos (60 hilos)',
      shortLabel: 'Caras (60)',
      instruction:
        'En las 20 caras triangulares tensa las 3 medianas (vértice → punto medio opuesto) para fijar los 20 centros C1–C20.',
      craftTip:
        'Los 20 nudos de centroide forman directamente las esquinas del dodecaedro interior.',
      edgeIndices: [],
      vertexIndices: [],
    },
    {
      index: 4,
      phase: 'dual_threads',
      title: 'Dodecaedro interior con hilos (30 hilos)',
      shortLabel: 'Dual (30)',
      instruction:
        'Une con hilo tenso los 20 centros vecinos: en el interior queda suspendido un dodecaedro limpio de 12 pentágonos.',
      craftTip:
        'Cada centro reúne 3 hilos formando pentágonos regulares a 108°.',
      edgeIndices: [],
      vertexIndices: [],
    },
  ];

  return { unitVertices, edges, faces, steps, ...dual };
}

function buildSolidTimelineSchedule(params: {
  id: PlatonicSolidId;
  steps: AssemblyStepSpec[];
  faceCount: number;
  faceThreadCount: number;
  dualEdgeCount: number;
  dualFaceThreadCount: number;
  infiniteEdgeCount: number;
  hasInfiniteDual: boolean;
}): SolidTimelineSchedule {
  const {
    id,
    steps,
    faceCount,
    faceThreadCount,
    dualEdgeCount,
    dualFaceThreadCount,
    infiniteEdgeCount,
    hasInfiniteDual,
  } = params;

  const stickSec =
    id === 'tetraedro' ? 1.65 : id === 'cubo' || id === 'octaedro' ? 1.4 : 1.2;
  const outerPauseSec = 1.6;
  const faceThreadSec =
    id === 'tetraedro'
      ? 2.7
      : id === 'cubo'
        ? 2.45
        : id === 'octaedro'
          ? 2.15
          : 1.75;
  const perFaceBreathSec =
    id === 'tetraedro' || id === 'cubo' || id === 'octaedro' ? 0.65 : 0.35;
  const dualThreadSec =
    id === 'tetraedro'
      ? 2.95
      : id === 'cubo' || id === 'octaedro'
        ? 2.5
        : 2.05;
  const dualFaceThreadSec = id === 'cubo' ? 2.0 : 2.35;
  const infThreadSec = 2.5;
  const phasePauseSec = 2.2;
  const restoreSec = 3.2;
  const finalHoldSec = 2.2;
  // Real breathing room between two consecutive threads: nothing moves, the
  // just-finished thread keeps its full opacity and the next one has not begun.
  const threadGapSec =
    id === 'tetraedro' ? 0.62 : id === 'cubo' || id === 'octaedro' ? 0.55 : 0.42;

  let cursor = 0;
  const rawStickSlots: Array<{
    edgeId: number;
    stepIndex: number;
    start: number;
    end: number;
  }> = [];
  const rawStepEnd: number[] = [];
  const rawPauseRanges: Array<[number, number]> = [];

  for (const step of steps) {
    if (step.phase !== 'outer') break;
    for (const edgeId of step.edgeIndices) {
      const start = cursor;
      cursor += stickSec;
      rawStickSlots.push({ edgeId, stepIndex: step.index, start, end: cursor });
    }
    rawStepEnd[step.index] = cursor;
    const pStart = cursor;
    cursor += outerPauseSec;
    rawPauseRanges.push([pStart, cursor]);
  }
  const outerEndSec = cursor;

  // Face threads with per-face breathing pauses and end-of-phase assimilation pause
  const faceStartSec = cursor;
  const rawFaceSlots: Array<{ index: number; start: number; end: number }> = [];
  const threadsPerFace =
    faceCount > 0 ? Math.max(1, Math.round(faceThreadCount / faceCount)) : 3;
  for (let i = 0; i < faceThreadCount; i++) {
    const start = cursor;
    cursor += faceThreadSec;
    rawFaceSlots.push({ index: i, start, end: cursor });
    const isLastInFace = (i + 1) % threadsPerFace === 0;
    const isLastOverall = i === faceThreadCount - 1;
    if (!isLastOverall) {
      cursor += threadGapSec;
    }
    if (isLastInFace && !isLastOverall && perFaceBreathSec > 0) {
      const bStart = cursor;
      cursor += perFaceBreathSec;
      rawPauseRanges.push([bStart, cursor]);
    }
  }
  const faceEndSec = cursor;
  const faceStep = steps.find((s) => s.phase === 'face_threads');
  if (faceStep) rawStepEnd[faceStep.index] = faceEndSec;
  cursor += phasePauseSec;
  rawPauseRanges.push([faceEndSec, cursor]);
  const facePauseEndSec = cursor;

  // Dual 1 threads
  const dualStartSec = cursor;
  const rawDualSlots: Array<{ index: number; start: number; end: number }> = [];
  for (let i = 0; i < dualEdgeCount; i++) {
    const start = cursor;
    cursor += dualThreadSec;
    rawDualSlots.push({ index: i, start, end: cursor });
    if (i < dualEdgeCount - 1) cursor += threadGapSec;
  }
  const dualEndSec = cursor;
  const dualStep = steps.find((s) => s.phase === 'dual_threads');
  if (dualStep) rawStepEnd[dualStep.index] = dualEndSec;
  cursor += phasePauseSec;
  rawPauseRanges.push([dualEndSec, cursor]);
  const dualPauseEndSec = cursor;

  // Dual 1 face threads + 3rd moment ("Infinito") for Cubo & Octaedro only
  let dualFaceStartSec = cursor;
  let dualFaceEndSec = cursor;
  let dualFacePauseEndSec = cursor;
  const rawDualFaceSlots: Array<{ index: number; start: number; end: number }> = [];
  let infStartSec = cursor;
  let infEndSec = cursor;
  let infPauseEndSec = cursor;
  const rawInfSlots: Array<{ index: number; start: number; end: number }> = [];

  if (hasInfiniteDual) {
    dualFaceStartSec = cursor;
    for (let i = 0; i < dualFaceThreadCount; i++) {
      const start = cursor;
      cursor += dualFaceThreadSec;
      rawDualFaceSlots.push({ index: i, start, end: cursor });
      if (i < dualFaceThreadCount - 1) cursor += threadGapSec;
    }
    dualFaceEndSec = cursor;
    const dfStep = steps.find((s) => s.phase === 'dual_face_threads');
    if (dfStep) rawStepEnd[dfStep.index] = dualFaceEndSec;
    cursor += phasePauseSec;
    rawPauseRanges.push([dualFaceEndSec, cursor]);
    dualFacePauseEndSec = cursor;

    infStartSec = cursor;
    for (let i = 0; i < infiniteEdgeCount; i++) {
      const start = cursor;
      cursor += infThreadSec;
      rawInfSlots.push({ index: i, start, end: cursor });
      if (i < infiniteEdgeCount - 1) cursor += threadGapSec;
    }
    infEndSec = cursor;
    const infStep = steps.find((s) => s.phase === 'infinite_dual');
    if (infStep) rawStepEnd[infStep.index] = infEndSec;
    cursor += phasePauseSec * 0.85;
    rawPauseRanges.push([infEndSec, cursor]);
    infPauseEndSec = cursor;
  }

  const restoreStartSec = cursor;
  cursor += restoreSec;
  const restoreEndSec = cursor;
  cursor += finalHoldSec;
  const totalSec = Math.max(1, cursor);

  const norm = (s: number) => s / totalSec;
  const stickSlotsById = new Array<StickSlotWindow>(rawStickSlots.length);
  for (const s of rawStickSlots) {
    stickSlotsById[s.edgeId] = {
      edgeId: s.edgeId,
      stepIndex: s.stepIndex,
      startU: norm(s.start),
      endU: norm(s.end),
    };
  }

  return {
    totalSec: Number(totalSec.toFixed(1)),
    outerEndU: norm(outerEndSec),
    face: {
      startU: norm(faceStartSec),
      endU: norm(faceEndSec),
      pauseEndU: norm(facePauseEndSec),
    },
    dual: {
      startU: norm(dualStartSec),
      endU: norm(dualEndSec),
      pauseEndU: norm(dualPauseEndSec),
    },
    dualFace: {
      startU: norm(dualFaceStartSec),
      endU: norm(dualFaceEndSec),
      pauseEndU: norm(dualFacePauseEndSec),
    },
    infinite: {
      startU: norm(infStartSec),
      endU: norm(infEndSec),
      pauseEndU: norm(infPauseEndSec),
    },
    restoreStartU: norm(restoreStartSec),
    restoreEndU: norm(restoreEndSec),
    stickSlots: stickSlotsById,
    faceSlots: rawFaceSlots.map((s) => ({
      index: s.index,
      startU: norm(s.start),
      endU: norm(s.end),
    })),
    dualSlots: rawDualSlots.map((s) => ({
      index: s.index,
      startU: norm(s.start),
      endU: norm(s.end),
    })),
    dualFaceSlots: rawDualFaceSlots.map((s) => ({
      index: s.index,
      startU: norm(s.start),
      endU: norm(s.end),
    })),
    infiniteSlots: rawInfSlots.map((s) => ({
      index: s.index,
      startU: norm(s.start),
      endU: norm(s.end),
    })),
    stepEndU: rawStepEnd.map(norm),
    pauseRangesU: rawPauseRanges.map(([a, b]) => [norm(a), norm(b)]),
  };
}

const TET = buildTetrahedronData();
const CUBE = buildCubeData();
const OCT = buildOctahedronData();
const DODEC = buildDodecahedronData();
const ICOS = buildIcosahedronData();

export const PLATONIC_SOLIDS: Record<PlatonicSolidId, PlatonicSolidSpec> = {
  tetraedro: {
    id: 'tetraedro',
    name: 'Tetraedro',
    greekName: 'Tetraedro regular (Fuego)',
    dualId: 'tetraedro',
    dualName: 'Tetraedro invertido',
    dualSummary:
      'Autodual: las 12 medianas rojas ubican los 4 centros de cara y 6 hilos verdes tejen el tetraedro invertido interior.',
    subtitle: '4 caras triangulares · 6 palitos · Dual: Tetraedro verde (6 hilos)',
    faceShape: 'Triángulo equilátero',
    faceCount: 4,
    edgeCount: 6,
    vertexCount: 4,
    vertexValence: 3,
    faceInteriorAngleDeg: 60,
    dihedralAngleDeg: 70.53,
    recommendedStickCm: 15,
    difficulty: 'Fácil',
    rigidityNote:
      'Auto-rígido: al estar hecho solo de triángulos, el marco exterior resiste alta tensión sin deformarse.',
    jointAdvice: '3 palitos por nudo exterior · 3 medianas por cada cara.',
    threadPalette: { ...SOLID_THREAD_PALETTE },
    timeline: buildSolidTimelineSchedule({
      id: 'tetraedro',
      steps: TET.steps,
      faceCount: 4,
      faceThreadCount: TET.faceTensionThreads.length,
      dualEdgeCount: TET.dualEdges.length,
      dualFaceThreadCount: TET.dualFaceThreads.length,
      infiniteEdgeCount: TET.infiniteEdges.length,
      hasInfiniteDual: TET.hasInfiniteDual,
    }),
    ...TET,
  },
  cubo: {
    id: 'cubo',
    name: 'Cubo',
    greekName: 'Hexaedro regular (Tierra)',
    dualId: 'octaedro',
    dualName: 'Octaedro regular',
    dualSummary:
      'Cubo → Octaedro → Cubo (3er momento): diagonales en las 6 caras, octaedro interior, medianas en sus 8 caras y cubo rojo central.',
    subtitle: '6 caras cuadradas · 12 palitos · Octaedro + Cubo 3er momento',
    faceShape: 'Cuadrado',
    faceCount: 6,
    edgeCount: 12,
    vertexCount: 8,
    vertexValence: 3,
    faceInteriorAngleDeg: 90,
    dihedralAngleDeg: 90,
    recommendedStickCm: 12,
    difficulty: 'Fácil',
    rigidityNote:
      'Las diagonales esquina a esquina estabilizan cada cara cuadrada sin necesidad de nudos intermedios.',
    jointAdvice: '3 palitos a 90° en cada esquina · 2 diagonales por cara.',
    threadPalette: { ...SOLID_THREAD_PALETTE },
    timeline: buildSolidTimelineSchedule({
      id: 'cubo',
      steps: CUBE.steps,
      faceCount: 6,
      faceThreadCount: CUBE.faceTensionThreads.length,
      dualEdgeCount: CUBE.dualEdges.length,
      dualFaceThreadCount: CUBE.dualFaceThreads.length,
      infiniteEdgeCount: CUBE.infiniteEdges.length,
      hasInfiniteDual: CUBE.hasInfiniteDual,
    }),
    ...CUBE,
  },
  octaedro: {
    id: 'octaedro',
    name: 'Octaedro',
    greekName: 'Octaedro regular (Aire)',
    dualId: 'cubo',
    dualName: 'Cubo (Hexaedro)',
    dualSummary:
      'Octaedro → Cubo → Octaedro (3er momento): medianas triangulares, cubo interior, diagonales cuadradas y octaedro rojo central.',
    subtitle: '8 caras triangulares · 12 palitos · Cubo + Octaedro 3er momento',
    faceShape: 'Triángulo equilátero',
    faceCount: 8,
    edgeCount: 12,
    vertexCount: 6,
    vertexValence: 4,
    faceInteriorAngleDeg: 60,
    dihedralAngleDeg: 109.47,
    recommendedStickCm: 14,
    difficulty: 'Intermedio',
    rigidityNote:
      'Armazón triangular indeformable que sostiene el cubo interior y el segundo octaedro en su centro.',
    jointAdvice: '4 palitos por nudo exterior · 3 medianas por triángulo.',
    threadPalette: { ...SOLID_THREAD_PALETTE },
    timeline: buildSolidTimelineSchedule({
      id: 'octaedro',
      steps: OCT.steps,
      faceCount: 8,
      faceThreadCount: OCT.faceTensionThreads.length,
      dualEdgeCount: OCT.dualEdges.length,
      dualFaceThreadCount: OCT.dualFaceThreads.length,
      infiniteEdgeCount: OCT.infiniteEdges.length,
      hasInfiniteDual: OCT.hasInfiniteDual,
    }),
    ...OCT,
  },
  dodecaedro: {
    id: 'dodecaedro',
    name: 'Dodecaedro',
    greekName: 'Dodecaedro regular (Universo)',
    dualId: 'icosaedro',
    dualName: 'Icosaedro regular',
    dualSummary:
      'Dualidad Dodecaedro ↔ Icosaedro: las 60 medianas pentagonales fijan 12 centros y 30 hilos rojos tejen el icosaedro inscrito.',
    subtitle: '12 caras pentagonales · 30 palitos · Dual: Icosaedro rojo (30 hilos)',
    faceShape: 'Pentágono regular',
    faceCount: 12,
    edgeCount: 30,
    vertexCount: 20,
    vertexValence: 3,
    faceInteriorAngleDeg: 108,
    dihedralAngleDeg: 116.57,
    recommendedStickCm: 9,
    difficulty: 'Avanzado',
    rigidityNote:
      'Las 5 medianas de cada pentágono triangulan y estabilizan las caras antes de tensar el icosaedro interior.',
    jointAdvice: '3 palitos a 108° por nudo · 5 medianas por pentágono.',
    threadPalette: { ...SOLID_THREAD_PALETTE },
    timeline: buildSolidTimelineSchedule({
      id: 'dodecaedro',
      steps: DODEC.steps,
      faceCount: 12,
      faceThreadCount: DODEC.faceTensionThreads.length,
      dualEdgeCount: DODEC.dualEdges.length,
      dualFaceThreadCount: DODEC.dualFaceThreads.length,
      infiniteEdgeCount: DODEC.infiniteEdges.length,
      hasInfiniteDual: DODEC.hasInfiniteDual,
    }),
    ...DODEC,
  },
  icosaedro: {
    id: 'icosaedro',
    name: 'Icosaedro',
    greekName: 'Icosaedro regular (Agua)',
    dualId: 'dodecaedro',
    dualName: 'Dodecaedro regular',
    dualSummary:
      'Dualidad Icosaedro ↔ Dodecaedro: las 60 medianas triangulares ubican los 20 vértices del dodecaedro interior de 30 hilos.',
    subtitle: '20 caras triangulares · 30 palitos · Dual: Dodecaedro (30 hilos)',
    faceShape: 'Triángulo equilátero',
    faceCount: 20,
    edgeCount: 30,
    vertexCount: 12,
    vertexValence: 5,
    faceInteriorAngleDeg: 60,
    dihedralAngleDeg: 138.19,
    recommendedStickCm: 10,
    difficulty: 'Avanzado',
    rigidityNote:
      'Armazón exterior sumamente rígido que sostiene las 60 medianas y el dodecaedro interno limpio.',
    jointAdvice: '5 palitos por nudo exterior · 3 medianas por triángulo.',
    threadPalette: { ...SOLID_THREAD_PALETTE },
    timeline: buildSolidTimelineSchedule({
      id: 'icosaedro',
      steps: ICOS.steps,
      faceCount: 20,
      faceThreadCount: ICOS.faceTensionThreads.length,
      dualEdgeCount: ICOS.dualEdges.length,
      dualFaceThreadCount: ICOS.dualFaceThreads.length,
      infiniteEdgeCount: ICOS.infiniteEdges.length,
      hasInfiniteDual: ICOS.hasInfiniteDual,
    }),
    ...ICOS,
  },
};

export const PLATONIC_SOLID_ORDER: PlatonicSolidId[] = [
  'tetraedro',
  'cubo',
  'octaedro',
  'dodecaedro',
  'icosaedro',
];

function easeOutCubic(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - u, 3);
}

function easeInOutQuad(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
}

interface TimelineWindows {
  outerEnd: number;
  faceStart: number;
  faceEnd: number;
  dualStart: number;
  dualEnd: number;
  dualFaceStart: number;
  dualFaceEnd: number;
  infStart: number;
  infEnd: number;
  restoreStart: number;
  restoreEnd: number;
}

function getTimelineWindows(
  hasInfiniteDual: boolean,
  timeline?: SolidTimelineSchedule,
): TimelineWindows {
  if (timeline) {
    return {
      outerEnd: timeline.outerEndU,
      faceStart: timeline.face.startU,
      faceEnd: timeline.face.endU,
      dualStart: timeline.dual.startU,
      dualEnd: timeline.dual.endU,
      dualFaceStart: timeline.dualFace.startU,
      dualFaceEnd: timeline.dualFace.endU,
      infStart: timeline.infinite.startU,
      infEnd: timeline.infinite.endU,
      restoreStart: timeline.restoreStartU,
      restoreEnd: timeline.restoreEndU,
    };
  }
  if (hasInfiniteDual) {
    return {
      outerEnd: 0.16,
      faceStart: 0.18,
      faceEnd: 0.43,
      dualStart: 0.45,
      dualEnd: 0.64,
      dualFaceStart: 0.66,
      dualFaceEnd: 0.81,
      infStart: 0.83,
      infEnd: 0.925,
      restoreStart: 0.945,
      restoreEnd: 0.985,
    };
  }
  return {
    outerEnd: 0.21,
    faceStart: 0.235,
    faceEnd: 0.62,
    dualStart: 0.645,
    dualEnd: 0.915,
    dualFaceStart: 0.915,
    dualFaceEnd: 0.915,
    infStart: 0.915,
    infEnd: 0.915,
    restoreStart: 0.94,
    restoreEnd: 0.985,
  };
}

function computeThreadSubPhase(rawP: number): {
  subPhase: ThreadSubPhase;
  subPhaseLabel: string;
  pExtend: number;
  tension: number;
} {
  // 4 explicit learning sub-phases per single thread:
  // 0.00..0.20 -> Origin knot lock
  // 0.20..0.62 -> Slow pass along path & through centroid
  // 0.62..0.82 -> Tie-off & tension pull until straight
  // 0.82..1.00 -> Assimilation pause before moving to the next thread
  if (rawP < 0.2) {
    return {
      subPhase: 'origin',
      subPhaseLabel: '1/4 · Fija el inicio',
      pExtend: 0.02,
      tension: 0,
    };
  }
  if (rawP < 0.62) {
    const t = easeInOutQuad((rawP - 0.2) / 0.42);
    return {
      subPhase: 'introduce',
      subPhaseLabel: '2/4 · Pasa el hilo por su recorrido',
      pExtend: 0.02 + 0.98 * t,
      tension: 0.2 * t,
    };
  }
  if (rawP < 0.82) {
    const t = easeOutCubic((rawP - 0.62) / 0.2);
    return {
      subPhase: 'tie',
      subPhaseLabel: '3/4 · Amarra y tensa hasta quedar recto',
      pExtend: 1,
      tension: 0.2 + 0.8 * t,
    };
  }
  return {
    subPhase: 'pause',
    subPhaseLabel: '4/4 · Pausa para observar el amarre',
    pExtend: 1,
    tension: 1,
  };
}

/**
 * Progressively fades obstructing outer sticks & previously placed threads as thread
 * density increases (both within the same phase and across deeper interior phases),
 * then smoothly restores full 100% opacity when the finished figure is revealed.
 */
export interface PhaseVisibility {
  sticks: number;
  joints: number;
  midKnots: number;
  face: number;
  dual: number;
  dualKnots: number;
  dualFace: number;
  infinite: number;
  infiniteKnots: number;
}

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function smoothstep01(t: number): number {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
}

/**
 * Baseline visibility per construction tier.
 *
 * Rules:
 * - Exterior threads & sticks never go below ~0.40 / ~0.50: the structure and the
 *   exact position of the new thread stay readable at every moment.
 * - The tier currently being woven stays essentially at full strength.
 * - Deeper interior tiers only recede slightly, because they are the focal point.
 * - Everything returns smoothly to 1 during the final restoration.
 */
export function computePhaseVisibility(
  progress01: number,
  hasInfiniteDual: boolean,
  faceAccumulationRatio = 0,
  dualAccumulationRatio = 0,
  dualFaceAccumulationRatio = 0,
  timeline?: SolidTimelineSchedule,
): PhaseVisibility {
  const u = clamp01(progress01);
  const w = getTimelineWindows(hasInfiniteDual, timeline);
  const faceAcc = clamp01(faceAccumulationRatio);
  const dualAcc = clamp01(dualAccumulationRatio);
  const dualFaceAcc = clamp01(dualFaceAccumulationRatio);

  // Restore weight ramps smoothly 0 -> 1 during the final reveal
  const restore = smoothstep01(
    (u - w.restoreStart) / Math.max(1e-5, w.restoreEnd - w.restoreStart),
  );

  // 0 -> 1 while the work moves from the outer webs into the first interior solid
  const interior = smoothstep01(
    (u - w.faceEnd) /
      Math.max(1e-5, Math.min(w.dualStart + 0.02, w.dualEnd) - w.faceEnd),
  );
  // 0 -> 1 while the work moves from Dual 1 into its inner web / 3rd moment
  const deep = hasInfiniteDual
    ? smoothstep01(
        (u - w.dualEnd) /
          Math.max(
            1e-5,
            Math.min(w.dualFaceStart + 0.02, w.dualFaceEnd) - w.dualEnd,
          ),
      )
    : 0;
  // 0 -> 1 while the 3rd-moment web itself is being woven
  const infAcc =
    w.infEnd > w.infStart
      ? clamp01((u - w.infStart) / (w.infEnd - w.infStart))
      : 0;
  // 0 -> 1 while the work moves from the dual web into the 3rd moment
  const last = hasInfiniteDual
    ? smoothstep01(
        (u - w.dualFaceEnd) /
          Math.max(
            1e-5,
            Math.min(w.infStart + 0.02, w.infEnd) - w.dualFaceEnd,
          ),
      )
    : 0;
  // A family steps back soon after its own phase begins, so the single thread
  // being placed always dominates its already-finished neighbours.
  const near = (ratio: number) => smoothstep01(ratio * 8);

  const withRestore = (value: number) => clamp01(value + (1 - value) * restore);

  return {
    sticks: withRestore(
      1 - 0.34 * faceAcc * (1 - interior) - 0.38 * interior - 0.02 * last,
    ),
    joints: withRestore(1 - 0.1 * interior - 0.04 * last),
    midKnots: withRestore(1 - 0.18 * interior - 0.06 * last),
    face: withRestore(
      1 - 0.42 * near(faceAcc) * (1 - interior) - 0.66 * interior - 0.05 * last,
    ),
    dual: withRestore(1 - 0.42 * near(dualAcc) - 0.3 * deep),
    dualKnots: withRestore(1 - 0.06 * dualAcc - 0.1 * deep),
    dualFace: withRestore(1 - 0.42 * near(dualFaceAcc) - 0.3 * last),
    infinite: withRestore(1 - 0.42 * near(infAcc)),
    infiniteKnots: withRestore(1 - 0.1 * near(infAcc)),
  };
}

/**
 * Opacity of a thread that has already been fully placed.
 *
 * The thread keeps 100% opacity for `holdSec` after its slot ends (so the tie-off
 * is clearly seen), then eases down to its tier baseline over `fadeSec`.
 * A thread that is still being placed is always reported as 1 by the caller.
 */
export function computeSettledThreadOpacity(
  progress01: number,
  slotEndU: number,
  familyTarget: number,
  totalSec: number,
): number {
  const u = clamp01(progress01);
  const safeTotal = Math.max(1, totalSec);
  const holdU = Math.min(0.02, 0.4 / safeTotal);
  const fadeU = Math.min(0.06, 1.8 / safeTotal);
  const t = smoothstep01((u - (slotEndU + holdU)) / Math.max(1e-5, fadeU));
  return 1 - (1 - clamp01(familyTarget)) * t;
}

/**
 * Progressively recedes obstructing outer sticks & previously placed threads as
 * the work moves deeper inside the figure, then smoothly restores full opacity
 * when the finished figure is revealed. Never hides anything completely.
 */
export function computeProgressiveOuterOpacity(
  progress01: number,
  enabled = true,
  hasInfiniteDual = true,
  faceAccumulationRatio = 0,
  dualAccumulationRatio = 0,
  dualFaceAccumulationRatio = 0,
  timeline?: SolidTimelineSchedule,
): OuterFadeState {
  if (!enabled) {
    return {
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
  }

  const vis = computePhaseVisibility(
    progress01,
    hasInfiniteDual,
    faceAccumulationRatio,
    dualAccumulationRatio,
    dualFaceAccumulationRatio,
    timeline,
  );

  return {
    outerStickOpacity: Number(vis.sticks.toFixed(3)),
    jointOpacity: Number(vis.joints.toFixed(3)),
    faceThreadOpacity: Number(vis.face.toFixed(3)),
    midKnotOpacity: Number(vis.midKnots.toFixed(3)),
    dualThreadOpacity: Number(vis.dual.toFixed(3)),
    dualKnotOpacity: Number(vis.dualKnots.toFixed(3)),
    dualFaceThreadOpacity: Number(vis.dualFace.toFixed(3)),
    infiniteThreadOpacity: vis.infinite,
    infiniteKnotOpacity: vis.infiniteKnots,
  };
}

/**
 * Opacity + colour tint of a single thread at the current timeline position.
 * A thread that is still being laid down is ALWAYS fully opaque: the easing to
 * its family baseline can only begin once its slot has completely finished.
 */
function threadOpacityAndTint(
  u: number,
  rawP: number,
  slotEndU: number,
  familyTarget: number,
  totalSec: number,
): { opacity: number; tint: number } {
  if (rawP > 0 && rawP < 1) {
    return {
      opacity: 1,
      // While the thread settles into its final tension it cools from the bright
      // "being placed" colour to its resting colour, with no hue jump at hand-off.
      tint: smoothstep01((rawP - 0.82) / 0.18),
    };
  }
  return {
    opacity: computeSettledThreadOpacity(u, slotEndU, familyTarget, totalSec),
    tint: 1,
  };
}

/**
 * Evaluates exact 3D coordinates, sequential outer stick trajectories (zero overlap),
 * 1-by-1 face-web chords, Dual 1, and authentic Dual 1 web + Dual 2 (Cubo & Octaedro only).
 */
export function computeSolidAnimationState(
  solid: PlatonicSolidSpec,
  stickLengthCm: number,
  progress01: number,
  explodeFactor = 0,
): SolidAnimationState {
  const u = Math.max(0, Math.min(1, progress01));
  const tl = solid.timeline;
  const w = getTimelineWindows(solid.hasInfiniteDual, tl);

  // Phase accumulation ratios drive both the family baselines and the per-thread
  // settle targets, so they are resolved before any thread is evaluated.
  const faceAccum =
    w.faceEnd > w.faceStart
      ? clamp01((u - w.faceStart) / (w.faceEnd - w.faceStart))
      : 0;
  const dualAccum =
    w.dualEnd > w.dualStart
      ? clamp01((u - w.dualStart) / (w.dualEnd - w.dualStart))
      : 0;
  const dualFaceAccum =
    solid.hasInfiniteDual && w.dualFaceEnd > w.dualFaceStart
      ? clamp01((u - w.dualFaceStart) / (w.dualFaceEnd - w.dualFaceStart))
      : 0;
  const visibility = computePhaseVisibility(
    u,
    solid.hasInfiniteDual,
    faceAccum,
    dualAccum,
    dualFaceAccum,
    tl,
  );

  const scaledVerts: Vec3[] = solid.unitVertices.map((v) => [
    v[0] * stickLengthCm,
    v[1] * stickLengthCm,
    v[2] * stickLengthCm,
  ]);
  const scaledDualVerts: Vec3[] = solid.dualVertices.map((v) => [
    v[0] * stickLengthCm,
    v[1] * stickLengthCm,
    v[2] * stickLengthCm,
  ]);
  const scaledInfVerts: Vec3[] = solid.infiniteVertices.map((v) => [
    v[0] * stickLengthCm,
    v[1] * stickLengthCm,
    v[2] * stickLengthCm,
  ]);

  const center = centroid3(scaledVerts);
  const radialExplode = explodeFactor * stickLengthCm * 0.42;

  const outwardNormalOf = (pt: Vec3): Vec3 => {
    const d = sub3(pt, center);
    const len = Math.hypot(d[0], d[1], d[2]);
    return len > 1e-4 ? [d[0] / len, d[1] / len, d[2] / len] : [0, 0, 1];
  };

  // Phase 1: Outer sticks & vertex joints (STRICTLY 1 stick at a time with inter-step pauses)
  const totalEdges = solid.edges.length;
  const sticks: AnimatedStickState[] = [];
  let activeStepIndex = 0;
  let placedStickCount = 0;
  let activeStickFocus: ActiveFocusInfo | undefined;

  const vertexMaxScale = new Array<number>(scaledVerts.length).fill(0);
  const vertexAppearStep = new Array<number>(scaledVerts.length).fill(0);
  const vertexActive = new Array<boolean>(scaledVerts.length).fill(false);

  for (let i = 0; i < totalEdges; i++) {
    const edge = solid.edges[i];
    const slot = tl.stickSlots[i];
    const slotSpan = Math.max(1e-5, slot.endU - slot.startU);
    const rawSlot = Math.max(0, Math.min(1, (u - slot.startU) / slotSpan));
    // First 76% moves/seats the stick; last 24% holds briefly so each stick placement is clear
    const motionRaw = Math.max(0, Math.min(1, rawSlot / 0.76));
    const localProgress = easeOutCubic(motionRaw);
    const stepIdx = slot.stepIndex;

    if (rawSlot > 0) {
      activeStepIndex = Math.max(activeStepIndex, stepIdx);
    }
    if (rawSlot >= 0.76) {
      placedStickCount++;
    }

    const baseA = scaledVerts[edge.from];
    const baseB = scaledVerts[edge.to];
    const mid: Vec3 = [
      (baseA[0] + baseB[0]) * 0.5,
      (baseA[1] + baseB[1]) * 0.5,
      (baseA[2] + baseB[2]) * 0.5,
    ];
    const outDir = outwardNormalOf(mid);
    const flyOffset = (1 - localProgress) * stickLengthCm * 0.45;
    const totalOffset = radialExplode + flyOffset;

    const targetFrom: Vec3 = [
      baseA[0] + outDir[0] * radialExplode,
      baseA[1] + outDir[1] * radialExplode,
      baseA[2] + outDir[2] * radialExplode,
    ];
    const targetTo: Vec3 = [
      baseB[0] + outDir[0] * radialExplode,
      baseB[1] + outDir[1] * radialExplode,
      baseB[2] + outDir[2] * radialExplode,
    ];

    const lengthScale = rawSlot <= 0.001 ? 0.001 : 0.35 + 0.65 * localProgress;
    const animMid: Vec3 = [
      mid[0] + outDir[0] * totalOffset,
      mid[1] + (outDir[1] + 0.2) * totalOffset,
      mid[2] + outDir[2] * totalOffset,
    ];
    const halfDir: Vec3 = [
      (baseB[0] - baseA[0]) * 0.5 * lengthScale,
      (baseB[1] - baseA[1]) * 0.5 * lengthScale,
      (baseB[2] - baseA[2]) * 0.5 * lengthScale,
    ];

    const from: Vec3 = [
      animMid[0] - halfDir[0],
      animMid[1] - halfDir[1],
      animMid[2] - halfDir[2],
    ];
    const to: Vec3 = [
      animMid[0] + halfDir[0],
      animMid[1] + halfDir[1],
      animMid[2] + halfDir[2],
    ];

    const isActive = rawSlot > 0 && rawSlot < 1;
    if (isActive) {
      activeStickFocus = {
        point: animMid,
        originPoint: targetFrom,
        targetPoint: targetTo,
        outwardNormal: outDir,
        phase: 'outer',
        isMacroTieOff: rawSlot > 0.68,
      };
    }

    sticks.push({
      id: edge.id,
      from,
      to,
      targetFrom,
      targetTo,
      progress: motionRaw,
      isActive,
      stepIndex: stepIdx,
    });

    const jointP = Math.max(0, Math.min(1, (motionRaw - 0.14) / 0.62));
    const jScale = easeOutCubic(jointP);
    if (jScale > vertexMaxScale[edge.from]) {
      vertexMaxScale[edge.from] = jScale;
      vertexAppearStep[edge.from] = stepIdx;
    }
    if (jScale > vertexMaxScale[edge.to]) {
      vertexMaxScale[edge.to] = jScale;
      vertexAppearStep[edge.to] = stepIdx;
    }
    if (isActive) {
      vertexActive[edge.from] = true;
      vertexActive[edge.to] = true;
    }
  }

  const joints: AnimatedJointState[] = scaledVerts.map((pos, id) => {
    const outVec = outwardNormalOf(pos);
    return {
      id,
      position: [
        pos[0] + outVec[0] * radialExplode,
        pos[1] + outVec[1] * radialExplode,
        pos[2] + outVec[2] * radialExplode,
      ],
      scale: vertexMaxScale[id],
      isActive: vertexActive[id],
      appearStep: vertexAppearStep[id],
    };
  });

  const explodeOuterPoint = (ptUnit: Vec3): Vec3 => {
    const p: Vec3 = [
      ptUnit[0] * stickLengthCm,
      ptUnit[1] * stickLengthCm,
      ptUnit[2] * stickLengthCm,
    ];
    const outVec = outwardNormalOf(p);
    return [
      p[0] + outVec[0] * radialExplode,
      p[1] + outVec[1] * radialExplode,
      p[2] + outVec[2] * radialExplode,
    ];
  };

  const dualKnotPos = scaledDualVerts.map((pos) => {
    const outVec = outwardNormalOf(pos);
    return [
      pos[0] + outVec[0] * radialExplode * 0.55,
      pos[1] + outVec[1] * radialExplode * 0.55,
      pos[2] + outVec[2] * radialExplode * 0.55,
    ] as Vec3;
  });

  const infKnotPos = scaledInfVerts.map((pos) => {
    const outVec = outwardNormalOf(pos);
    return [
      pos[0] + outVec[0] * radialExplode * 0.28,
      pos[1] + outVec[1] * radialExplode * 0.28,
      pos[2] + outVec[2] * radialExplode * 0.28,
    ] as Vec3;
  });

  // Phase 2: Outer face threads (1 chord at a time with 4 explicit sub-phases + per-face breaths)
  const faceThreadStep = solid.steps.find((s) => s.phase === 'face_threads');
  const dualThreadStep = solid.steps.find((s) => s.phase === 'dual_threads');
  const dualFaceStep = solid.steps.find((s) => s.phase === 'dual_face_threads');
  const infiniteStep = solid.steps.find((s) => s.phase === 'infinite_dual');

  const faceThreads: AnimatedThreadState[] = [];
  const midKnotMaxScale = new Array<number>(solid.edges.length).fill(0);
  const midKnotActive = new Array<boolean>(solid.edges.length).fill(false);
  const knotMaxScale = new Array<number>(scaledDualVerts.length).fill(0);
  const knotActive = new Array<boolean>(scaledDualVerts.length).fill(false);

  const totalFaceThreads = solid.faceTensionThreads.length;
  let placedFaceThreadCount = 0;

  if (u >= w.faceStart && faceThreadStep) {
    activeStepIndex = faceThreadStep.index;
  }

  for (let i = 0; i < totalFaceThreads; i++) {
    const ft = solid.faceTensionThreads[i];
    const slot = tl.faceSlots[i];
    const slotSpan = Math.max(1e-5, slot.endU - slot.startU);
    const rawP = Math.max(0, Math.min(1, (u - slot.startU) / slotSpan));
    const { subPhase, pExtend, tension } = computeThreadSubPhase(rawP);

    if (rawP >= 0.82) placedFaceThreadCount++;

    const a = explodeOuterPoint(ft.fromUnit);
    const b = explodeOuterPoint(ft.toUnit);
    const tip: Vec3 = [
      a[0] + (b[0] - a[0]) * pExtend,
      a[1] + (b[1] - a[1]) * pExtend,
      a[2] + (b[2] - a[2]) * pExtend,
    ];
    const segLen = dist3(a, tip);
    const sagDepth =
      rawP > 0.01 ? (1 - tension) * Math.min(0.42, segLen * 0.055) : 0;
    const isActive = rawP > 0 && rawP < 1;
    const { opacity, tint } = threadOpacityAndTint(
      u,
      rawP,
      slot.endU,
      visibility.face,
      tl.totalSec,
    );

    faceThreads.push({
      id: ft.id,
      from: a,
      to: tip,
      progress: rawP,
      tension,
      sagDepth,
      isActive,
      subPhase,
      opacity,
      tint,
    });

    if (isActive) {
      if (ft.vertexIndexFrom !== undefined && joints[ft.vertexIndexFrom]) {
        joints[ft.vertexIndexFrom].isActive = true;
      }
      if (ft.vertexIndexTo !== undefined && joints[ft.vertexIndexTo]) {
        joints[ft.vertexIndexTo].isActive = true;
      }
    }

    if (ft.edgeMidpointIndexFrom !== undefined) {
      const mkScale = easeOutCubic(Math.min(1, rawP / 0.22));
      if (mkScale > midKnotMaxScale[ft.edgeMidpointIndexFrom]) {
        midKnotMaxScale[ft.edgeMidpointIndexFrom] = mkScale;
      }
      if (isActive) {
        midKnotActive[ft.edgeMidpointIndexFrom] = true;
      }
    }
    if (ft.edgeMidpointIndexTo !== undefined) {
      const mkScale = easeOutCubic(
        Math.max(0, Math.min(1, (rawP - 0.58) / 0.18)),
      );
      if (mkScale > midKnotMaxScale[ft.edgeMidpointIndexTo]) {
        midKnotMaxScale[ft.edgeMidpointIndexTo] = mkScale;
      }
      if (isActive) {
        midKnotActive[ft.edgeMidpointIndexTo] = true;
      }
    }

    const kScale = easeOutCubic(
      Math.max(
        0,
        Math.min(
          1,
          (pExtend - ft.centroidU * 0.82) /
            Math.max(0.08, 1 - ft.centroidU * 0.82),
        ),
      ),
    );
    if (kScale > knotMaxScale[ft.dualVertex]) {
      knotMaxScale[ft.dualVertex] = kScale;
    }
    if (isActive) {
      knotActive[ft.dualVertex] = true;
    }
  }

  const midKnots: AnimatedDualKnotState[] = solid.edges.map((edge, id) => {
    const va = joints[edge.from].position;
    const vb = joints[edge.to].position;
    return {
      id,
      position: [
        (va[0] + vb[0]) * 0.5,
        (va[1] + vb[1]) * 0.5,
        (va[2] + vb[2]) * 0.5,
      ],
      scale: midKnotMaxScale[id],
      isActive: midKnotActive[id],
    };
  });

  // Phase 3: Dual 1 threads connecting adjacent outer face centroids (1 at a time)
  const dualThreads: AnimatedThreadState[] = [];
  const totalDualEdges = solid.dualEdges.length;
  let placedDualThreadCount = 0;

  if (u >= w.dualStart && dualThreadStep) {
    activeStepIndex = dualThreadStep.index;
  }

  for (let i = 0; i < totalDualEdges; i++) {
    const de = solid.dualEdges[i];
    const slot = tl.dualSlots[i];
    const slotSpan = Math.max(1e-5, slot.endU - slot.startU);
    const rawP = Math.max(0, Math.min(1, (u - slot.startU) / slotSpan));
    const { subPhase, pExtend, tension } = computeThreadSubPhase(rawP);

    if (rawP >= 0.82) placedDualThreadCount++;

    const a = dualKnotPos[de.from];
    const b = dualKnotPos[de.to];
    const tip: Vec3 = [
      a[0] + (b[0] - a[0]) * pExtend,
      a[1] + (b[1] - a[1]) * pExtend,
      a[2] + (b[2] - a[2]) * pExtend,
    ];
    const segLen = dist3(a, tip);
    const sagDepth =
      rawP > 0.01 ? (1 - tension) * Math.min(0.45, segLen * 0.07) : 0;
    const isActive = rawP > 0 && rawP < 1;
    const { opacity, tint } = threadOpacityAndTint(
      u,
      rawP,
      slot.endU,
      visibility.dual,
      tl.totalSec,
    );

    dualThreads.push({
      id: de.id,
      from: a,
      to: tip,
      progress: rawP,
      tension,
      sagDepth,
      isActive,
      subPhase,
      opacity,
      tint,
    });

    if (isActive) {
      knotActive[de.from] = true;
      knotActive[de.to] = true;
    }
  }

  // Phase 4 (Cubo & Octaedro only): Face-web inside Dual 1 locating D centroids
  const dualFaceThreads: AnimatedThreadState[] = [];
  const dualMidKnotMaxScale = new Array<number>(solid.dualEdges.length).fill(0);
  const dualMidKnotActive = new Array<boolean>(solid.dualEdges.length).fill(
    false,
  );
  const infKnotScale = new Array<number>(scaledInfVerts.length).fill(0);
  const infKnotActive = new Array<boolean>(scaledInfVerts.length).fill(false);
  let placedDualFaceThreadCount = 0;

  if (solid.hasInfiniteDual) {
    if (u >= w.dualFaceStart && dualFaceStep) {
      activeStepIndex = dualFaceStep.index;
    }

    const totalDualFace = solid.dualFaceThreads.length;
    for (let i = 0; i < totalDualFace; i++) {
      const df = solid.dualFaceThreads[i];
      const slot = tl.dualFaceSlots[i];
      const slotSpan = Math.max(1e-5, slot.endU - slot.startU);
      const rawP = Math.max(0, Math.min(1, (u - slot.startU) / slotSpan));
      const { subPhase, pExtend, tension } = computeThreadSubPhase(rawP);

      if (rawP >= 0.82) placedDualFaceThreadCount++;

      const outA = outwardNormalOf([
        df.fromUnit[0] * stickLengthCm,
        df.fromUnit[1] * stickLengthCm,
        df.fromUnit[2] * stickLengthCm,
      ]);
      const aPos: Vec3 = [
        df.fromUnit[0] * stickLengthCm + outA[0] * radialExplode * 0.55,
        df.fromUnit[1] * stickLengthCm + outA[1] * radialExplode * 0.55,
        df.fromUnit[2] * stickLengthCm + outA[2] * radialExplode * 0.55,
      ];

      let bPos: Vec3;
      if (
        df.edgeMidpointIndexTo !== undefined &&
        solid.dualEdges[df.edgeMidpointIndexTo]
      ) {
        const de = solid.dualEdges[df.edgeMidpointIndexTo];
        const da = dualKnotPos[de.from];
        const db = dualKnotPos[de.to];
        bPos = [
          (da[0] + db[0]) * 0.5,
          (da[1] + db[1]) * 0.5,
          (da[2] + db[2]) * 0.5,
        ];
      } else {
        const outB = outwardNormalOf([
          df.toUnit[0] * stickLengthCm,
          df.toUnit[1] * stickLengthCm,
          df.toUnit[2] * stickLengthCm,
        ]);
        bPos = [
          df.toUnit[0] * stickLengthCm + outB[0] * radialExplode * 0.55,
          df.toUnit[1] * stickLengthCm + outB[1] * radialExplode * 0.55,
          df.toUnit[2] * stickLengthCm + outB[2] * radialExplode * 0.55,
        ];
      }

      const tip: Vec3 = [
        aPos[0] + (bPos[0] - aPos[0]) * pExtend,
        aPos[1] + (bPos[1] - aPos[1]) * pExtend,
        aPos[2] + (bPos[2] - aPos[2]) * pExtend,
      ];
      const segLen = dist3(aPos, tip);
      const sagDepth =
        rawP > 0.01 ? (1 - tension) * Math.min(0.28, segLen * 0.06) : 0;
      const isActive = rawP > 0 && rawP < 1;
      const { opacity, tint } = threadOpacityAndTint(
        u,
        rawP,
        slot.endU,
        visibility.dualFace,
        tl.totalSec,
      );

      dualFaceThreads.push({
        id: df.id,
        from: aPos,
        to: tip,
        progress: rawP,
        tension,
        sagDepth,
        isActive,
        subPhase,
        opacity,
        tint,
      });

      if (isActive && df.vertexIndexFrom !== undefined) {
        knotActive[df.vertexIndexFrom] = true;
      }
      if (isActive && df.vertexIndexTo !== undefined) {
        knotActive[df.vertexIndexTo] = true;
      }
      if (df.edgeMidpointIndexTo !== undefined) {
        const mkScale = easeOutCubic(
          Math.max(0, Math.min(1, (rawP - 0.58) / 0.18)),
        );
        if (mkScale > dualMidKnotMaxScale[df.edgeMidpointIndexTo]) {
          dualMidKnotMaxScale[df.edgeMidpointIndexTo] = mkScale;
        }
        if (isActive) {
          dualMidKnotActive[df.edgeMidpointIndexTo] = true;
        }
      }

      const kScale = easeOutCubic(
        Math.max(
          0,
          Math.min(
            1,
            (pExtend - df.centroidU * 0.82) /
              Math.max(0.08, 1 - df.centroidU * 0.82),
          ),
        ),
      );
      if (kScale > infKnotScale[df.dualVertex]) {
        infKnotScale[df.dualVertex] = kScale;
      }
      if (isActive) {
        infKnotActive[df.dualVertex] = true;
      }
    }
  }

  const dualMidKnots: AnimatedDualKnotState[] = solid.dualEdges.map((de, id) => {
    const va = dualKnotPos[de.from];
    const vb = dualKnotPos[de.to];
    return {
      id,
      position: [
        (va[0] + vb[0]) * 0.5,
        (va[1] + vb[1]) * 0.5,
        (va[2] + vb[2]) * 0.5,
      ],
      scale: dualMidKnotMaxScale[id],
      isActive: dualMidKnotActive[id],
    };
  });

  // Phase 5 (Cubo & Octaedro only): 3rd Moment ("Infinito") Dual 2 edges (1 at a time)
  const infiniteThreads: AnimatedThreadState[] = [];
  let placedInfiniteThreadCount = 0;

  if (solid.hasInfiniteDual) {
    if (u >= w.infStart && infiniteStep) {
      activeStepIndex = infiniteStep.index;
    }

    const totalInfEdges = solid.infiniteEdges.length;
    for (let i = 0; i < totalInfEdges; i++) {
      const ie = solid.infiniteEdges[i];
      const slot = tl.infiniteSlots[i];
      const slotSpan = Math.max(1e-5, slot.endU - slot.startU);
      const rawP = Math.max(0, Math.min(1, (u - slot.startU) / slotSpan));
      const { subPhase, pExtend, tension } = computeThreadSubPhase(rawP);
      if (rawP >= 0.82) placedInfiniteThreadCount++;

      const a = infKnotPos[ie.from];
      const b = infKnotPos[ie.to];
      const tip: Vec3 = [
        a[0] + (b[0] - a[0]) * pExtend,
        a[1] + (b[1] - a[1]) * pExtend,
        a[2] + (b[2] - a[2]) * pExtend,
      ];
      const segLen = dist3(a, tip);
      const sagDepth =
        rawP > 0.01 ? (1 - tension) * Math.min(0.24, segLen * 0.06) : 0;
      const isActive = rawP > 0 && rawP < 1;
      const { opacity, tint } = threadOpacityAndTint(
        u,
        rawP,
        slot.endU,
        visibility.infinite,
        tl.totalSec,
      );

      infiniteThreads.push({
        id: ie.id,
        from: a,
        to: tip,
        progress: rawP,
        tension,
        sagDepth,
        isActive,
        subPhase,
        opacity,
        tint,
      });

      if (isActive) {
        infKnotActive[ie.from] = true;
        infKnotActive[ie.to] = true;
      }
    }
  }

  if (u >= w.restoreStart) {
    activeStepIndex = solid.steps.length - 1;
  }

  const dualKnots: AnimatedDualKnotState[] = dualKnotPos.map((position, id) => ({
    id,
    position,
    scale: knotMaxScale[id],
    isActive: knotActive[id],
  }));

  const infiniteKnots: AnimatedDualKnotState[] = infKnotPos.map(
    (position, id) => ({
      id,
      position,
      scale: infKnotScale[id],
      isActive: infKnotActive[id],
    }),
  );

  const placedJointCount = joints.filter((j) => j.scale >= 0.95).length;

  const outerFade: OuterFadeState = {
    outerStickOpacity: Number(visibility.sticks.toFixed(3)),
    jointOpacity: Number(visibility.joints.toFixed(3)),
    faceThreadOpacity: Number(visibility.face.toFixed(3)),
    midKnotOpacity: Number(visibility.midKnots.toFixed(3)),
    dualThreadOpacity: Number(visibility.dual.toFixed(3)),
    dualKnotOpacity: Number(visibility.dualKnots.toFixed(3)),
    dualFaceThreadOpacity: Number(visibility.dualFace.toFixed(3)),
    infiniteThreadOpacity: visibility.infinite,
    infiniteKnotOpacity: visibility.infiniteKnots,
  };

  // Determine single active thread path & camera focus
  let activeThreadPath: ActiveThreadPathInfo | undefined;
  let activeFocus: ActiveFocusInfo | undefined = activeStickFocus;

  const activeInfIdx = infiniteThreads.findIndex((t) => t.isActive);
  const activeDualFaceIdx = dualFaceThreads.findIndex((t) => t.isActive);
  const activeDualIdx = dualThreads.findIndex((t) => t.isActive);
  const activeFaceIdx = faceThreads.findIndex((t) => t.isActive);

  if (activeInfIdx >= 0) {
    const ie = solid.infiniteEdges[activeInfIdx];
    const th = infiniteThreads[activeInfIdx];
    const { subPhaseLabel } = computeThreadSubPhase(th.progress);
    const a = infKnotPos[ie.from];
    const b = infKnotPos[ie.to];
    const mid: Vec3 = [
      (a[0] + b[0]) * 0.5,
      (a[1] + b[1]) * 0.5,
      (a[2] + b[2]) * 0.5,
    ];
    const normal = outwardNormalOf(mid);
    activeThreadPath = {
      phase: 'infinite_dual',
      subPhase: th.subPhase,
      subPhaseLabel,
      from: a,
      to: b,
      tip: th.to,
      outwardNormal: normal,
      fromLabel: `D${ie.from + 1}`,
      toLabel: `D${ie.to + 1}`,
      lengthCm: Number((solid.infiniteEdgeRatio * stickLengthCm).toFixed(1)),
      progress: th.progress,
      tint: th.tint,
    };
    activeFocus = {
      point:
        th.subPhase === 'origin'
          ? a
          : th.subPhase === 'tie' || th.subPhase === 'pause'
            ? b
            : mid,
      originPoint: a,
      targetPoint: b,
      outwardNormal: normal,
      phase: 'infinite_dual',
      subPhase: th.subPhase,
      isMacroTieOff: th.subPhase === 'tie' || th.subPhase === 'origin',
    };
  } else if (activeDualFaceIdx >= 0) {
    const df = solid.dualFaceThreads[activeDualFaceIdx];
    const th = dualFaceThreads[activeDualFaceIdx];
    const { subPhaseLabel } = computeThreadSubPhase(th.progress);
    let targetB: Vec3;
    if (
      df.edgeMidpointIndexTo !== undefined &&
      solid.dualEdges[df.edgeMidpointIndexTo]
    ) {
      const de = solid.dualEdges[df.edgeMidpointIndexTo];
      targetB = [
        (dualKnotPos[de.from][0] + dualKnotPos[de.to][0]) * 0.5,
        (dualKnotPos[de.from][1] + dualKnotPos[de.to][1]) * 0.5,
        (dualKnotPos[de.from][2] + dualKnotPos[de.to][2]) * 0.5,
      ];
    } else {
      const outB = outwardNormalOf([
        df.toUnit[0] * stickLengthCm,
        df.toUnit[1] * stickLengthCm,
        df.toUnit[2] * stickLengthCm,
      ]);
      targetB = [
        df.toUnit[0] * stickLengthCm + outB[0] * radialExplode * 0.55,
        df.toUnit[1] * stickLengthCm + outB[1] * radialExplode * 0.55,
        df.toUnit[2] * stickLengthCm + outB[2] * radialExplode * 0.55,
      ];
    }
    const cPos = infKnotPos[df.dualVertex];
    const normal = outwardNormalOf(cPos);
    activeThreadPath = {
      phase: 'dual_face_threads',
      subPhase: th.subPhase,
      subPhaseLabel,
      from: th.from,
      passThrough: cPos,
      to: targetB,
      tip: th.to,
      outwardNormal: normal,
      fromLabel: df.fromLabel,
      passThroughLabel: `Centroide D${df.dualVertex + 1}`,
      toLabel: df.toLabel,
      lengthCm: Number((df.chordRatio * stickLengthCm).toFixed(1)),
      progress: th.progress,
      tint: th.tint,
    };
    activeFocus = {
      point:
        th.subPhase === 'origin'
          ? th.from
          : th.subPhase === 'tie'
            ? targetB
            : cPos,
      originPoint: th.from,
      targetPoint: targetB,
      outwardNormal: normal,
      phase: 'dual_face_threads',
      subPhase: th.subPhase,
      isMacroTieOff: th.subPhase === 'tie' || th.subPhase === 'origin',
    };
  } else if (activeDualIdx >= 0) {
    const de = solid.dualEdges[activeDualIdx];
    const th = dualThreads[activeDualIdx];
    const { subPhaseLabel } = computeThreadSubPhase(th.progress);
    const a = dualKnotPos[de.from];
    const b = dualKnotPos[de.to];
    const mid: Vec3 = [
      (a[0] + b[0]) * 0.5,
      (a[1] + b[1]) * 0.5,
      (a[2] + b[2]) * 0.5,
    ];
    const normal = outwardNormalOf(mid);
    activeThreadPath = {
      phase: 'dual_threads',
      subPhase: th.subPhase,
      subPhaseLabel,
      from: a,
      to: b,
      tip: th.to,
      outwardNormal: normal,
      fromLabel: `C${de.from + 1}`,
      toLabel: `C${de.to + 1}`,
      lengthCm: Number((solid.dualEdgeRatio * stickLengthCm).toFixed(1)),
      progress: th.progress,
      tint: th.tint,
    };
    activeFocus = {
      point:
        th.subPhase === 'origin'
          ? a
          : th.subPhase === 'tie' || th.subPhase === 'pause'
            ? b
            : mid,
      originPoint: a,
      targetPoint: b,
      outwardNormal: normal,
      phase: 'dual_threads',
      subPhase: th.subPhase,
      isMacroTieOff: th.subPhase === 'tie' || th.subPhase === 'origin',
    };
  } else if (activeFaceIdx >= 0) {
    const ft = solid.faceTensionThreads[activeFaceIdx];
    const th = faceThreads[activeFaceIdx];
    const { subPhaseLabel } = computeThreadSubPhase(th.progress);
    const targetB = explodeOuterPoint(ft.toUnit);
    const cPos = dualKnotPos[ft.dualVertex];
    const normal = outwardNormalOf(cPos);
    activeThreadPath = {
      phase: 'face_threads',
      subPhase: th.subPhase,
      subPhaseLabel,
      from: th.from,
      passThrough: cPos,
      to: targetB,
      tip: th.to,
      outwardNormal: normal,
      fromLabel: ft.fromLabel,
      passThroughLabel: `Centroide C${ft.dualVertex + 1}`,
      toLabel: ft.toLabel,
      lengthCm: Number((ft.chordRatio * stickLengthCm).toFixed(1)),
      progress: th.progress,
      tint: th.tint,
    };
    activeFocus = {
      point:
        th.subPhase === 'tie'
          ? targetB
          : th.subPhase === 'origin'
            ? th.from
            : cPos,
      originPoint: th.from,
      targetPoint: targetB,
      outwardNormal: normal,
      phase: 'face_threads',
      subPhase: th.subPhase,
      isMacroTieOff: th.subPhase === 'tie' || th.subPhase === 'origin',
    };
  }

  const isRestoringOpacity = u >= w.restoreStart && u < w.restoreEnd;
  const inScheduledPause = tl.pauseRangesU.some(
    ([pStart, pEnd]) => u >= pStart && u < pEnd,
  );
  const isStepPause =
    !isRestoringOpacity &&
    u > 0.005 &&
    u < w.restoreStart &&
    (inScheduledPause || (!activeThreadPath && !activeStickFocus));

  return {
    sticks,
    joints,
    midKnots,
    faceThreads,
    dualKnots,
    dualThreads,
    dualMidKnots,
    dualFaceThreads,
    infiniteKnots,
    infiniteThreads,
    outerFade,
    activeThreadPath,
    activeFocus,
    isRestoringOpacity,
    isStepPause,
    activeStepIndex,
    placedStickCount,
    placedJointCount,
    placedFaceThreadCount,
    placedDualThreadCount,
    placedDualFaceThreadCount,
    placedInfiniteThreadCount,
    completedOuter: u >= w.outerEnd,
    completedDual: u >= w.dualEnd,
    completedInfinite: solid.hasInfiniteDual ? u >= w.infEnd : u >= w.dualEnd,
  };
}

/**
 * Returns the exact normalized progress [0..1] where a given step finishes cleanly.
 */
export function getStepEndProgress(
  solid: PlatonicSolidSpec,
  stepIndex: number,
): number {
  const step = solid.steps[stepIndex];
  if (!step) return 1;
  if (stepIndex >= solid.steps.length - 1) {
    return 1;
  }
  const endU = solid.timeline.stepEndU[stepIndex];
  return endU !== undefined ? endU : 1;
}

export interface LiveAssemblyCaption {
  stepLabel: string;
  stepTitle: string;
  stepInstruction: string;
  countLabel: string;
}

/**
 * Produces exact step-by-step & thread-by-thread narration including the 4 explicit
 * sub-phases (origin -> introduce -> tie -> pause) and inter-step assimilation pauses.
 */
export function getActiveAssemblyCaption(
  solid: PlatonicSolidSpec,
  stickLengthCm: number,
  anim: SolidAnimationState,
): LiveAssemblyCaption {
  const step = solid.steps[anim.activeStepIndex] ?? solid.steps[0];
  const dualEdgeCm = (solid.dualEdgeRatio * stickLengthCm).toFixed(1);
  const infEdgeCm = (solid.infiniteEdgeRatio * stickLengthCm).toFixed(1);

  if (anim.isRestoringOpacity) {
    return {
      stepLabel: `Resultado completo · Opacidad 100%`,
      stepTitle: `Restaurando visibilidad completa del ${solid.name}`,
      stepInstruction: `Todos los palitos e hilos recuperan su opacidad total para comprobar el equilibrio y la geometría exacta.`,
      countLabel: solid.hasInfiniteDual
        ? `${anim.placedInfiniteThreadCount}/${solid.infiniteEdges.length} hilos ∞`
        : `${anim.placedDualThreadCount}/${solid.dualEdges.length} hilos duales`,
    };
  }

  if (anim.isStepPause) {
    return {
      stepLabel: `Pausa · Paso ${step.index + 1}/${solid.steps.length} listo`,
      stepTitle: `Observa la geometría conseguida antes de seguir`,
      stepInstruction: step.craftTip,
      countLabel:
        step.phase === 'outer'
          ? `${anim.placedStickCount}/${solid.edgeCount} palitos`
          : step.phase === 'face_threads'
            ? `${anim.placedFaceThreadCount}/${solid.faceTensionThreads.length} caras`
            : step.phase === 'dual_threads'
              ? `${anim.placedDualThreadCount}/${solid.dualEdges.length} dual`
              : step.phase === 'dual_face_threads'
                ? `${anim.placedDualFaceThreadCount}/${solid.dualFaceThreads.length} red int.`
                : `${anim.placedInfiniteThreadCount}/${solid.infiniteEdges.length} ∞`,
    };
  }

  if (step.phase === 'face_threads') {
    const activeIdx = anim.faceThreads.findIndex((t) => t.isActive);
    const total = solid.faceTensionThreads.length;
    const idx =
      activeIdx >= 0
        ? activeIdx
        : Math.min(total - 1, Math.max(0, anim.placedFaceThreadCount - 1));
    const ft = solid.faceTensionThreads[idx];
    const th = anim.faceThreads[idx];
    const chordCm = (ft.chordRatio * stickLengthCm).toFixed(1);
    const actionText =
      th?.subPhase === 'origin'
        ? `Anuda el inicio en ${ft.fromLabel}.`
        : th?.subPhase === 'introduce'
          ? `Lleva el hilo despacio de ${ft.fromLabel} a ${ft.toLabel} pasando por el centroide C${ft.dualVertex + 1}.`
          : th?.subPhase === 'tie'
            ? `Amarra en ${ft.toLabel} y tensa el hilo (${chordCm} cm) hasta quedar recto.`
            : `Hilo ${idx + 1} tenso y fijo en C${ft.dualVertex + 1} (${chordCm} cm).`;
    return {
      stepLabel: `Paso ${step.index + 1}/${solid.steps.length} · Hilo ${idx + 1}/${total}`,
      stepTitle: `Cara ${ft.faceIndex + 1} · ${ft.fromLabel} → ${ft.toLabel}`,
      stepInstruction: actionText,
      countLabel: `${anim.placedFaceThreadCount}/${total} hilos de cara`,
    };
  }

  if (step.phase === 'dual_threads') {
    const activeIdx = anim.dualThreads.findIndex((t) => t.isActive);
    const total = solid.dualEdges.length;
    if (anim.completedDual && !solid.hasInfiniteDual && activeIdx < 0) {
      return {
        stepLabel: `Paso ${step.index + 1}/${solid.steps.length} · ${solid.name} completo`,
        stepTitle: `${solid.name} → ${solid.dualName} terminado`,
        stepInstruction: `Modelo terminado igual al profesor: armazón de ${solid.edgeCount} palitos, ${solid.faceTensionThreads.length} hilos en caras y ${solid.dualName.toLowerCase()} interior de ${total} hilos (${dualEdgeCm} cm).`,
        countLabel: `${anim.placedDualThreadCount}/${total} hilos duales`,
      };
    }
    const idx =
      activeIdx >= 0
        ? activeIdx
        : Math.min(total - 1, Math.max(0, anim.placedDualThreadCount - 1));
    const de = solid.dualEdges[idx];
    const th = anim.dualThreads[idx];
    const actionText =
      th?.subPhase === 'origin'
        ? `Fija el hilo en el centroide interior C${de.from + 1}.`
        : th?.subPhase === 'introduce'
          ? `Pasa el hilo por el interior hacia el centroide vecino C${de.to + 1}.`
          : th?.subPhase === 'tie'
            ? `Amarra en C${de.to + 1} y tensa el tramo (${dualEdgeCm} cm).`
            : `Arista dual C${de.from + 1}–C${de.to + 1} lista (${dualEdgeCm} cm).`;
    return {
      stepLabel: `Paso ${step.index + 1}/${solid.steps.length} · Dual ${idx + 1}/${total}`,
      stepTitle: `${solid.dualName} · C${de.from + 1} → C${de.to + 1}`,
      stepInstruction: actionText,
      countLabel: `${anim.placedDualThreadCount}/${total} hilos duales`,
    };
  }

  if (step.phase === 'dual_face_threads') {
    const activeIdx = anim.dualFaceThreads.findIndex((t) => t.isActive);
    const total = solid.dualFaceThreads.length;
    const idx =
      activeIdx >= 0
        ? activeIdx
        : Math.min(total - 1, Math.max(0, anim.placedDualFaceThreadCount - 1));
    const df = solid.dualFaceThreads[idx];
    const th = anim.dualFaceThreads[idx];
    const chordCm = (df.chordRatio * stickLengthCm).toFixed(1);
    const actionText =
      th?.subPhase === 'origin'
        ? `Parte desde ${df.fromLabel} dentro del ${solid.dualName.toLowerCase()}.`
        : th?.subPhase === 'introduce'
          ? `Cruza por el nuevo centro interior D${df.dualVertex + 1} hacia ${df.toLabel}.`
          : th?.subPhase === 'tie'
            ? `Amarra en ${df.toLabel} y tensa para fijar el centro D${df.dualVertex + 1} (${chordCm} cm).`
            : `Centro D${df.dualVertex + 1} ubicado (${chordCm} cm).`;
    return {
      stepLabel: `Paso ${step.index + 1}/${solid.steps.length} · Red interior ${idx + 1}/${total}`,
      stepTitle: `Cara interior ${df.faceIndex + 1} · ${df.fromLabel} → ${df.toLabel}`,
      stepInstruction: actionText,
      countLabel: `${anim.placedDualFaceThreadCount}/${total} red int.`,
    };
  }

  if (step.phase === 'infinite_dual') {
    const activeIdx = anim.infiniteThreads.findIndex((t) => t.isActive);
    const total = solid.infiniteEdges.length;
    if (anim.completedInfinite && activeIdx < 0) {
      return {
        stepLabel: `Paso ${step.index + 1}/${solid.steps.length} · 3er momento (∞) completo`,
        stepTitle: `${solid.name} → ${solid.dualName} → ${solid.name} (∞)`,
        stepInstruction: `Modelo de 3 niveles terminado igual al profesor: armazón exterior, ${solid.dualName.toLowerCase()} (${dualEdgeCm} cm) y 3er momento rojo (${infEdgeCm} cm).`,
        countLabel: `${anim.placedInfiniteThreadCount}/${total} hilos ∞`,
      };
    }
    const idx =
      activeIdx >= 0
        ? activeIdx
        : Math.min(total - 1, Math.max(0, anim.placedInfiniteThreadCount - 1));
    const ie = solid.infiniteEdges[idx];
    const th = anim.infiniteThreads[idx];
    const actionText =
      th?.subPhase === 'origin'
        ? `Inicia en el centro profundo D${ie.from + 1}.`
        : th?.subPhase === 'introduce'
          ? `Conduce el hilo rojo por el núcleo hacia D${ie.to + 1}.`
          : th?.subPhase === 'tie'
            ? `Amarra en D${ie.to + 1} y tensa (${infEdgeCm} cm) para cerrar el 3er momento.`
            : `Arista interior D${ie.from + 1}–D${ie.to + 1} fija (${infEdgeCm} cm).`;
    return {
      stepLabel: `Paso ${step.index + 1}/${solid.steps.length} · 3er momento ${idx + 1}/${total}`,
      stepTitle: `3er momento (∞) · D${ie.from + 1} → D${ie.to + 1}`,
      stepInstruction: actionText,
      countLabel: `${anim.placedInfiniteThreadCount}/${total} hilos ∞`,
    };
  }

  const activeStick = anim.sticks.find((s) => s.isActive);
  return {
    stepLabel: `Paso ${step.index + 1}/${solid.steps.length} · ${step.title}`,
    stepTitle: activeStick
      ? `Colocando palito ${anim.placedStickCount + 1} de ${solid.edgeCount}`
      : step.title,
    stepInstruction: step.instruction,
    countLabel: `${anim.placedStickCount}/${solid.edgeCount} palitos`,
  };
}

export interface VideoOverlayMetadata {
  title: string;
  greekSubtitle: string;
  specsLine: string;
  stepLabel: string;
  stepInstruction: string;
  stickProgressLabel: string;
  progressRatio: number;
  activePathBadge?: string;
  activeSubPhase?: ThreadSubPhase;
  isStepPause?: boolean;
  isRestoringOpacity?: boolean;
}

export function getVideoOverlayMetadata(
  solid: PlatonicSolidSpec,
  stickLengthCm: number,
  progress01: number,
): VideoOverlayMetadata {
  const anim = computeSolidAnimationState(solid, stickLengthCm, progress01, 0);
  const caption = getActiveAssemblyCaption(solid, stickLengthCm, anim);

  const totalItems =
    solid.edgeCount +
    solid.faceTensionThreads.length +
    solid.dualEdges.length +
    solid.dualFaceThreads.length +
    solid.infiniteEdges.length;
  const placedItems =
    anim.placedStickCount +
    anim.placedFaceThreadCount +
    anim.placedDualThreadCount +
    anim.placedDualFaceThreadCount +
    anim.placedInfiniteThreadCount;

  const p = anim.activeThreadPath;
  const activePathBadge = p
    ? p.passThroughLabel
      ? `${p.subPhaseLabel} · Sale: ${p.fromLabel} → Pasa: ${p.passThroughLabel} → Llega: ${p.toLabel} · ${p.lengthCm} cm`
      : `${p.subPhaseLabel} · Sale: ${p.fromLabel} → Llega: ${p.toLabel} · ${p.lengthCm} cm`
    : undefined;

  const title = solid.hasInfiniteDual
    ? `${solid.name} → ${solid.dualName} → ∞`
    : `${solid.name} → ${solid.dualName}`;

  const specsLine = solid.hasInfiniteDual
    ? `${solid.edgeCount} palitos (${stickLengthCm} cm) · ${solid.faceTensionThreads.length} caras · ${solid.dualEdges.length} dual · ${solid.dualFaceThreads.length}+${solid.infiniteEdges.length} (3er mov.)`
    : `${solid.edgeCount} palitos (${stickLengthCm} cm) · ${solid.faceTensionThreads.length} hilos cara · ${solid.dualEdges.length} hilos dual`;

  return {
    title,
    greekSubtitle: `${solid.greekName} · Tutorial paso a paso`,
    specsLine,
    stepLabel: caption.stepLabel,
    stepInstruction: caption.stepInstruction,
    stickProgressLabel: caption.countLabel,
    progressRatio: totalItems > 0 ? placedItems / totalItems : 1,
    activePathBadge,
    activeSubPhase: p?.subPhase,
    isStepPause: anim.isStepPause,
    isRestoringOpacity: anim.isRestoringOpacity,
  };
}

export function computeCraftSpecs(
  solid: PlatonicSolidSpec,
  stickLengthCm: number,
): SolidCraftSpecs {
  let maxY = 0;
  let maxR = 0;
  for (const v of solid.unitVertices) {
    const y = v[1] * stickLengthCm;
    const r = Math.hypot(v[0] * stickLengthCm, v[2] * stickLengthCm);
    if (y > maxY) maxY = y;
    if (r > maxR) maxR = r;
  }

  const totalStickLengthCm = solid.edgeCount * stickLengthCm;
  const totalMetersWithWaste = Number(
    ((totalStickLengthCm * 1.1) / 100).toFixed(2),
  );

  const faceThreadCount = solid.faceTensionThreads.length;
  const faceThreadEachCm = Number(
    (solid.faceThreadRatio * stickLengthCm).toFixed(1),
  );
  const dualEdgeCount = solid.dualEdges.length;
  const dualEdgeCm = Number((solid.dualEdgeRatio * stickLengthCm).toFixed(1));
  const dualFaceThreadCount = solid.dualFaceThreads.length;
  const infiniteEdgeCount = solid.infiniteEdges.length;
  const infiniteEdgeCm = Number(
    (solid.infiniteEdgeRatio * stickLengthCm).toFixed(1),
  );

  const totalFaceThreadMeters = Number(
    (
      solid.faceTensionThreads.reduce(
        (acc, t) => acc + t.chordRatio * stickLengthCm,
        0,
      ) / 100
    ).toFixed(2),
  );
  const totalDualThreadMeters = Number(
    ((dualEdgeCount * solid.dualEdgeRatio * stickLengthCm) / 100).toFixed(2),
  );
  const totalThirdLevelMeters =
    solid.dualFaceThreads.reduce(
      (acc, t) => acc + t.chordRatio * stickLengthCm,
      0,
    ) /
      100 +
    (infiniteEdgeCount * solid.infiniteEdgeRatio * stickLengthCm) / 100;
  const totalThreadMetersWithWaste = Number(
    (
      (totalFaceThreadMeters + totalDualThreadMeters + totalThirdLevelMeters) *
      1.25
    ).toFixed(2),
  );

  return {
    stickLengthCm,
    stickCount: solid.edgeCount,
    jointCount: solid.vertexCount,
    sticksPerJoint: solid.vertexValence,
    totalStickLengthCm: Number(totalStickLengthCm.toFixed(1)),
    totalMetersWithWaste,
    solidHeightCm: Number(maxY.toFixed(1)),
    solidRadiusCm: Number(maxR.toFixed(1)),
    faceAngleDeg: solid.faceInteriorAngleDeg,
    dihedralAngleDeg: solid.dihedralAngleDeg,
    faceThreadCount,
    faceThreadEachCm,
    dualEdgeCount,
    dualVertexCount: solid.dualVertices.length,
    dualEdgeCm,
    dualFaceThreadCount,
    infiniteEdgeCount,
    infiniteEdgeCm,
    totalFaceThreadMeters,
    totalDualThreadMeters,
    totalThreadMetersWithWaste,
  };
}
