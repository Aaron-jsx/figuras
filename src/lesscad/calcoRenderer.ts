import type { CalcoCategory, CalcoDrawable, CalcoSceneData, CalcoTileRegion } from './calcoModel';
import type { WorldBox2D } from './types';

export interface CalcoCameraState {
  centerX: number;
  centerY: number;
  pxPerUnit: number;
  rotationDeg: number;
  flipX: boolean;
}

export interface CalcoRenderStyle {
  principalWidthPx: number;
  auxiliarWidthPx: number;
  distinguishAux: boolean;
  auxOpacityMultiplier?: number;
  contrastPct: number;
  invertColors: boolean;
  useOriginalColors?: boolean;
  showAlignmentGuides: boolean;
  gridSpacingMm?: number;
  showRulers?: boolean;
  focusBox?: WorldBox2D | null;
  paperMarginCm: { widthCm: number; heightCm: number } | null;
  pxPerCm: number;
  visibleCats: Record<CalcoCategory, boolean>;
  hiddenLayers: Set<string>;
  activeTile: CalcoTileRegion | null;
  isLocked: boolean;
  selectionRect: { x1: number; y1: number; x2: number; y2: number } | null;
}

export interface CalcoPerfMetrics {
  extractTimeMs: number;
  buildPathsMs: number;
  lastFrameMs: number;
  fps: number;
  drawableCount: number;
  bucketCount: number;
  dprUsed: number;
}

interface CompiledBucket {
  category: CalcoCategory;
  layer: string;
  color: string;
  path: Path2D;
}

