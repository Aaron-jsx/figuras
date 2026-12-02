import {
  AcDbArc,
  AcDbCircle,
  AcDbDatabase,
  AcDbEllipse,
  AcDbEntity,
  AcDbLine,
  AcDbMText,
  AcDbPolyline,
  AcDbText,
} from '@mlightcad/data-model';
import type { CadLayerSnapshot, CadTheme, WorldBox2D } from './types';

export interface C2DEntity {
  kind: 'line' | 'polyline' | 'circle' | 'arc' | 'text';
  layer: string;
  color: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  // Geometry payload
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  points?: Array<{ x: number; y: number }>;
  closed?: boolean;
  cx?: number;
  cy?: number;
  r?: number;
  startAngle?: number;
  endAngle?: number;
  text?: string;
  height?: number;
  rotation?: number;
}

const ACI_PALETTE: Record<number, string> = {
  1: '#EF4444',
  2: '#EAB308',
  3: '#22C55E',
  4: '#06B6D4',
  5: '#3B82F6',
  6: '#D946EF',
  7: '#111827',
  8: '#6B7280',
  9: '#9CA3AF',
  30: '#F97316',
  140: '#2563EB',
  153: '#0EA5E9',
};

function cleanText(raw: string): string {
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\{\\[^;]*;/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%c/gi, 'Ø')
    .replace(/%%d/gi, '°')
    .replace(/%%p/gi, '±')
    .trim();
}

export function extractCanvas2DEntities(
  db: AcDbDatabase,
  layerColors: Map<string, string>
): { entities: C2DEntity[]; bounds: WorldBox2D } {
  const modelSpace = db.tables.blockTable.modelSpace;
  const entities: C2DEntity[] = [];
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;

  const expand = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  if (modelSpace) {
    const it = modelSpace.newIterator();
    for (const ent of it as Iterable<AcDbEntity>) {
      const layer = ent.layer || '0';
      const aci = ent.color?.colorIndex;
      const color =
        aci && aci !== 256 && aci !== 0 && ACI_PALETTE[aci]
          ? ACI_PALETTE[aci]
          : layerColors.get(layer) ?? '#111827';

      if (ent instanceof AcDbLine) {
        const s = ent.startPoint;
        const e = ent.endPoint;
        entities.push({
          kind: 'line',
          layer,
          color,
          minX: Math.min(s.x, e.x),
          minY: Math.min(s.y, e.y),
          maxX: Math.max(s.x, e.x),
          maxY: Math.max(s.y, e.y),
          x1: s.x,
          y1: s.y,
          x2: e.x,
          y2: e.y,
        });
        expand(s.x, s.y);
        expand(e.x, e.y);
      } else if (ent instanceof AcDbPolyline) {
        const n = ent.numberOfVertices;
        if (n < 2) continue;
        const pts: Array<{ x: number; y: number }> = [];
        let pMinX = Infinity,
          pMinY = Infinity,
          pMaxX = -Infinity,
          pMaxY = -Infinity;
        for (let i = 0; i < n; i++) {
          const p = ent.getPoint2dAt(i);
          pts.push({ x: p.x, y: p.y });
          pMinX = Math.min(pMinX, p.x);
          pMinY = Math.min(pMinY, p.y);
          pMaxX = Math.max(pMaxX, p.x);
          pMaxY = Math.max(pMaxY, p.y);
          expand(p.x, p.y);
        }
        entities.push({
          kind: 'polyline',
          layer,
          color,
          minX: pMinX,
          minY: pMinY,
          maxX: pMaxX,
          maxY: pMaxY,
          points: pts,
          closed: !!ent.closed,
        });
      } else if (ent instanceof AcDbCircle) {
        const c = ent.center;
        const r = ent.radius;
        entities.push({
          kind: 'circle',
          layer,
          color,
          minX: c.x - r,
          minY: c.y - r,
          maxX: c.x + r,
          maxY: c.y + r,
          cx: c.x,
          cy: c.y,
          r,
        });
        expand(c.x - r, c.y - r);
        expand(c.x + r, c.y + r);
      } else if (ent instanceof AcDbArc) {
        const c = ent.center;
        const r = ent.radius;
        entities.push({
          kind: 'arc',
          layer,
          color,
          minX: c.x - r,
          minY: c.y - r,
          maxX: c.x + r,
          maxY: c.y + r,
          cx: c.x,
          cy: c.y,
          r,
          startAngle: ent.startAngle,
          endAngle: ent.endAngle,
        });
        expand(c.x - r, c.y - r);
        expand(c.x + r, c.y + r);
      } else if (ent instanceof AcDbEllipse) {
        const c = ent.center;
        const r = Math.max(ent.majorAxisRadius || 1, ent.minorAxisRadius || 1);
        entities.push({
          kind: 'circle',
          layer,
          color,
          minX: c.x - r,
          minY: c.y - r,
          maxX: c.x + r,
          maxY: c.y + r,
          cx: c.x,
          cy: c.y,
          r,
        });
        expand(c.x - r, c.y - r);
        expand(c.x + r, c.y + r);
      } else if (ent instanceof AcDbText) {
        const txt = cleanText(ent.textString || '');
        if (!txt) continue;
        const p = ent.position;
        const h = ent.height || 4;
        entities.push({
          kind: 'text',
          layer,
          color,
          minX: p.x,
          minY: p.y,
          maxX: p.x + txt.length * h * 0.7,
          maxY: p.y + h,
          x1: p.x,
          y1: p.y,
          height: h,
          rotation: ent.rotation || 0,
          text: txt,
        });
        expand(p.x, p.y);
      } else if (ent instanceof AcDbMText) {
        const txt = cleanText(ent.contents || '');
        if (!txt) continue;
        const p = ent.location;
        const h = ent.height || 4;
        entities.push({
          kind: 'text',
          layer,
          color,
          minX: p.x,
          minY: p.y,
          maxX: p.x + txt.length * h * 0.7,
          maxY: p.y + h,
          x1: p.x,
          y1: p.y,
          height: h,
          rotation: ent.rotation || 0,
          text: txt,
        });
        expand(p.x, p.y);
      }
    }
  }

  const extMin = db.extmin;
  const extMax = db.extmax;
  const bounds: WorldBox2D =
    extMin && extMax && extMax.x > extMin.x && extMax.y > extMin.y
      ? { minX: extMin.x, minY: extMin.y, maxX: extMax.x, maxY: extMax.y }
      : Number.isFinite(minX)
        ? { minX, minY, maxX, maxY }
        : { minX: 0, minY: 0, maxX: 100, maxY: 100 };

  return { entities, bounds };
}

