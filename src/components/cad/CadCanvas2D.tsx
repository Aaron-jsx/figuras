import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Copy, Crosshair, Layers, Trash2 } from 'lucide-react';
import {
  dist2,
  entityLengthAndArea,
  extendLineToBoundaries,
  findBestSnap,
  getEntitiesBounds2D,
  getPolygonVertices,
  getRectCorners,
  hitTestEntity2D,
  mirrorEntity2D,
  moveEntity2D,
  rotateEntity2D,
  sampleArc,
  sampleEllipse,
  sampleSplinePoints,
  scaleEntity2D,
  trimLineWithBoundaries,
  uid,
} from '../../cad/geometry2d';
import type {
  CadDocument,
  CadEntity2D,
  CadSnapMatch,
  CadTool2D,
  Vec2,
} from '../../cad/types';

export interface CadCanvas2DProps {
  doc: CadDocument;
  tool: CadTool2D;
  selectedIds: string[];
  polygonSides: number;
  fitSeq: number;
  onSelectIds: (ids: string[]) => void;
  onCommitEntities: (
    nextEntities: CadEntity2D[],
    selectIds?: string[],
    statusMsg?: string,
  ) => void;
  onStatusChange: (msg: string) => void;
  onQuickExtrude?: () => void;
  onQuickGroup?: () => void;
  onQuickDelete?: () => void;
}

interface ContextMenuState {
  x: number;
  y: number;
  entityCount: number;
}

