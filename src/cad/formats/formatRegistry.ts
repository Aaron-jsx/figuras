import { importDwgBytesAsync, type DwgImportProgress } from '../dwgWorker';
import type { CadImportResult, FormatCapability } from '../types';
import { parseDxfString } from './dxfFormat';
import { importFbxBytes, importGltfOrGlbBytes } from './gltfFormat';
import {
  parseIfcString,
  parseIgesString,
  parseObjString,
  parseStepString,
  parseStlBytes,
} from './meshFormats';
import { parseVectorPdfBytes } from './pdfVectorFormat';
import { parseSvgString } from './svgFormat';

export const CAD_FORMAT_CAPABILITIES: FormatCapability[] = [
  {
    id: 'dxf',
    ext: '.dxf',
    name: 'AutoCAD DXF (ASCII)',
    category: '2D Vectorial',
    importSupport: 'full',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Importa y exporta capas, líneas, polilíneas, círculos, arcos, elipses, splines, texto y caras 3DFACE.',
  },
  {
    id: 'dwt',
    ext: '.dwt',
    name: 'Plantilla CAD DWT (ASCII)',
    category: '2D Vectorial',
    importSupport: 'full',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Plantillas de dibujo basadas en esquema DXF ASCII con capas, unidades y configuración base. DWT binario usa LibreDWG WASM.',
  },
  {
    id: 'dwg',
    ext: '.dwg',
    name: 'AutoCAD DWG (Binario R13–2018)',
    category: '2D Vectorial',
    importSupport: 'full',
    exportSupport: 'none',
    editSupport: 'full',
    note: 'Decodificación binaria nativa en el navegador vía LibreDWG WebAssembly (Web Worker): capas, líneas, polilíneas con bulge, arcos, círculos, elipses, splines, textos, bloques INSERT, cotas, hatch y 3DFACE/MESH.',
  },
  {
    id: 'svg',
    ext: '.svg',
    name: 'SVG Vectorial',
    category: '2D Vectorial',
    importSupport: 'full',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Importa rutas Bézier, líneas, rectángulos y círculos; exporta grupos <g> organizados por capas.',
  },
  {
    id: 'pdf',
    ext: '.pdf',
    name: 'PDF Vectorial 1.4',
    category: 'Documento',
    importSupport: 'partial',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Exporta planos vectoriales reales con cajetín y escala. Importa trazos PDF vectoriales sin compresión Flate.',
  },
  {
    id: 'stl',
    ext: '.stl',
    name: 'STL (Binario y ASCII)',
    category: 'Malla 3D',
    importSupport: 'full',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Importa mallas binarias/ASCII, permite booleanas CSG, corte y medición de volumen; exporta STL binario.',
  },
  {
    id: 'obj',
    ext: '.obj',
    name: 'Wavefront OBJ',
    category: 'Malla 3D',
    importSupport: 'full',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Importación y exportación completa de vértices, normales y caras poligonales trianguladas.',
  },
  {
    id: 'gltf',
    ext: '.gltf / .glb',
    name: 'glTF 2.0 / GLB Binario',
    category: 'Malla 3D',
    importSupport: 'full',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Intercambio 3D estándar con materiales PBR, jerarquías y mallas.',
  },
  {
    id: 'fbx',
    ext: '.fbx',
    name: 'Autodesk FBX',
    category: 'Malla 3D',
    importSupport: 'partial',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Importa mallas FBX mediante FBXLoader y exporta geometrías en FBX 7.4 ASCII.',
  },
  {
    id: 'step',
    ext: '.step / .stp',
    name: 'STEP (ISO 10303-21)',
    category: 'BIM / CAD 3D',
    importSupport: 'partial',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Lee puntos cartesianos y lazos poligonales B-Rep; exporta geometría facetada AP214.',
  },
  {
    id: 'iges',
    ext: '.iges / .igs',
    name: 'IGES 5.3',
    category: 'BIM / CAD 3D',
    importSupport: 'partial',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Importa y exporta entidades alámbricas estándar 110 (Línea) y 100 (Arco) en registros de 80 columnas.',
  },
  {
    id: 'ifc',
    ext: '.ifc',
    name: 'IFC BIM (ISO 10303-21)',
    category: 'BIM / CAD 3D',
    importSupport: 'partial',
    exportSupport: 'full',
    editSupport: 'full',
    note: 'Inspecciona entidades BIM (muros, losas, pilares), extrae sólidos extruidos rectangulares y exporta esquema IFC2x3.',
  },
];

export async function importCadFile(
  file: File,
  onProgress?: (progress: DwgImportProgress) => void,
): Promise<CadImportResult> {
  const lower = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (lower.endsWith('.dwg')) {
    return importDwgBytesAsync(bytes, file.name, onProgress);
  }
  if (lower.endsWith('.dxf') || lower.endsWith('.dwt')) {
    const head = new TextDecoder('ascii').decode(bytes.slice(0, 6));
    if (head.startsWith('AC10')) {
      return importDwgBytesAsync(bytes, file.name, onProgress);
    }
    const text = new TextDecoder('utf-8').decode(bytes);
    return parseDxfString(text, file.name, lower.endsWith('.dwt') ? 'dwt' : 'dxf');
  }
  if (lower.endsWith('.svg')) {
    return parseSvgString(new TextDecoder('utf-8').decode(bytes), file.name);
  }
  if (lower.endsWith('.stl')) {
    return parseStlBytes(bytes, file.name);
  }
  if (lower.endsWith('.obj')) {
    return parseObjString(new TextDecoder('utf-8').decode(bytes), file.name);
  }
  if (lower.endsWith('.step') || lower.endsWith('.stp')) {
    return parseStepString(new TextDecoder('utf-8').decode(bytes), file.name);
  }
  if (lower.endsWith('.iges') || lower.endsWith('.igs')) {
    return parseIgesString(new TextDecoder('utf-8').decode(bytes), file.name);
  }
  if (lower.endsWith('.ifc')) {
    return parseIfcString(new TextDecoder('utf-8').decode(bytes), file.name);
  }
  if (lower.endsWith('.gltf') || lower.endsWith('.glb')) {
    return importGltfOrGlbBytes(bytes, file.name);
  }
  if (lower.endsWith('.fbx')) {
    return importFbxBytes(bytes, file.name);
  }
  if (lower.endsWith('.pdf')) {
    return parseVectorPdfBytes(bytes, file.name);
  }

  return {
    formatId: 'unknown',
    fileName: file.name,
    entities2d: [],
    solids3d: [],
    layers: [],
    summary: `Extensión no reconocida (${file.name}).`,
    warnings: ['Usa un formato compatible: DXF, DWT, DWG, SVG, STL, OBJ, GLTF, GLB, FBX, STEP, IGES, IFC o PDF vectorial.'],
    metadata: {},
  };
}
