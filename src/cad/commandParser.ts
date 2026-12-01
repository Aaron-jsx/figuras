import { parseCoordinateInput } from './geometry2d';
import type { CadTool2D, Vec2 } from './types';

export interface ParsedCommandResult {
  kind:
    | 'tool'
    | 'action'
    | 'draw_line'
    | 'draw_circle'
    | 'draw_rect'
    | 'toggle_ortho'
    | 'toggle_grid'
    | 'set_units'
    | 'error';
  tool?: CadTool2D;
  action?:
    | 'undo'
    | 'redo'
    | 'zoom_fit'
    | 'extrude'
    | 'revolve'
    | 'sweep'
    | 'loft'
    | 'bool2d_union'
    | 'bool2d_intersect'
    | 'bool2d_subtract'
    | 'csg_union'
    | 'csg_subtract'
    | 'csg_intersect'
    | 'toggle_section'
    | 'view_2d'
    | 'view_3d'
    | 'delete_selected';
  points?: Vec2[];
  radius?: number;
  units?: 'mm' | 'cm' | 'm' | 'in';
  message: string;
}

export interface CommandPaletteEntry {
  cmd: string;
  aliases: string[];
  description: string;
  usage: string;
}

export const CAD_COMMAND_CATALOG: CommandPaletteEntry[] = [
  { cmd: 'LINE', aliases: ['L', 'LINEA'], description: 'Dibujar segmento de línea', usage: 'LINE o LINE 0,0 100,50' },
  { cmd: 'PLINE', aliases: ['PL', 'POLILINEA'], description: 'Polilínea continua', usage: 'PLINE' },
  { cmd: 'CIRCLE', aliases: ['C', 'CIRCULO'], description: 'Círculo por centro y radio', usage: 'CIRCLE o CIRCLE 50,50 25' },
  { cmd: 'ARC', aliases: ['A', 'ARCO'], description: 'Arco circular de 3 puntos', usage: 'ARC' },
  { cmd: 'ELLIPSE', aliases: ['EL', 'ELIPSE'], description: 'Elipse por centro y ejes', usage: 'ELLIPSE' },
  { cmd: 'RECT', aliases: ['REC', 'RECTANGULO'], description: 'Rectángulo por 2 esquinas', usage: 'RECT o RECT 0,0 120,80' },
  { cmd: 'POLYGON', aliases: ['POL', 'POLIGONO'], description: 'Polígono regular', usage: 'POLYGON' },
  { cmd: 'SPLINE', aliases: ['SPL', 'BEZIER'], description: 'Curva Bézier / Spline', usage: 'SPLINE' },
  { cmd: 'DIM', aliases: ['D', 'ACOTAR'], description: 'Acotación lineal', usage: 'DIM' },
  { cmd: 'TEXT', aliases: ['T', 'TEXTO'], description: 'Anotación de texto', usage: 'TEXT' },
  { cmd: 'HATCH', aliases: ['H', 'SOMBREADO'], description: 'Sombreado / relleno arquitectónico', usage: 'HATCH' },
  { cmd: 'MEASURE', aliases: ['DIST', 'MEDIR'], description: 'Medir distancia, ángulo y área', usage: 'MEASURE' },
  { cmd: 'MOVE', aliases: ['M', 'MOVER'], description: 'Desplazar selección', usage: 'MOVE' },
  { cmd: 'COPY', aliases: ['CO', 'COPIAR'], description: 'Copiar selección', usage: 'COPY' },
  { cmd: 'ROTATE', aliases: ['RO', 'ROTAR'], description: 'Rotar selección', usage: 'ROTATE' },
  { cmd: 'SCALE', aliases: ['SC', 'ESCALAR'], description: 'Escalar selección', usage: 'SCALE' },
  { cmd: 'MIRROR', aliases: ['MI', 'REFLEJAR'], description: 'Reflejar (simetría)', usage: 'MIRROR' },
  { cmd: 'TRIM', aliases: ['TR', 'RECORTAR'], description: 'Recortar contra intersecciones', usage: 'TRIM' },
  { cmd: 'EXTEND', aliases: ['EX', 'EXTENDER'], description: 'Extender línea hasta límite', usage: 'EXTEND' },
  { cmd: 'UNION', aliases: ['UNI'], description: 'Unión booleana 2D / 3D', usage: 'UNION' },
  { cmd: 'INTERSECT', aliases: ['INT'], description: 'Intersección booleana 2D / 3D', usage: 'INTERSECT' },
  { cmd: 'SUBTRACT', aliases: ['SUB', 'DIFERENCIA'], description: 'Diferencia booleana 2D / 3D', usage: 'SUBTRACT' },
  { cmd: 'EXTRUDE', aliases: ['EXT', 'EXTRUIR'], description: 'Extruir perfil 2D a sólido 3D', usage: 'EXTRUDE' },
  { cmd: 'REVOLVE', aliases: ['REV', 'REVOLUCION'], description: 'Revolución 3D de perfil', usage: 'REVOLVE' },
  { cmd: 'SWEEP', aliases: ['BARRIDO'], description: 'Barrido de sección por trayectoria', usage: 'SWEEP' },
  { cmd: 'LOFT', aliases: ['TRANSICION'], description: 'Transición 3D entre perfiles', usage: 'LOFT' },
  { cmd: 'SLICE', aliases: ['SECCION', 'CORTE'], description: 'Activar plano de sección 3D', usage: 'SLICE' },
  { cmd: 'ORTHO', aliases: ['F8'], description: 'Alternar modo ortogonal', usage: 'ORTHO' },
  { cmd: 'GRID', aliases: ['CUADRICULA'], description: 'Alternar ajuste a cuadrícula', usage: 'GRID' },
  { cmd: 'UNITS', aliases: ['UNIDADES'], description: 'Cambiar unidades (mm/cm/m/in)', usage: 'UNITS cm' },
  { cmd: 'ZOOM', aliases: ['Z', 'ZE'], description: 'Ajustar vista al proyecto', usage: 'ZOOM' },
  { cmd: 'UNDO', aliases: ['U', 'DESHACER'], description: 'Deshacer última operación', usage: 'UNDO' },
  { cmd: 'REDO', aliases: ['REHACER'], description: 'Rehacer operación', usage: 'REDO' },
];