export function CadCanvas2D({
  doc,
  tool,
  selectedIds,
  polygonSides,
  fitSeq,
  onSelectIds,
  onCommitEntities,
  onStatusChange,
  onQuickExtrude,
  onQuickGroup,
  onQuickDelete,
}: CadCanvas2DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const coordsSpanRef = useRef<HTMLSpanElement | null>(null);
  const hintSpanRef = useRef<HTMLSpanElement | null>(null);

  // Camera state: screenX = width/2 + (worldX - cam.x) * cam.zoom
  // screenY = height/2 - (worldY - cam.y) * cam.zoom (+Y is up in CAD)
  const camRef = useRef({ x: 0, y: 0, zoom: 3.4 });
  const draftPtsRef = useRef<Vec2[]>([]);
  const cursorWorldRef = useRef<Vec2 | null>(null);
  const snapMatchRef = useRef<CadSnapMatch | null>(null);
  const isTouchRef = useRef(false);
  const drawRafRef = useRef<number>(0);
  const lastPinchEndMsRef = useRef<number>(0);

  const panStateRef = useRef<{
    active: boolean;
    button: number;
    startX: number;
    startY: number;
    camX: number;
    camY: number;
    movedPx: number;
  }>({ active: false, button: 0, startX: 0, startY: 0, camX: 0, camY: 0, movedPx: 0 });
  const marqueeRef = useRef<{
    active: boolean;
    startScreen: Vec2;
    curScreen: Vec2;
  } | null>(null);
  const activePointersRef = useRef<Map<number, Vec2>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number; mid: Vec2 } | null>(
    null,
  );
  const spaceHeldRef = useRef(false);

  const [draftCount, setDraftCount] = useState(0);
  const [pendingTextPos, setPendingTextPos] = useState<Vec2 | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [touchOffsetEnabled, setTouchOffsetEnabled] = useState(true);
  const [isTouchMode, setIsTouchMode] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const screenToWorld = useCallback((sx: number, sy: number): Vec2 => {
    const c = canvasRef.current;
    const w = c ? c.clientWidth : 800;
    const h = c ? c.clientHeight : 600;
    const cam = camRef.current;
    return {
      x: cam.x + (sx - w * 0.5) / cam.zoom,
      y: cam.y - (sy - h * 0.5) / cam.zoom,
    };
  }, []);

  const worldToScreen = useCallback((wx: number, wy: number): Vec2 => {
    const c = canvasRef.current;
    const w = c ? c.clientWidth : 800;
    const h = c ? c.clientHeight : 600;
    const cam = camRef.current;
    return {
      x: w * 0.5 + (wx - cam.x) * cam.zoom,
      y: h * 0.5 - (wy - cam.y) * cam.zoom,
    };
  }, []);

  const fitView = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const w = Math.max(200, c.clientWidth);
    const h = Math.max(200, c.clientHeight);
    const bounds = getEntitiesBounds2D(doc.entities2d);
    if (!bounds) {
      camRef.current = { x: 0, y: 0, zoom: 3.4 };
      return;
    }
    const spanX = Math.max(20, bounds.maxX - bounds.minX);
    const spanY = Math.max(20, bounds.maxY - bounds.minY);
    const zoom = Math.max(0.25, Math.min(28, Math.min((w * 0.72) / spanX, (h * 0.72) / spanY)));
    camRef.current = {
      x: (bounds.minX + bounds.maxX) * 0.5,
      y: (bounds.minY + bounds.maxY) * 0.5,
      zoom,
    };
  }, [doc.entities2d]);

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w < 2 || h < 2) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Drafting paper background
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, w, h);

    const cam = camRef.current;
    const step = Math.max(1, doc.gridSpacing);
    const pxPerStep = step * cam.zoom;
    const minorStep = pxPerStep < 14 ? step * 5 : step;
    const majorStep = minorStep * 5;

    const worldLeft = cam.x - (w * 0.5) / cam.zoom;
    const worldRight = cam.x + (w * 0.5) / cam.zoom;
    const worldBottom = cam.y - (h * 0.5) / cam.zoom;
    const worldTop = cam.y + (h * 0.5) / cam.zoom;

    // Minor grid
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.045)';
    ctx.beginPath();
    const startX = Math.floor(worldLeft / minorStep) * minorStep;
    for (let x = startX; x <= worldRight; x += minorStep) {
      const sx = w * 0.5 + (x - cam.x) * cam.zoom;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    const startY = Math.floor(worldBottom / minorStep) * minorStep;
    for (let y = startY; y <= worldTop; y += minorStep) {
      const sy = h * 0.5 - (y - cam.y) * cam.zoom;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();

    // Major grid
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.09)';
    ctx.beginPath();
    const mStartX = Math.floor(worldLeft / majorStep) * majorStep;
    for (let x = mStartX; x <= worldRight; x += majorStep) {
      const sx = w * 0.5 + (x - cam.x) * cam.zoom;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    const mStartY = Math.floor(worldBottom / majorStep) * majorStep;
    for (let y = mStartY; y <= worldTop; y += majorStep) {
      const sy = h * 0.5 - (y - cam.y) * cam.zoom;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();

    // Origin Axes (X red, Y green)
    const orig = worldToScreen(0, 0);
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.45)';
    ctx.beginPath();
    ctx.moveTo(0, orig.y);
    ctx.lineTo(w, orig.y);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(22, 163, 74, 0.45)';
    ctx.beginPath();
    ctx.moveTo(orig.x, 0);
    ctx.lineTo(orig.x, h);
    ctx.stroke();

    // Entities by layer order
    const layerMap = new Map(doc.layers.map((l) => [l.id, l]));
    const selectedSet = new Set(selectedIds);

    for (const ent of doc.entities2d) {
      const layer = layerMap.get(ent.layerId);
      if (layer && !layer.visible) continue;
      const isSel = selectedSet.has(ent.id);
      const baseColor = ent.color ?? layer?.color ?? '#0B0F19';
      ctx.strokeStyle = isSel ? '#1E40AF' : baseColor;
      ctx.fillStyle = isSel ? '#1E40AF' : baseColor;
      ctx.lineWidth = (ent.lineWidth ?? layer?.lineWidth ?? 1.5) + (isSel ? 1.4 : 0);
      ctx.setLineDash(isSel ? [6, 3] : []);

      if (ent.type === 'line') {
        const a = worldToScreen(ent.a.x, ent.a.y);
        const b = worldToScreen(ent.b.x, ent.b.y);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (ent.type === 'polyline') {
        if (ent.points.length >= 2) {
          ctx.beginPath();
          const p0 = worldToScreen(ent.points[0].x, ent.points[0].y);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < ent.points.length; i++) {
            const p = worldToScreen(ent.points[i].x, ent.points[i].y);
            ctx.lineTo(p.x, p.y);
          }
          if (ent.closed) ctx.closePath();
          ctx.stroke();
        }
      } else if (ent.type === 'rect') {
        const corners = getRectCorners(ent).map((p) => worldToScreen(p.x, p.y));
        ctx.beginPath();
        ctx.moveTo(corners[0].x, corners[0].y);
        for (let i = 1; i < corners.length; i++) ctx.lineTo(corners[i].x, corners[i].y);
        ctx.closePath();
        ctx.stroke();
      } else if (ent.type === 'polygon') {
        const verts = getPolygonVertices(ent).map((p) => worldToScreen(p.x, p.y));
        if (verts.length >= 3) {
          ctx.beginPath();
          ctx.moveTo(verts[0].x, verts[0].y);
          for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
          ctx.closePath();
          ctx.stroke();
        }
      } else if (ent.type === 'circle') {
        const c = worldToScreen(ent.center.x, ent.center.y);
        ctx.beginPath();
        ctx.arc(c.x, c.y, ent.radius * cam.zoom, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ent.type === 'arc') {
        const pts = sampleArc(ent, 32).map((p) => worldToScreen(p.x, p.y));
        if (pts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
        }
      } else if (ent.type === 'ellipse') {
        const pts = sampleEllipse(ent.center, ent.rx, ent.ry, ent.rotation, 48).map((p) =>
          worldToScreen(p.x, p.y),
        );
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.stroke();
      } else if (ent.type === 'bezier') {
        const pts = sampleSplinePoints(ent.points, Boolean(ent.closed), 16).map((p) =>
          worldToScreen(p.x, p.y),
        );
        if (pts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          if (ent.closed) ctx.closePath();
          ctx.stroke();
        }
      } else if (ent.type === 'text') {
        const pos = worldToScreen(ent.position.x, ent.position.y);
        const pxSize = Math.max(10, Math.min(48, ent.fontSize * cam.zoom));
        ctx.font = `600 ${pxSize}px "Archivo", sans-serif`;
        ctx.fillText(ent.text, pos.x, pos.y);
      } else if (ent.type === 'dimension') {
        const a = worldToScreen(ent.a.x, ent.a.y);
        const b = worldToScreen(ent.b.x, ent.b.y);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const offPx = ent.offset * cam.zoom;
        const da = { x: a.x + nx * offPx, y: a.y + ny * offPx };
        const db = { x: b.x + nx * offPx, y: b.y + ny * offPx };
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(da.x, da.y);
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(db.x, db.y);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(da.x, da.y);
        ctx.lineTo(db.x, db.y);
        ctx.stroke();

        const distVal = dist2(ent.a, ent.b);
        const label = ent.labelOverride ?? `${distVal.toFixed(1)} ${doc.units}`;
        ctx.font = '600 11px "JetBrains Mono", monospace';
        const mx = (da.x + db.x) * 0.5;
        const my = (da.y + db.y) * 0.5;
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.fillRect(mx - tw * 0.5 - 4, my - 8, tw + 8, 16);
        ctx.fillStyle = isSel ? '#1E40AF' : '#0F766E';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, mx, my);
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
      } else if (ent.type === 'hatch') {
        const bnd = ent.boundary.map((p) => worldToScreen(p.x, p.y));
        if (bnd.length >= 3) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(bnd[0].x, bnd[0].y);
          for (let i = 1; i < bnd.length; i++) ctx.lineTo(bnd[i].x, bnd[i].y);
          ctx.closePath();
          ctx.clip();

          if (ent.pattern === 'solid') {
            ctx.globalAlpha = ent.opacity * 0.45;
            ctx.fillRect(0, 0, w, h);
          } else {
            ctx.globalAlpha = ent.opacity;
            ctx.lineWidth = 1;
            const minX = Math.min(...bnd.map((p) => p.x));
            const maxX = Math.max(...bnd.map((p) => p.x));
            const minY = Math.min(...bnd.map((p) => p.y));
            const maxY = Math.max(...bnd.map((p) => p.y));
            const sp = Math.max(6, ent.spacing * cam.zoom);
            ctx.beginPath();
            if (ent.pattern === 'horizontal') {
              for (let y = minY; y <= maxY; y += sp) {
                ctx.moveTo(minX, y);
                ctx.lineTo(maxX, y);
              }
            } else {
              const span = maxY - minY;
              for (let x = minX - span; x <= maxX + span; x += sp) {
                ctx.moveTo(x, maxY);
                ctx.lineTo(x + span, minY);
                if (ent.pattern === 'cross') {
                  ctx.moveTo(x, minY);
                  ctx.lineTo(x + span, maxY);
                }
              }
            }
            ctx.stroke();
          }
          ctx.restore();
        }
      }
      ctx.setLineDash([]);
    }

    // Active draft preview
    const draft = draftPtsRef.current;
    const curW = snapMatchRef.current?.point ?? cursorWorldRef.current;
    if (draft.length > 0 && curW) {
      const pts = [...draft, curW].map((p) => worldToScreen(p.x, p.y));
      ctx.save();
      ctx.strokeStyle = '#1E40AF';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      if (tool === 'circle' && draft.length === 1) {
        const c = worldToScreen(draft[0].x, draft[0].y);
        const r = dist2(draft[0], curW) * cam.zoom;
        ctx.beginPath();
        ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (tool === 'rect' && draft.length === 1) {
        const a = worldToScreen(draft[0].x, draft[0].y);
        const b = worldToScreen(curW.x, curW.y);
        ctx.strokeRect(
          Math.min(a.x, b.x),
          Math.min(a.y, b.y),
          Math.abs(b.x - a.x),
          Math.abs(b.y - a.y),
        );
      } else if (tool === 'polygon' && draft.length === 1) {
        const r = dist2(draft[0], curW);
        const rot = Math.atan2(curW.y - draft[0].y, curW.x - draft[0].x);
        const verts = getPolygonVertices({
          id: 'p',
          type: 'polygon',
          layerId: '0',
          center: draft[0],
          radius: r,
          sides: polygonSides,
          rotation: rot,
        }).map((p) => worldToScreen(p.x, p.y));
        ctx.beginPath();
        ctx.moveTo(verts[0].x, verts[0].y);
        for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
        ctx.closePath();
        ctx.stroke();
      } else if (tool === 'ellipse' && draft.length === 1) {
        const c = worldToScreen(draft[0].x, draft[0].y);
        const rx = Math.max(2, Math.abs(curW.x - draft[0].x) * cam.zoom);
        const ry = Math.max(2, Math.abs(curW.y - draft[0].y) * cam.zoom);
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Marquee selection box
    if (marqueeRef.current?.active) {
      const m = marqueeRef.current;
      const x = Math.min(m.startScreen.x, m.curScreen.x);
      const y = Math.min(m.startScreen.y, m.curScreen.y);
      const mw = Math.abs(m.curScreen.x - m.startScreen.x);
      const mh = Math.abs(m.curScreen.y - m.startScreen.y);
      ctx.fillStyle = 'rgba(30, 64, 175, 0.1)';
      ctx.strokeStyle = '#1E40AF';
      ctx.lineWidth = 1.2;
      ctx.fillRect(x, y, mw, mh);
      ctx.strokeRect(x, y, mw, mh);
    }

    // OSNAP marker glyph
    if (snapMatchRef.current && tool !== 'select') {
      const sp = worldToScreen(snapMatchRef.current.point.x, snapMatchRef.current.point.y);
      ctx.save();
      ctx.strokeStyle = '#0F766E';
      ctx.lineWidth = 2;
      if (snapMatchRef.current.kind === 'center') {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
        ctx.stroke();
      } else if (snapMatchRef.current.kind === 'intersection') {
        ctx.beginPath();
        ctx.moveTo(sp.x - 5, sp.y - 5);
        ctx.lineTo(sp.x + 5, sp.y + 5);
        ctx.moveTo(sp.x + 5, sp.y - 5);
        ctx.lineTo(sp.x - 5, sp.y + 5);
        ctx.stroke();
      } else {
        ctx.strokeRect(sp.x - 5, sp.y - 5, 10, 10);
      }
      ctx.restore();
    }

    ctx.restore();
  }, [doc, selectedIds, tool, polygonSides, worldToScreen]);

  const scheduleDraw = useCallback(() => {
    if (drawRafRef.current) return;
    drawRafRef.current = requestAnimationFrame(() => {
      drawRafRef.current = 0;
      drawCanvas();
    });
  }, [drawCanvas]);

  useEffect(() => {
    fitView();
    scheduleDraw();
  }, [fitSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    scheduleDraw();
  }, [scheduleDraw]);

  useEffect(() => {
    return () => {
      if (drawRafRef.current) cancelAnimationFrame(drawRafRef.current);
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => scheduleDraw());
    ro.observe(el);
    return () => ro.disconnect();
  }, [scheduleDraw]);

  // Clear draft when tool changes
  useEffect(() => {
    draftPtsRef.current = [];
    setDraftCount(0);
    setPendingTextPos(null);
    setContextMenu(null);
    scheduleDraw();
  }, [tool, scheduleDraw]);

  const finishMultiPointDraft = useCallback(() => {
    const pts = draftPtsRef.current;
    if (pts.length < 2) {
      draftPtsRef.current = [];
      setDraftCount(0);
      scheduleDraw();
      return;
    }
    if (tool === 'polyline') {
      const nextEnt: CadEntity2D = {
        id: uid('pl'),
        type: 'polyline',
        layerId: doc.activeLayerId,
        points: [...pts],
        closed: pts.length >= 3 && dist2(pts[0], pts[pts.length - 1]) < doc.gridSpacing * 0.6,
      };
      onCommitEntities([...doc.entities2d, nextEnt], [nextEnt.id], 'Polilínea creada');
    } else if (tool === 'bezier') {
      const nextEnt: CadEntity2D = {
        id: uid('spl'),
        type: 'bezier',
        layerId: doc.activeLayerId,
        points: [...pts],
      };
      onCommitEntities([...doc.entities2d, nextEnt], [nextEnt.id], 'Curva Spline creada');
    } else if (tool === 'hatch' && pts.length >= 3) {
      const nextEnt: CadEntity2D = {
        id: uid('hatch'),
        type: 'hatch',
        layerId: doc.activeLayerId,
        boundary: [...pts],
        pattern: 'diagonal',
        spacing: Math.max(4, doc.gridSpacing * 0.6),
        opacity: 0.45,
      };
      onCommitEntities([...doc.entities2d, nextEnt], [nextEnt.id], 'Sombreado creado');
    }
    draftPtsRef.current = [];
    setDraftCount(0);
    scheduleDraw();
  }, [tool, doc.activeLayerId, doc.entities2d, doc.gridSpacing, onCommitEntities, scheduleDraw]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeldRef.current = true;
      if (e.key === 'Escape') {
        draftPtsRef.current = [];
        setDraftCount(0);
        setPendingTextPos(null);
        setContextMenu(null);
        scheduleDraw();
        onStatusChange('Operación cancelada');
      }
      if (e.key === 'Enter' && (tool === 'polyline' || tool === 'bezier' || tool === 'hatch')) {
        finishMultiPointDraft();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeldRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [scheduleDraw, finishMultiPointDraft, onStatusChange, tool]);

  const handlePointClick = (worldPt: Vec2, shiftKey: boolean) => {
    const tol = 10 / camRef.current.zoom;
    const hit = doc.entities2d.find((ent) => {
      const layer = doc.layers.find((l) => l.id === ent.layerId);
      if (layer && !layer.visible) return false;
      return hitTestEntity2D(ent, worldPt, tol);
    });

    if (tool === 'select') {
      if (!hit) {
        if (!shiftKey) onSelectIds([]);
        return;
      }
      if (shiftKey) {
        onSelectIds(
          selectedIds.includes(hit.id)
            ? selectedIds.filter((id) => id !== hit.id)
            : [...selectedIds, hit.id],
        );
      } else {
        onSelectIds([hit.id]);
        const stats = entityLengthAndArea(hit);
        onStatusChange(
          `Seleccionado (${hit.type}) · Long: ${stats.length.toFixed(1)} ${doc.units}${stats.area > 0.01 ? ` · Área: ${stats.area.toFixed(1)} ${doc.units}²` : ''}`,
        );
      }
      return;
    }

    if (tool === 'trim') {
      if (!hit || hit.type !== 'line') {
        onStatusChange('Haz clic sobre una línea que cruce otro elemento para recortar.');
        return;
      }
      const res = trimLineWithBoundaries(hit, worldPt, doc.entities2d);
      if (!res) {
        onStatusChange('No hay intersecciones en esa línea para recortar.');
        return;
      }
      const next = doc.entities2d.flatMap((e) => (e.id === hit.id ? res : [e]));
      onCommitEntities(next, [], 'Línea recortada');
      return;
    }

    if (tool === 'extend') {
      if (!hit || hit.type !== 'line') {
        onStatusChange('Haz clic cerca del extremo de una línea para extender.');
        return;
      }
      const ext = extendLineToBoundaries(hit, worldPt, doc.entities2d);
      if (!ext) {
        onStatusChange('No se encontró borde límite en dirección de extensión.');
        return;
      }
      const next = doc.entities2d.map((e) => (e.id === hit.id ? ext : e));
      onCommitEntities(next, [ext.id], 'Línea extendida hasta límite');
      return;
    }

    if (tool === 'text') {
      setPendingTextPos(worldPt);
      setTextDraft('');
      return;
    }

    // Modify tools requiring selection
    if (
      tool === 'move' ||
      tool === 'copy' ||
      tool === 'rotate' ||
      tool === 'scale' ||
      tool === 'mirror'
    ) {
      if (selectedIds.length === 0) {
        if (hit) {
          onSelectIds([hit.id]);
          onStatusChange('Elemento seleccionado. Marca ahora el punto base.');
        } else {
          onStatusChange('Primero selecciona al menos una entidad.');
        }
        return;
      }
      const draft = draftPtsRef.current;
      if (draft.length === 0) {
        draftPtsRef.current = [worldPt];
        setDraftCount(1);
        onStatusChange('Marca el punto destino / ángulo / escala.');
        return;
      }
      const p0 = draft[0];
      const selSet = new Set(selectedIds);
      const targets = doc.entities2d.filter((e) => selSet.has(e.id));
      let nextList = [...doc.entities2d];
      const newIds: string[] = [];

      if (tool === 'move') {
        const delta = { x: worldPt.x - p0.x, y: worldPt.y - p0.y };
        nextList = nextList.map((e) => (selSet.has(e.id) ? moveEntity2D(e, delta) : e));
        onCommitEntities(nextList, selectedIds, 'Selección desplazada');
      } else if (tool === 'copy') {
        const delta = { x: worldPt.x - p0.x, y: worldPt.y - p0.y };
        const clones = targets.map((e) => {
          const moved = moveEntity2D(e, delta);
          const id = uid(e.type);
          newIds.push(id);
          return { ...moved, id };
        });
        onCommitEntities([...nextList, ...clones], newIds, `${clones.length} copia(s) creada(s)`);
      } else if (tool === 'rotate') {
        const angle = Math.atan2(worldPt.y - p0.y, worldPt.x - p0.x);
        nextList = nextList.map((e) =>
          selSet.has(e.id) ? rotateEntity2D(e, p0, angle) : e,
        );
        onCommitEntities(
          nextList,
          selectedIds,
          `Rotado ${((angle * 180) / Math.PI).toFixed(1)}°`,
        );
      } else if (tool === 'scale') {
        const d = dist2(p0, worldPt);
        const factor = Math.max(0.1, d / Math.max(5, doc.gridSpacing * 2));
        nextList = nextList.map((e) =>
          selSet.has(e.id) ? scaleEntity2D(e, p0, factor) : e,
        );
        onCommitEntities(nextList, selectedIds, `Escalado ×${factor.toFixed(2)}`);
      } else if (tool === 'mirror') {
        const mirrored = targets.map((e) => {
          const m = mirrorEntity2D(e, p0, worldPt);
          const id = uid(e.type);
          newIds.push(id);
          return { ...m, id };
        });
        onCommitEntities([...nextList, ...mirrored], newIds, 'Simetría reflejada creada');
      }
      draftPtsRef.current = [];
      setDraftCount(0);
      return;
    }

    // Drawing tools
    const draft = draftPtsRef.current;
    if (tool === 'line') {
      if (draft.length === 0) {
        draftPtsRef.current = [worldPt];
        setDraftCount(1);
      } else {
        const line: CadEntity2D = {
          id: uid('ln'),
          type: 'line',
          layerId: doc.activeLayerId,
          a: draft[0],
          b: worldPt,
        };
        onCommitEntities(
          [...doc.entities2d, line],
          [line.id],
          `Línea (${dist2(draft[0], worldPt).toFixed(1)} ${doc.units})`,
        );
        draftPtsRef.current = [];
        setDraftCount(0);
      }
      return;
    }

    if (tool === 'circle') {
      if (draft.length === 0) {
        draftPtsRef.current = [worldPt];
        setDraftCount(1);
      } else {
        const r = Math.max(0.5, dist2(draft[0], worldPt));
        const circ: CadEntity2D = {
          id: uid('circ'),
          type: 'circle',
          layerId: doc.activeLayerId,
          center: draft[0],
          radius: r,
        };
        onCommitEntities([...doc.entities2d, circ], [circ.id], `Círculo R=${r.toFixed(1)} ${doc.units}`);
        draftPtsRef.current = [];
        setDraftCount(0);
      }
      return;
    }

    if (tool === 'arc') {
      if (draft.length < 2) {
        draftPtsRef.current = [...draft, worldPt];
        setDraftCount(draftPtsRef.current.length);
      } else {
        const [center, startPt] = draft;
        const r = Math.max(0.5, dist2(center, startPt));
        const arc: CadEntity2D = {
          id: uid('arc'),
          type: 'arc',
          layerId: doc.activeLayerId,
          center,
          radius: r,
          startAngle: Math.atan2(startPt.y - center.y, startPt.x - center.x),
          endAngle: Math.atan2(worldPt.y - center.y, worldPt.x - center.x),
        };
        onCommitEntities([...doc.entities2d, arc], [arc.id], 'Arco creado');
        draftPtsRef.current = [];
        setDraftCount(0);
      }
      return;
    }

    if (tool === 'ellipse') {
      if (draft.length === 0) {
        draftPtsRef.current = [worldPt];
        setDraftCount(1);
      } else {
        const ell: CadEntity2D = {
          id: uid('ell'),
          type: 'ellipse',
          layerId: doc.activeLayerId,
          center: draft[0],
          rx: Math.max(1, Math.abs(worldPt.x - draft[0].x)),
          ry: Math.max(1, Math.abs(worldPt.y - draft[0].y)),
          rotation: 0,
        };
        onCommitEntities([...doc.entities2d, ell], [ell.id], 'Elipse creada');
        draftPtsRef.current = [];
        setDraftCount(0);
      }
      return;
    }

    if (tool === 'rect') {
      if (draft.length === 0) {
        draftPtsRef.current = [worldPt];
        setDraftCount(1);
      } else {
        const x = Math.min(draft[0].x, worldPt.x);
        const y = Math.min(draft[0].y, worldPt.y);
        const w = Math.max(0.5, Math.abs(worldPt.x - draft[0].x));
        const h = Math.max(0.5, Math.abs(worldPt.y - draft[0].y));
        const rect: CadEntity2D = {
          id: uid('rect'),
          type: 'rect',
          layerId: doc.activeLayerId,
          x,
          y,
          width: w,
          height: h,
        };
        onCommitEntities(
          [...doc.entities2d, rect],
          [rect.id],
          `Rectángulo ${w.toFixed(1)}×${h.toFixed(1)} ${doc.units}`,
        );
        draftPtsRef.current = [];
        setDraftCount(0);
      }
      return;
    }

    if (tool === 'polygon') {
      if (draft.length === 0) {
        draftPtsRef.current = [worldPt];
        setDraftCount(1);
      } else {
        const poly: CadEntity2D = {
          id: uid('poly'),
          type: 'polygon',
          layerId: doc.activeLayerId,
          center: draft[0],
          radius: Math.max(1, dist2(draft[0], worldPt)),
          sides: polygonSides,
          rotation: Math.atan2(worldPt.y - draft[0].y, worldPt.x - draft[0].x),
        };
        onCommitEntities([...doc.entities2d, poly], [poly.id], `Polígono ${polygonSides} lados creado`);
        draftPtsRef.current = [];
        setDraftCount(0);
      }
      return;
    }

    if (tool === 'dimension') {
      if (draft.length === 0) {
        draftPtsRef.current = [worldPt];
        setDraftCount(1);
      } else {
        const dim: CadEntity2D = {
          id: uid('dim'),
          type: 'dimension',
          layerId: doc.activeLayerId,
          a: draft[0],
          b: worldPt,
          offset: 10,
        };
        onCommitEntities([...doc.entities2d, dim], [dim.id], `Cota ${dist2(draft[0], worldPt).toFixed(2)} ${doc.units}`);
        draftPtsRef.current = [];
        setDraftCount(0);
      }
      return;
    }

    if (tool === 'measure') {
      if (draft.length === 0) {
        draftPtsRef.current = [worldPt];
        setDraftCount(1);
      } else {
        const d = dist2(draft[0], worldPt);
        const dx = worldPt.x - draft[0].x;
        const dy = worldPt.y - draft[0].y;
        const ang = ((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1);
        onStatusChange(
          `Medición: Dist = ${d.toFixed(2)} ${doc.units} | ΔX = ${dx.toFixed(1)} | ΔY = ${dy.toFixed(1)} | Áng = ${ang}°`,
        );
        draftPtsRef.current = [];
        setDraftCount(0);
      }
      return;
    }

    if (tool === 'polyline' || tool === 'bezier' || tool === 'hatch') {
      draftPtsRef.current = [...draft, worldPt];
      setDraftCount(draftPtsRef.current.length);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setContextMenu(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const isTouch = e.pointerType === 'touch';
    isTouchRef.current = isTouch;
    if (isTouch && !isTouchMode) setIsTouchMode(true);
    activePointersRef.current.set(e.pointerId, { x: sx, y: sy });

    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      pinchStartRef.current = {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1,
        zoom: camRef.current.zoom,
        mid: { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 },
      };
      marqueeRef.current = null;
      return;
    }

    if (e.button === 1 || e.button === 2 || spaceHeldRef.current) {
      panStateRef.current = {
        active: true,
        button: e.button,
        startX: sx,
        startY: sy,
        camX: camRef.current.x,
        camY: camRef.current.y,
        movedPx: 0,
      };
      return;
    }

    if (tool === 'select' && e.button === 0) {
      marqueeRef.current = {
        active: true,
        startScreen: { x: sx, y: sy },
        curScreen: { x: sx, y: sy },
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const touchOffset = e.pointerType === 'touch' && touchOffsetEnabled ? -28 : 0;
    activePointersRef.current.set(e.pointerId, { x: sx, y: sy });

    // 2-finger pinch zoom + pan
    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const curDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const curMid = {
        x: (pts[0].x + pts[1].x) * 0.5,
        y: (pts[0].y + pts[1].y) * 0.5,
      };
      const ratio = curDist / pinchStartRef.current.dist;
      camRef.current.zoom = Math.max(0.2, Math.min(40, pinchStartRef.current.zoom * ratio));
      camRef.current.x -= (curMid.x - pinchStartRef.current.mid.x) / camRef.current.zoom;
      camRef.current.y += (curMid.y - pinchStartRef.current.mid.y) / camRef.current.zoom;
      pinchStartRef.current.mid = curMid;
      scheduleDraw();
      return;
    }

    if (panStateRef.current.active) {
      const dx = sx - panStateRef.current.startX;
      const dy = sy - panStateRef.current.startY;
      panStateRef.current.movedPx = Math.max(panStateRef.current.movedPx, Math.hypot(dx, dy));
      camRef.current.x = panStateRef.current.camX - dx / camRef.current.zoom;
      camRef.current.y = panStateRef.current.camY + dy / camRef.current.zoom;
      scheduleDraw();
      return;
    }

    if (marqueeRef.current?.active) {
      marqueeRef.current.curScreen = { x: sx, y: sy };
      scheduleDraw();
      return;
    }

    const rawWorld = screenToWorld(sx, sy + touchOffset);
    const tolWorld = 12 / camRef.current.zoom;
    const basePt = draftPtsRef.current[draftPtsRef.current.length - 1] ?? null;
    const snap = findBestSnap(
      rawWorld,
      doc.entities2d,
      doc.layers,
      doc.snap,
      doc.gridSpacing,
      tolWorld,
      basePt,
    );
    const activeW = snap ? snap.point : rawWorld;
    cursorWorldRef.current = activeW;
    snapMatchRef.current = snap;

    // Direct DOM update instead of 60-120Hz React setState
    if (coordsSpanRef.current) {
      coordsSpanRef.current.textContent = `X: ${activeW.x.toFixed(1)} · Y: ${activeW.y.toFixed(1)} ${doc.units}`;
    }
    if (hintSpanRef.current) {
      const hint = basePt
        ? `(${`D=${dist2(basePt, activeW).toFixed(1)} ${doc.units}${snap ? ` · ${snap.label}` : ''}`})`
        : snap
          ? `(${snap.label})`
          : '';
      hintSpanRef.current.textContent = hint;
    }
    scheduleDraw();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const touchOffset = e.pointerType === 'touch' && touchOffsetEnabled ? -28 : 0;
    activePointersRef.current.delete(e.pointerId);

    if (pinchStartRef.current && activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
      lastPinchEndMsRef.current = performance.now();
      return;
    }

    // Accidental tap guard right after lifting a 2-finger gesture
    if (e.pointerType === 'touch' && performance.now() - lastPinchEndMsRef.current < 180) {
      marqueeRef.current = null;
      panStateRef.current.active = false;
      return;
    }

    if (panStateRef.current.active) {
      const wasRightClick =
        panStateRef.current.button === 2 && panStateRef.current.movedPx < 5;
      panStateRef.current.active = false;
      if (wasRightClick) {
        // Select entity under cursor if not already selected
        const worldPt = screenToWorld(sx, sy);
        const tol = 10 / camRef.current.zoom;
        const hit = doc.entities2d.find((ent) => {
          const layer = doc.layers.find((l) => l.id === ent.layerId);
          if (layer && !layer.visible) return false;
          return hitTestEntity2D(ent, worldPt, tol);
        });
        let count = selectedIds.length;
        if (hit && !selectedIds.includes(hit.id)) {
          onSelectIds([hit.id]);
          count = 1;
        }
        setContextMenu({
          x: Math.min(rect.width - 180, Math.max(8, sx)),
          y: Math.min(rect.height - 210, Math.max(8, sy)),
          entityCount: count,
        });
      }
      return;
    }

    if (marqueeRef.current?.active) {
      const m = marqueeRef.current;
      marqueeRef.current = null;
      const dragDist = Math.hypot(m.curScreen.x - m.startScreen.x, m.curScreen.y - m.startScreen.y);
      if (dragDist > 8) {
        const w1 = screenToWorld(m.startScreen.x, m.startScreen.y);
        const w2 = screenToWorld(m.curScreen.x, m.curScreen.y);
        const minX = Math.min(w1.x, w2.x);
        const maxX = Math.max(w1.x, w2.x);
        const minY = Math.min(w1.y, w2.y);
        const maxY = Math.max(w1.y, w2.y);
        const boxIds = doc.entities2d
          .filter((ent) => {
            const b = getEntitiesBounds2D([ent]);
            if (!b) return false;
            return b.maxX >= minX && b.minX <= maxX && b.maxY >= minY && b.minY <= maxY;
          })
          .map((e2) => e2.id);
        onSelectIds(boxIds);
        onStatusChange(`${boxIds.length} entidad(es) seleccionadas`);
        scheduleDraw();
        return;
      }
    }

    if (e.button === 0) {
      const rawWorld = screenToWorld(sx, sy + touchOffset);
      const tolWorld = 12 / camRef.current.zoom;
      const basePt = draftPtsRef.current[draftPtsRef.current.length - 1] ?? null;
      const snap = findBestSnap(
        rawWorld,
        doc.entities2d,
        doc.layers,
        doc.snap,
        doc.gridSpacing,
        tolWorld,
        basePt,
      );
      handlePointClick(snap ? snap.point : rawWorld, e.shiftKey);
      scheduleDraw();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    setContextMenu(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = screenToWorld(sx, sy);
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    camRef.current.zoom = Math.max(0.2, Math.min(45, camRef.current.zoom * factor));
    const after = screenToWorld(sx, sy);
    camRef.current.x += before.x - after.x;
    camRef.current.y += before.y - after.y;
    scheduleDraw();
  };

  const handleDuplicateSelected = () => {
    if (selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    const newIds: string[] = [];
    const clones = doc.entities2d
      .filter((e) => selSet.has(e.id))
      .map((e) => {
        const moved = moveEntity2D(e, { x: doc.gridSpacing, y: doc.gridSpacing });
        const id = uid(e.type);
        newIds.push(id);
        return { ...moved, id };
      });
    onCommitEntities([...doc.entities2d, ...clones], newIds, `${clones.length} duplicado(s)`);
    setContextMenu(null);
  };

  const handleMoveSelectionToActiveLayer = () => {
    if (selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    onCommitEntities(
      doc.entities2d.map((e) =>
        selSet.has(e.id) ? { ...e, layerId: doc.activeLayerId } : e,
      ),
      selectedIds,
      'Movido a la capa activa',
    );
    setContextMenu(null);
  };

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#F8FAFC]">
      <canvas
        ref={canvasRef}
        data-testid="cad-canvas-2d"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={() => {
          if (tool === 'polyline' || tool === 'bezier' || tool === 'hatch') {
            finishMultiPointDraft();
          }
        }}
        onWheel={handleWheel}
        className="block h-full w-full cursor-crosshair touch-none"
      />

      {/* Coordinate & Snap Readout (DOM-mutated directly for zero 60Hz re-renders) */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5 rounded-xl border border-slate-900/10 bg-white/95 px-2.5 py-1 font-mono-tabular text-[11px] font-semibold text-[#0B0F19] shadow-sm">
        <span ref={coordsSpanRef}>
          X: 0.0 · Y: 0.0 {doc.units}
        </span>
        <span ref={hintSpanRef} className="text-[#0F766E]" />
      </div>

      {/* Touch crosshair offset quick toggle (only surfaced when touch is detected) */}
      {isTouchMode && (
        <button
          type="button"
          onClick={() => setTouchOffsetEnabled((v) => !v)}
          className={`tactile-btn absolute top-2.5 left-2.5 z-10 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold shadow-sm ${
            touchOffsetEnabled
              ? 'border-[#1E40AF]/30 bg-white text-[#1E40AF]'
              : 'border-slate-200 bg-white text-slate-600'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span>{touchOffsetEnabled ? 'Desfase táctil ON' : 'Desfase táctil OFF'}</span>
        </button>
      )}

      {/* Right-click Context Menu */}
      {contextMenu && (
        <div
          role="menu"
          aria-label="Menú contextual CAD 2D"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="absolute z-30 w-44 overflow-hidden rounded-xl border border-slate-900/15 bg-white p-1 shadow-[0_14px_32px_rgba(15,23,42,0.18)]"
        >
          {contextMenu.entityCount > 0 ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={handleDuplicateSelected}
                className="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-semibold text-[#0B0F19] hover:bg-slate-100"
              >
                <Copy className="h-3.5 w-3.5 text-slate-500" />
                Duplicar
              </button>
              {onQuickExtrude && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setContextMenu(null);
                    onQuickExtrude();
                  }}
                  className="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-semibold text-[#1E40AF] hover:bg-slate-100"
                >
                  <Box className="h-3.5 w-3.5" />
                  Extruir a 3D
                </button>
              )}
              {contextMenu.entityCount >= 2 && onQuickGroup && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setContextMenu(null);
                    onQuickGroup();
                  }}
                  className="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-semibold text-[#0B0F19] hover:bg-slate-100"
                >
                  <Layers className="h-3.5 w-3.5 text-slate-500" />
                  Agrupar selección
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={handleMoveSelectionToActiveLayer}
                className="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-semibold text-[#0B0F19] hover:bg-slate-100"
              >
                <Layers className="h-3.5 w-3.5 text-[#0F766E]" />
                Pasar a capa activa
              </button>
              {onQuickDelete && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setContextMenu(null);
                    onQuickDelete();
                  }}
                  className="mt-0.5 flex min-h-[36px] w-full items-center gap-2 rounded-lg border-t border-slate-100 px-2.5 text-left text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Eliminar
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                fitView();
                scheduleDraw();
                setContextMenu(null);
              }}
              className="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-semibold text-[#0B0F19] hover:bg-slate-100"
            >
              <Crosshair className="h-3.5 w-3.5 text-[#1E40AF]" />
              Encuadrar dibujo
            </button>
          )}
        </div>
      )}

      {/* Multi-point polyline/spline finish button for touch & desktop */}
      {draftCount >= 2 &&
        (tool === 'polyline' || tool === 'bezier' || tool === 'hatch') && (
          <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg">
            <span className="px-2 text-xs font-semibold text-slate-600">
              {draftCount} vértices
            </span>
            <button
              type="button"
              onClick={finishMultiPointDraft}
              className="min-h-[36px] rounded-xl bg-[#1E40AF] px-3 py-1.5 text-xs font-bold text-white"
            >
              Finalizar trazo
            </button>
          </div>
        )}

      {/* Inline Text Entry Popover (never uses window.prompt) */}
      {pendingTextPos && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const txt = textDraft.trim();
            if (txt) {
              const ent: CadEntity2D = {
                id: uid('txt'),
                type: 'text',
                layerId: doc.activeLayerId,
                position: pendingTextPos,
                text: txt,
                fontSize: 4.5,
              };
              onCommitEntities([...doc.entities2d, ent], [ent.id], `Texto "${txt}" añadido`);
            }
            setPendingTextPos(null);
          }}
          className="absolute top-12 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
        >
          <input
            type="text"
            autoFocus
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            placeholder="Escribe anotación…"
            className="w-48 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-[#0B0F19] outline-none focus:border-[#1E40AF]"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#1E40AF] px-3 py-1.5 text-xs font-bold text-white"
          >
            Insertar
          </button>
          <button
            type="button"
            onClick={() => setPendingTextPos(null)}
            className="rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500"
          >
            Cancelar
          </button>
        </form>
      )}
    </div>
  );
}