/**
 * High-compatibility Canvas 2D Vector CAD Renderer.
 * Zero WebGL/shader/VRAM dependency: runs reliably on Mali, Adreno, Samsung Internet,
 * and low-memory devices with viewport culling and text LOD.
 */
export class Canvas2DFallbackViewer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private entities: C2DEntity[] = [];
  private defaultBounds: WorldBox2D = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  private hiddenLayers = new Set<string>();
  private theme: CadTheme = 'light';

  private centerX = 0;
  private centerY = 0;
  private pxPerUnit = 1;
  private lastRenderedCount = 0;
  private rafPending = false;
  private disposed = false;

  private pointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist: number | null = null;

  constructor(container: HTMLElement, theme: CadTheme) {
    this.theme = theme;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'h-full w-full block touch-none';
    container.innerHTML = '';
    container.appendChild(this.canvas);
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto Canvas 2D.');
    }
    this.ctx = ctx;
    this.bindEvents();
    this.resize();
  }

  setScene(entities: C2DEntity[], bounds: WorldBox2D, layers: CadLayerSnapshot[]): void {
    this.entities = entities;
    this.defaultBounds = bounds;
    this.syncLayers(layers);
    this.zoomToBox(bounds, 0.24);
  }

  syncLayers(layers: CadLayerSnapshot[]): void {
    this.hiddenLayers.clear();
    for (const l of layers) {
      if (!l.isOn) this.hiddenLayers.add(l.name);
    }
    this.scheduleRender();
  }

  setTheme(theme: CadTheme): void {
    this.theme = theme;
    this.scheduleRender();
  }

  resize(): void {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const w = Math.max(1, rect?.width || window.innerWidth);
    const h = Math.max(1, rect?.height || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.scheduleRender();
  }

  zoomToBox(box: WorldBox2D, marginRatio = 0.14): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const bw = Math.max(1e-3, box.maxX - box.minX);
    const bh = Math.max(1e-3, box.maxY - box.minY);
    this.centerX = (box.minX + box.maxX) / 2;
    this.centerY = (box.minY + box.maxY) / 2;
    this.pxPerUnit = Math.min(w / (bw * (1 + marginRatio)), h / (bh * (1 + marginRatio)));
    this.scheduleRender();
  }

  zoomToFit(): void {
    this.zoomToBox(this.defaultBounds, 0.24);
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left - rect.width / 2;
    const sy = clientY - rect.top - rect.height / 2;
    return {
      x: this.centerX + sx / this.pxPerUnit,
      y: this.centerY - sy / this.pxPerUnit,
    };
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2 + (wx - this.centerX) * this.pxPerUnit,
      y: rect.top + rect.height / 2 - (wy - this.centerY) * this.pxPerUnit,
    };
  }

  getLastRenderedCount(): number {
    return this.lastRenderedCount;
  }

  getCanvasSize(): { width: number; height: number } {
    return { width: this.canvas.width, height: this.canvas.height };
  }

  private scheduleRender(): void {
    if (this.rafPending || this.disposed) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      this.render();
    });
  }

  private render(): void {
    if (this.disposed) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const ctx = this.ctx;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const isDark = this.theme === 'dark';
    ctx.fillStyle = isDark ? '#0E1116' : '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    const halfWWorld = w / (2 * this.pxPerUnit);
    const halfHWorld = h / (2 * this.pxPerUnit);
    const vMinX = this.centerX - halfWWorld;
    const vMaxX = this.centerX + halfWWorld;
    const vMinY = this.centerY - halfHWorld;
    const vMaxY = this.centerY + halfHWorld;

    const toSX = (wx: number) => w / 2 + (wx - this.centerX) * this.pxPerUnit;
    const toSY = (wy: number) => h / 2 - (wy - this.centerY) * this.pxPerUnit;

    // Group lines by color for minimal state changes
    const byColor = new Map<string, C2DEntity[]>();
    let rendered = 0;

    for (const e of this.entities) {
      if (this.hiddenLayers.has(e.layer)) continue;
      // Viewport Frustum Culling
      if (e.maxX < vMinX || e.minX > vMaxX || e.maxY < vMinY || e.minY > vMaxY) {
        continue;
      }
      rendered++;
      let color = e.color;
      if (isDark && (color === '#111827' || color === '#000000')) {
        color = '#F1F5F9';
      } else if (!isDark && (color === '#FFFFFF' || color === '#F1F5F9')) {
        color = '#111827';
      }
      let bucket = byColor.get(color);
      if (!bucket) {
        bucket = [];
        byColor.set(color, bucket);
      }
      bucket.push(e);
    }

    this.lastRenderedCount = rendered;
    ctx.lineWidth = 1.15;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const [color, list] of byColor.entries()) {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const e of list) {
        if (e.kind === 'line' && e.x1 !== undefined && e.y1 !== undefined && e.x2 !== undefined && e.y2 !== undefined) {
          ctx.moveTo(toSX(e.x1), toSY(e.y1));
          ctx.lineTo(toSX(e.x2), toSY(e.y2));
        } else if (e.kind === 'polyline' && e.points && e.points.length >= 2) {
          ctx.moveTo(toSX(e.points[0].x), toSY(e.points[0].y));
          for (let i = 1; i < e.points.length; i++) {
            ctx.lineTo(toSX(e.points[i].x), toSY(e.points[i].y));
          }
          if (e.closed) {
            ctx.lineTo(toSX(e.points[0].x), toSY(e.points[0].y));
          }
        }
      }
      ctx.stroke();

      for (const e of list) {
        if (e.kind === 'circle' && e.cx !== undefined && e.cy !== undefined && e.r !== undefined) {
          const rPx = e.r * this.pxPerUnit;
          if (rPx < 0.5) continue;
          ctx.beginPath();
          ctx.arc(toSX(e.cx), toSY(e.cy), rPx, 0, Math.PI * 2);
          ctx.stroke();
        } else if (
          e.kind === 'arc' &&
          e.cx !== undefined &&
          e.cy !== undefined &&
          e.r !== undefined &&
          e.startAngle !== undefined &&
          e.endAngle !== undefined
        ) {
          const rPx = e.r * this.pxPerUnit;
          if (rPx < 0.5) continue;
          ctx.beginPath();
          ctx.arc(toSX(e.cx), toSY(e.cy), rPx, -e.endAngle, -e.startAngle);
          ctx.stroke();
        } else if (e.kind === 'text' && e.text && e.x1 !== undefined && e.y1 !== undefined && e.height !== undefined) {
          const fontPx = e.height * this.pxPerUnit;
          // Text LOD: skip only tiny sub-2px texts when zoomed far out
          if (fontPx < 2.0) continue;
          ctx.save();
          ctx.translate(toSX(e.x1), toSY(e.y1));
          if (e.rotation) ctx.rotate(-e.rotation);
          ctx.font = `500 ${Math.min(64, fontPx)}px Archivo, sans-serif`;
          ctx.fillText(e.text, 0, 0);
          ctx.restore();
        }
      }
    }
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) {
        const pts = Array.from(this.pointers.values());
        this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 1) {
        this.centerX -= dx / this.pxPerUnit;
        this.centerY += dy / this.pxPerUnit;
        this.scheduleRender();
      } else if (this.pointers.size === 2) {
        const pts = Array.from(this.pointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.lastPinchDist && this.lastPinchDist > 1) {
          const factor = dist / this.lastPinchDist;
          this.pxPerUnit = Math.max(0.005, Math.min(400, this.pxPerUnit * factor));
          this.scheduleRender();
        }
        this.lastPinchDist = dist;
      }
    });

    const endPointer = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.lastPinchDist = null;
    };
    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const before = this.screenToWorld(e.clientX, e.clientY);
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        this.pxPerUnit = Math.max(0.005, Math.min(400, this.pxPerUnit * factor));
        const after = this.screenToWorld(e.clientX, e.clientY);
        this.centerX += before.x - after.x;
        this.centerY += before.y - after.y;
        this.scheduleRender();
      },
      { passive: false }
    );
  }

  dispose(): void {
    this.disposed = true;
    this.canvas.remove();
  }
}