export class CalcoLightTableRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scene: CalcoSceneData | null = null;
  private buckets: CompiledBucket[] = [];
  private texts: Array<Extract<CalcoDrawable, { kind: 'text' }>> = [];

  private camera: CalcoCameraState = {
    centerX: 0,
    centerY: 0,
    pxPerUnit: 1,
    rotationDeg: 0,
    flipX: false,
  };

  private style: CalcoRenderStyle = {
    principalWidthPx: 1.6,
    auxiliarWidthPx: 1.0,
    distinguishAux: true,
    contrastPct: 100,
    invertColors: false,
    showAlignmentGuides: false,
    paperMarginCm: null,
    pxPerCm: 38,
    visibleCats: {
      principal: true,
      auxiliar: true,
      visibilidad: true,
      cotas: true,
      textos: true,
      marco: true,
    },
    hiddenLayers: new Set(),
    activeTile: null,
    isLocked: false,
    selectionRect: null,
  };

  private rafId: number | null = null;
  private lowPowerDevice: boolean;
  private perf: CalcoPerfMetrics = {
    extractTimeMs: 0,
    buildPathsMs: 0,
    lastFrameMs: 0,
    fps: 0,
    drawableCount: 0,
    bucketCount: 0,
    dprUsed: 1,
  };
  private frameTimestamps: number[] = [];
  private onCameraSync?: (cam: CalcoCameraState) => void;
  private rasterImg: HTMLImageElement | null = null;
  private rasterUrl: string | null = null;

  constructor(canvas: HTMLCanvasElement, onCameraSync?: (cam: CalcoCameraState) => void) {
    this.canvas = canvas;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d', {
        alpha: false,
        desynchronized: true,
        colorSpace: 'display-p3',
      } as CanvasRenderingContext2DSettings);
    } catch {
      ctx = null;
    }
    if (!ctx) {
      ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    }
    if (!ctx) throw new Error('Canvas 2D no disponible');
    this.ctx = ctx;
    this.onCameraSync = onCameraSync;

    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    const mem =
      typeof navigator !== 'undefined'
        ? (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8
        : 8;
    this.lowPowerDevice = cores <= 4 || mem <= 4;
  }

  public setScene(scene: CalcoSceneData): void {
    this.scene = scene;
    const t0 = performance.now();

    if (scene.rasterImageUrl) {
      if (this.rasterUrl !== scene.rasterImageUrl) {
        this.rasterUrl = scene.rasterImageUrl;
        const img = new Image();
        img.onload = () => {
          this.rasterImg = img;
          this.scheduleRender();
        };
        img.src = scene.rasterImageUrl;
      }
    } else {
      this.rasterUrl = null;
      this.rasterImg = null;
    }

    // Group geometry by (category, layer) into pre-compiled world-space Path2D objects
    const bucketMap = new Map<string, CompiledBucket>();
    const texts: Array<Extract<CalcoDrawable, { kind: 'text' }>> = [];

    const getBucket = (category: CalcoCategory, layer: string, color: string): Path2D => {
      const key = `${category}\0${layer}\0${color}`;
      let b = bucketMap.get(key);
      if (!b) {
        b = { category, layer, color, path: new Path2D() };
        bucketMap.set(key, b);
      }
      return b.path;
    };

    for (const d of scene.drawables) {
      if (d.kind === 'text') {
        texts.push(d);
        continue;
      }
      const p = getBucket(d.category, d.layer, d.color ?? '#111827');
      if (d.kind === 'line') {
        p.moveTo(d.x1, d.y1);
        p.lineTo(d.x2, d.y2);
      } else if (d.kind === 'polyline') {
        if (d.points.length < 2) continue;
        p.moveTo(d.points[0].x, d.points[0].y);
        for (let i = 1; i < d.points.length; i++) {
          p.lineTo(d.points[i].x, d.points[i].y);
        }
        if (d.closed) p.closePath();
      } else if (d.kind === 'circle') {
        if (d.r <= 0) continue;
        p.moveTo(d.cx + d.r, d.cy);
        p.arc(d.cx, d.cy, d.r, 0, Math.PI * 2);
      } else if (d.kind === 'arc') {
        if (d.r <= 0) continue;
        p.moveTo(d.cx + d.r * Math.cos(d.startAngle), d.cy + d.r * Math.sin(d.startAngle));
        p.arc(d.cx, d.cy, d.r, d.startAngle, d.endAngle);
      } else if (d.kind === 'ellipse') {
        p.ellipse(
          d.cx,
          d.cy,
          d.rx,
          d.ry,
          d.rotation,
          d.startAngle,
          d.endAngle
        );
      }
    }

    this.buckets = Array.from(bucketMap.values());
    this.texts = texts;

    const t1 = performance.now();
    this.perf.extractTimeMs = scene.extractTimeMs;
    this.perf.buildPathsMs = Math.round((t1 - t0) * 10) / 10;
    this.perf.drawableCount = scene.drawables.length;
    this.perf.bucketCount = this.buckets.length;
    this.scheduleRender();
  }

  public getCamera(): CalcoCameraState {
    return { ...this.camera };
  }

  public setCamera(next: Partial<CalcoCameraState>, syncUi = true): void {
    Object.assign(this.camera, next);
    this.scheduleRender();
    if (syncUi) this.onCameraSync?.({ ...this.camera });
  }

  public panByScreenDelta(dx: number, dy: number): void {
    const rad = (-this.camera.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rdx = dx * cos - dy * sin;
    const rdy = dx * sin + dy * cos;
    const signX = this.camera.flipX ? -1 : 1;

    this.camera.centerX -= (rdx * signX) / this.camera.pxPerUnit;
    this.camera.centerY += rdy / this.camera.pxPerUnit;
    this.scheduleRender();
  }

  public zoomAtScreenPoint(factor: number, clientX: number, clientY: number): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const sx = clientX - w / 2;
    const sy = clientY - h / 2;

    const oldScale = this.camera.pxPerUnit;
    const nextScale = Math.max(0.01, Math.min(250, oldScale * factor));
    if (nextScale === oldScale) return;

    // Keep world point under cursor fixed
    const rad = (-this.camera.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rx = sx * cos - sy * sin;
    const ry = sx * sin + sy * cos;
    const signX = this.camera.flipX ? -1 : 1;

    const worldX = this.camera.centerX + (rx * signX) / oldScale;
    const worldY = this.camera.centerY - ry / oldScale;

    this.camera.pxPerUnit = nextScale;
    this.camera.centerX = worldX - (rx * signX) / nextScale;
    this.camera.centerY = worldY + ry / nextScale;

    this.scheduleRender();
    this.onCameraSync?.({ ...this.camera });
  }

  public updateStyle(next: Partial<CalcoRenderStyle>): void {
    Object.assign(this.style, next);
    this.scheduleRender();
  }

  public fitBox(
    bounds: WorldBox2D,
    mode: 'contain' | 'width' | 'height' = 'contain',
    autoRotate = false,
    paddingPx = 12
  ): void {
    const w = Math.max(1, (this.canvas.clientWidth || window.innerWidth) - paddingPx * 2);
    const h = Math.max(1, (this.canvas.clientHeight || window.innerHeight) - paddingPx * 2);
    const bw = Math.max(1, bounds.maxX - bounds.minX);
    const bh = Math.max(1, bounds.maxY - bounds.minY);

    let rot = 0;
    let effBw = bw;
    let effBh = bh;

    if (autoRotate) {
      const screenLandscape = w >= h;
      const boxLandscape = bw >= bh;
      if (screenLandscape !== boxLandscape) {
        rot = 90;
        effBw = bh;
        effBh = bw;
      }
    }

    let scale: number;
    if (mode === 'width') {
      scale = w / effBw;
    } else if (mode === 'height') {
      scale = h / effBh;
    } else {
      scale = Math.min(w / effBw, h / effBh) * 0.96;
    }

    this.camera = {
      centerX: (bounds.minX + bounds.maxX) / 2,
      centerY: (bounds.minY + bounds.maxY) / 2,
      pxPerUnit: scale,
      rotationDeg: rot,
      flipX: this.camera.flipX,
    };
    this.scheduleRender();
    this.onCameraSync?.({ ...this.camera });
  }

  public screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const sx = clientX - w / 2;
    const sy = clientY - h / 2;
    const rad = (-this.camera.rotationDeg * Math.PI) / 180;
    const rx = sx * Math.cos(rad) - sy * Math.sin(rad);
    const ry = sx * Math.sin(rad) + sy * Math.cos(rad);
    const signX = this.camera.flipX ? -1 : 1;
    return {
      x: this.camera.centerX + (rx * signX) / this.camera.pxPerUnit,
      y: this.camera.centerY - ry / this.camera.pxPerUnit,
    };
  }

  public getPerfMetrics(): CalcoPerfMetrics {
    return { ...this.perf };
  }

  public scheduleRender(): void {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.renderNow();
    });
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.buckets = [];
    this.texts = [];
    this.scene = null;
  }

  public renderNow(): void {
    const t0 = performance.now();
    const dprCap = this.lowPowerDevice ? 1.5 : 2;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    this.perf.dprUsed = dpr;

    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const targetW = Math.max(1, Math.floor(w * dpr));
    const targetH = Math.max(1, Math.floor(h * dpr));

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Pure Light-Table Background (#FFFFFF or #000000 when inverted)
    ctx.fillStyle = this.style.invertColors ? '#000000' : '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    if (!this.scene) return;

    const alpha = Math.max(0.12, Math.min(1, this.style.contrastPct / 100));
    const inkRgb = this.style.invertColors ? '255, 255, 255' : '0, 0, 0';
    const auxMult = this.style.auxOpacityMultiplier ?? 0.55;
    const auxAlpha = this.style.distinguishAux ? Math.max(0.15, alpha * auxMult) : alpha;

    const { centerX, centerY, pxPerUnit, rotationDeg, flipX } = this.camera;

    // World-space transform for pre-compiled Path2D strokes
    ctx.save();
    ctx.translate(w / 2, h / 2);
    if (rotationDeg !== 0) ctx.rotate((rotationDeg * Math.PI) / 180);
    if (flipX) ctx.scale(-1, 1);
    ctx.scale(pxPerUnit, -pxPerUnit);
    ctx.translate(-centerX, -centerY);

    // Optional Focus Mode clip (isolates a selected figure/region without altering geometry)
    if (this.style.focusBox) {
      const fb = this.style.focusBox;
      ctx.beginPath();
      ctx.rect(
        fb.minX,
        fb.minY,
        Math.max(0.1, fb.maxX - fb.minX),
        Math.max(0.1, fb.maxY - fb.minY)
      );
      ctx.clip();
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (this.scene.rasterImageUrl && this.rasterImg) {
      const b = this.scene.bounds;
      const bw = Math.max(1, b.maxX - b.minX);
      const bh = Math.max(1, b.maxY - b.minY);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (this.style.invertColors) {
        ctx.filter = 'invert(1)';
      }
      ctx.translate(b.minX, b.maxY);
      ctx.scale(1, -1);
      ctx.drawImage(this.rasterImg, 0, 0, bw, bh);
      ctx.restore();
    }

    const basePrincipalW = this.style.principalWidthPx / pxPerUnit;
    const baseAuxW =
      (this.style.distinguishAux ? this.style.auxiliarWidthPx : this.style.principalWidthPx) /
      pxPerUnit;

    for (const bucket of this.buckets) {
      if (!this.style.visibleCats[bucket.category]) continue;
      if (this.style.hiddenLayers.has(bucket.layer)) continue;

      const isAux = bucket.category === 'auxiliar' && this.style.distinguishAux;
      ctx.lineWidth = isAux ? baseAuxW : basePrincipalW;

      if (this.style.useOriginalColors && !this.style.invertColors) {
        ctx.globalAlpha = isAux ? auxAlpha : alpha;
        ctx.strokeStyle = bucket.color;
      } else {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = isAux
          ? `rgba(${inkRgb}, ${auxAlpha})`
          : `rgba(${inkRgb}, ${alpha})`;
      }
      ctx.stroke(bucket.path);
    }
    ctx.globalAlpha = 1;

    // Texts with LOD + frustum culling
    if (this.style.visibleCats.textos && this.texts.length > 0) {
      // Compute approximate world viewport radius for fast culling
      const halfDiagWorld = Math.hypot(w / 2, h / 2) / pxPerUnit + 40;
      const minWX = centerX - halfDiagWorld;
      const maxWX = centerX + halfDiagWorld;
      const minWY = centerY - halfDiagWorld;
      const maxWY = centerY + halfDiagWorld;

      ctx.fillStyle = `rgba(${inkRgb}, ${alpha})`;
      let lastFontSize = -1;

      for (const t of this.texts) {
        if (this.style.hiddenLayers.has(t.layer)) continue;
        if (t.x < minWX || t.x > maxWX || t.y < minWY || t.y > maxWY) continue;
        const fontPx = t.height * pxPerUnit;
        if (fontPx < 4.5) continue;

        ctx.save();
        ctx.translate(t.x, t.y);
        if (t.rotation) ctx.rotate(t.rotation);
        // Flip Y back upright for text
        ctx.scale(flipX ? -1 / pxPerUnit : 1 / pxPerUnit, -1 / pxPerUnit);
        const clampedPx = Math.round(Math.min(72, fontPx));
        if (clampedPx !== lastFontSize) {
          ctx.font = `500 ${clampedPx}px Archivo, sans-serif`;
          lastFontSize = clampedPx;
        }
        ctx.fillText(t.text, 0, 0);
        ctx.restore();
      }
    }

    // Tile registration crosshairs (+) when tiling is enabled
    if (this.style.activeTile) {
      const tb = this.style.activeTile.bounds;
      const corners = [
        { x: tb.minX, y: tb.maxY },
        { x: tb.maxX, y: tb.maxY },
        { x: tb.minX, y: tb.minY },
        { x: tb.maxX, y: tb.minY },
      ];
      ctx.strokeStyle = this.style.invertColors
        ? 'rgba(96, 165, 250, 0.85)'
        : 'rgba(37, 99, 235, 0.8)';
      ctx.lineWidth = 1.6 / pxPerUnit;
      const arm = 14 / pxPerUnit;
      ctx.beginPath();
      for (const c of corners) {
        ctx.moveTo(c.x - arm, c.y);
        ctx.lineTo(c.x + arm, c.y);
        ctx.moveTo(c.x, c.y - arm);
        ctx.lineTo(c.x, c.y + arm);
      }
      ctx.stroke();
    }

    ctx.restore();

    // Screen-space overlays (ONLY when unlocked! Zero UI when locked)
    if (!this.style.isLocked) {
      // Calibrated mm/cm grid
      if (this.style.gridSpacingMm && this.style.gridSpacingMm > 0 && this.style.pxPerCm > 5) {
        const stepPx = (this.style.gridSpacingMm / 10) * this.style.pxPerCm;
        if (stepPx >= 6) {
          ctx.save();
          ctx.strokeStyle = this.style.invertColors
            ? 'rgba(148, 163, 184, 0.16)'
            : 'rgba(15, 23, 42, 0.08)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          const startX = (w / 2) % stepPx;
          for (let gx = startX; gx < w; gx += stepPx) {
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, h);
          }
          const startY = (h / 2) % stepPx;
          for (let gy = startY; gy < h; gy += stepPx) {
            ctx.moveTo(0, gy);
            ctx.lineTo(w, gy);
          }
          ctx.stroke();
          ctx.restore();
        }
      }

      // Calibrated physical edge rulers (cm & 5mm ticks)
      if (this.style.showRulers && this.style.pxPerCm > 10) {
        const pxCm = this.style.pxPerCm;
        ctx.save();
        ctx.fillStyle = this.style.invertColors ? 'rgba(15, 23, 42, 0.85)' : 'rgba(248, 250, 252, 0.9)';
        ctx.fillRect(0, 0, w, 20);
        ctx.fillRect(0, 0, 20, h);
        ctx.strokeStyle = this.style.invertColors ? 'rgba(255,255,255,0.4)' : 'rgba(15,23,42,0.35)';
        ctx.fillStyle = this.style.invertColors ? '#E2E8F0' : '#0F172A';
        ctx.font = '600 9px monospace';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let cm = 0; cm * pxCm < w; cm++) {
          const x = 20 + cm * pxCm;
          ctx.moveTo(x, 12);
          ctx.lineTo(x, 20);
          if (cm > 0) ctx.fillText(`${cm}`, x + 2, 10);
          const halfX = x + pxCm * 0.5;
          if (halfX < w) {
            ctx.moveTo(halfX, 15);
            ctx.lineTo(halfX, 20);
          }
        }
        for (let cm = 0; cm * pxCm < h; cm++) {
          const y = 20 + cm * pxCm;
          ctx.moveTo(12, y);
          ctx.lineTo(20, y);
          if (cm > 0) ctx.fillText(`${cm}`, 2, y + 8);
          const halfY = y + pxCm * 0.5;
          if (halfY < h) {
            ctx.moveTo(15, halfY);
            ctx.lineTo(20, halfY);
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      if (this.style.showAlignmentGuides) {
        ctx.save();
        ctx.strokeStyle = this.style.invertColors
          ? 'rgba(96, 165, 250, 0.25)'
          : 'rgba(37, 99, 235, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        // Center crosshairs
        ctx.moveTo(w / 2, 0);
        ctx.lineTo(w / 2, h);
        ctx.moveTo(0, h / 2);
        ctx.lineTo(w, h / 2);
        ctx.stroke();
        ctx.restore();
      }

      if (this.style.paperMarginCm) {
        const pw = this.style.paperMarginCm.widthCm * this.style.pxPerCm;
        const ph = this.style.paperMarginCm.heightCm * this.style.pxPerCm;
        const px = (w - pw) / 2;
        const py = (h - ph) / 2;
        ctx.save();
        ctx.strokeStyle = this.style.invertColors
          ? 'rgba(245, 158, 11, 0.6)'
          : 'rgba(217, 119, 6, 0.55)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([8, 5]);
        ctx.strokeRect(px, py, pw, ph);
        ctx.restore();
      }

      if (this.style.selectionRect) {
        const r = this.style.selectionRect;
        const rx = Math.min(r.x1, r.x2);
        const ry = Math.min(r.y1, r.y2);
        const rw = Math.abs(r.x2 - r.x1);
        const rh = Math.abs(r.y2 - r.y1);
        ctx.save();
        ctx.fillStyle = 'rgba(37, 99, 235, 0.1)';
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.restore();
      }
    }

    const t1 = performance.now();
    this.perf.lastFrameMs = Math.round((t1 - t0) * 100) / 100;
    this.frameTimestamps.push(t1);
    while (this.frameTimestamps.length > 0 && t1 - this.frameTimestamps[0] > 1000) {
      this.frameTimestamps.shift();
    }
    this.perf.fps = this.frameTimestamps.length;
  }
}