export function parseCadCommand(rawInput: string, viewMode: '2d' | '3d'): ParsedCommandResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { kind: 'error', message: 'Escribe un comando (ej. LINE, CIRCLE, EXTRUDE).' };
  }

  const tokens = trimmed.split(/\s+/);
  const head = tokens[0].toUpperCase();
  const args = tokens.slice(1);

  const matchTool = (tool: CadTool2D, label: string): ParsedCommandResult => ({
    kind: 'tool',
    tool,
    message: `Herramienta activa: ${label}`,
  });

  if (head === 'L' || head === 'LINE' || head === 'LINEA') {
    if (args.length >= 2) {
      const p1 = parseCoordinateInput(args[0]);
      const p2 = p1 ? parseCoordinateInput(args[1], p1) : null;
      if (p1 && p2) {
        return {
          kind: 'draw_line',
          points: [p1, p2],
          message: `Línea creada de (${p1.x.toFixed(1)}, ${p1.y.toFixed(1)}) a (${p2.x.toFixed(1)}, ${p2.y.toFixed(1)})`,
        };
      }
    }
    return matchTool('line', 'Línea (LINE)');
  }

  if (head === 'PL' || head === 'PLINE' || head === 'POLILINEA') return matchTool('polyline', 'Polilínea');

  if (head === 'C' || head === 'CIRCLE' || head === 'CIRCULO') {
    if (args.length >= 2) {
      const center = parseCoordinateInput(args[0]);
      const r = Number(args[1]);
      if (center && Number.isFinite(r) && r > 0) {
        return {
          kind: 'draw_circle',
          points: [center],
          radius: r,
          message: `Círculo creado en (${center.x.toFixed(1)}, ${center.y.toFixed(1)}) R=${r}`,
        };
      }
    }
    return matchTool('circle', 'Círculo');
  }

  if (head === 'A' || head === 'ARC' || head === 'ARCO') return matchTool('arc', 'Arco');
  if (head === 'EL' || head === 'ELLIPSE' || head === 'ELIPSE') return matchTool('ellipse', 'Elipse');

  if (head === 'REC' || head === 'RECT' || head === 'RECTANGULO') {
    if (args.length >= 2) {
      const p1 = parseCoordinateInput(args[0]);
      const p2 = p1 ? parseCoordinateInput(args[1], p1) : null;
      if (p1 && p2) {
        return {
          kind: 'draw_rect',
          points: [p1, p2],
          message: `Rectángulo creado (${Math.abs(p2.x - p1.x).toFixed(1)} × ${Math.abs(p2.y - p1.y).toFixed(1)})`,
        };
      }
    }
    return matchTool('rect', 'Rectángulo');
  }

  if (head === 'POL' || head === 'POLYGON' || head === 'POLIGONO') return matchTool('polygon', 'Polígono');
  if (head === 'SPL' || head === 'SPLINE' || head === 'BEZIER') return matchTool('bezier', 'Curva Bézier / Spline');
  if (head === 'D' || head === 'DIM' || head === 'ACOTAR') return matchTool('dimension', 'Acotación');
  if (head === 'T' || head === 'TEXT' || head === 'TEXTO') return matchTool('text', 'Texto');
  if (head === 'H' || head === 'HATCH' || head === 'SOMBREADO') return matchTool('hatch', 'Sombreado');
  if (head === 'MEASURE' || head === 'DIST' || head === 'MEDIR') return matchTool('measure', 'Medición');
  if (head === 'M' || head === 'MOVE' || head === 'MOVER') return matchTool('move', 'Desplazar');
  if (head === 'CO' || head === 'COPY' || head === 'COPIAR') return matchTool('copy', 'Copiar');
  if (head === 'RO' || head === 'ROTATE' || head === 'ROTAR') return matchTool('rotate', 'Rotar');
  if (head === 'SC' || head === 'SCALE' || head === 'ESCALAR') return matchTool('scale', 'Escalar');
  if (head === 'MI' || head === 'MIRROR' || head === 'REFLEJAR') return matchTool('mirror', 'Reflejar');
  if (head === 'TR' || head === 'TRIM' || head === 'RECORTAR') return matchTool('trim', 'Recortar');
  if (head === 'EX' || head === 'EXTEND' || head === 'EXTENDER') return matchTool('extend', 'Extender');
  if (head === 'SEL' || head === 'SELECT') return matchTool('select', 'Selección');

  if (head === 'UNI' || head === 'UNION') {
    return {
      kind: 'action',
      action: viewMode === '3d' ? 'csg_union' : 'bool2d_union',
      message: viewMode === '3d' ? 'Ejecutando unión CSG 3D…' : 'Ejecutando unión booleana 2D…',
    };
  }
  if (head === 'INT' || head === 'INTERSECT') {
    return {
      kind: 'action',
      action: viewMode === '3d' ? 'csg_intersect' : 'bool2d_intersect',
      message: viewMode === '3d' ? 'Ejecutando intersección CSG 3D…' : 'Ejecutando intersección 2D…',
    };
  }
  if (head === 'SUB' || head === 'SUBTRACT' || head === 'DIFERENCIA') {
    return {
      kind: 'action',
      action: viewMode === '3d' ? 'csg_subtract' : 'bool2d_subtract',
      message: viewMode === '3d' ? 'Ejecutando diferencia CSG 3D…' : 'Ejecutando diferencia 2D…',
    };
  }

  if (head === 'EXT' || head === 'EXTRUDE' || head === 'EXTRUIR') {
    return { kind: 'action', action: 'extrude', message: 'Extruyendo perfil 2D seleccionado…' };
  }
  if (head === 'REV' || head === 'REVOLVE' || head === 'REVOLUCION') {
    return { kind: 'action', action: 'revolve', message: 'Revolucionando perfil 2D…' };
  }
  if (head === 'SWEEP' || head === 'BARRIDO') {
    return { kind: 'action', action: 'sweep', message: 'Aplicando barrido 3D…' };
  }
  if (head === 'LOFT' || head === 'TRANSICION') {
    return { kind: 'action', action: 'loft', message: 'Generando transición Loft 3D…' };
  }
  if (head === 'SLICE' || head === 'SECCION' || head === 'CORTE') {
    return { kind: 'action', action: 'toggle_section', message: 'Alternando plano de sección' };
  }
  if (head === '2D') return { kind: 'action', action: 'view_2d', message: 'Cambiando a espacio 2D' };
  if (head === '3D') return { kind: 'action', action: 'view_3d', message: 'Cambiando a espacio 3D' };
  if (head === 'ORTHO' || head === 'F8') return { kind: 'toggle_ortho', message: 'Modo Ortogonal alternado' };
  if (head === 'GRID' || head === 'CUADRICULA') return { kind: 'toggle_grid', message: 'Ajuste a cuadrícula alternado' };
  if (head === 'Z' || head === 'ZE' || head === 'ZOOM') {
    return { kind: 'action', action: 'zoom_fit', message: 'Ajustando vista al proyecto' };
  }
  if (head === 'U' || head === 'UNDO' || head === 'DESHACER') {
    return { kind: 'action', action: 'undo', message: 'Deshacer' };
  }
  if (head === 'REDO' || head === 'REHACER') {
    return { kind: 'action', action: 'redo', message: 'Rehacer' };
  }
  if (head === 'DEL' || head === 'DELETE' || head === 'ERASE') {
    return { kind: 'action', action: 'delete_selected', message: 'Eliminando selección' };
  }
  if (head === 'UNITS' || head === 'UNIDADES') {
    const u = (args[0] ?? '').toLowerCase();
    if (u === 'mm' || u === 'cm' || u === 'm' || u === 'in') {
      return { kind: 'set_units', units: u, message: `Unidades configuradas a ${u}` };
    }
    return { kind: 'error', message: 'Uso: UNITS mm | cm | m | in' };
  }

  return {
    kind: 'error',
    message: `Comando desconocido "${head}". Escribe LINE, CIRCLE, RECT, EXTRUDE, UNION, SUBTRACT, SLICE…`,
  };
}
