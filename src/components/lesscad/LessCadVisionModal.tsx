import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bug,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crop,
  Eye,
  EyeOff,
  FileDown,
  Filter,
  Flashlight,
  Focus,
  HelpCircle,
  ImagePlus,
  Layers,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanLine,
  Sparkles,
  SunMedium,
  SwitchCamera,
  X,
} from 'lucide-react';
import { extractCalcoScene, renderCalcoThumbnail } from '../../lesscad/calcoModel';
import { lessCadEngine } from '../../lesscad/engine';
import {
  loadPdfDocumentFromFile,
  renderPdfPageToImage,
} from '../../lesscad/pdfPageLoader';
import type { ExerciseSheet } from '../../lesscad/types';
import {
  clearVisionCatalogMemory,
  loadVisionCatalog,
  type VisionCatalogEntry,
  type VisionFrameResult,
  type VisionPipelineStage,
  type VisionSearchMode,
  VisionTemporalTracker,
} from '../../lesscad/visionEngine';
import { applyHomography, solveHomography } from '../../lesscad/visionFeatures';
import { recognizeSheetText, terminateOcrWorker } from '../../lesscad/visionOcr';

interface LessCadVisionModalProps {
  exercises: ExerciseSheet[];
  onClose: () => void;
  onOpenSheet: (sheet: ExerciseSheet) => void;
  onCalcarSheet: (sheet: ExerciseSheet) => void;
  onExportPdfSheet: (sheet: ExerciseSheet) => void;
  onOpenExercises: () => void;
  onFilterByMatch?: (query: string) => void;
}

const PROC_W = 360;
const PROC_H = 254;

const STAGE_LABELS: Record<VisionPipelineStage, string> = {
  searching_doc: 'Buscando documento',
  doc_located: 'Documento localizado',
  rectifying: 'Corrigiendo perspectiva',
  analyzing_lines: 'Analizando líneas',
  recognizing_text: 'Reconociendo texto',
  comparing_geometry: 'Comparando geometría',
  verifying_candidates: 'Verificando candidatos',
  confirmed: 'Coincidencia encontrada',
  insufficient: 'Coincidencia insuficiente',
};

const MODE_OPTIONS: Array<{ id: VisionSearchMode; label: string; desc: string }> = [
  {
    id: 'auto',
    label: 'Automático',
    desc: 'Combina detección de trazos a lápiz (iluminación normalizada) con lectura OCR.',
  },
  {
    id: 'document',
    label: 'Documento',
    desc: 'Para láminas completas: detecta las 4 esquinas del papel y corrige perspectiva.',
  },
  {
    id: 'figure',
    label: 'Figura',
    desc: 'Para dibujos hechos a mano o parciales: busca solo la figura geométrica central.',
  },
  {
    id: 'text',
    label: 'Texto',
    desc: 'Lee el título o número (ej. LAMINA 32) con OCR local cuando las líneas son tenues.',
  },
  {
    id: 'compare',
    label: 'Comparar',
    desc: 'Superpone el plano DWG original encima del papel cuando existe una coincidencia.',
  },
];

function getMediaContentRect(
  cw: number,
  ch: number,
  mw: number,
  mh: number,
  fit: 'contain' | 'cover'
): { x: number; y: number; w: number; h: number } {
  if (!mw || !mh) return { x: 0, y: 0, w: cw, h: ch };
  const scale = fit === 'contain' ? Math.min(cw / mw, ch / mh) : Math.max(cw / mw, ch / mh);
  const w = mw * scale;
  const h = mh * scale;
  return { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
}

export function LessCadVisionModal({
  exercises,
  onClose,
  onOpenSheet,
  onCalcarSheet,
  onExportPdfSheet,
  onOpenExercises,
  onFilterByMatch,
}: LessCadVisionModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const procCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const diagCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ocrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const grayBufRef = useRef<Uint8Array>(new Uint8Array(PROC_W * PROC_H));
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<VisionTemporalTracker>(new VisionTemporalTracker());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const pdfDocRef = useRef<Awaited<ReturnType<typeof loadPdfDocumentFromFile>> | null>(null);

  const [pdfPage, setPdfPage] = useState(1);
  const [pdfTotalPages, setPdfTotalPages] = useState(0);
  const [pdfLoading, setPdfLoading] = useState(false);

  const [catalog, setCatalog] = useState<VisionCatalogEntry[] | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);

  // Real hardware capabilities
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number; step: number } | null>(
    null
  );
  const [zoomVal, setZoomVal] = useState(1);

  // Recognition & Photo Editing controls
  const [mode, setMode] = useState<VisionSearchMode>('auto');
  const [autoScan, setAutoScan] = useState(true);
  const [showHud, setShowHud] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  // Photo-specific preprocessing controls (genuinely alter algorithm input)
  const [photoRotation, setPhotoRotation] = useState<0 | 90 | 180 | 270>(0);
  const [enhancePencil, setEnhancePencil] = useState(true);
  const [contrastBoost, setContrastBoost] = useState(1.2);
  const [showProcessed, setShowProcessed] = useState(false);
  const [cropMode, setCropMode] = useState(false);
  const [cropRectNorm, setCropRectNorm] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const cropDragRef = useRef<{ active: boolean; x1: number; y1: number }>({
    active: false,
    x1: 0,
    y1: 0,
  });

  const [result, setResult] = useState<VisionFrameResult | null>(null);
  const [ocrTokens, setOcrTokens] = useState<string[]>([]);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [arOpacity, setArOpacity] = useState(0.6);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [frozenPhotoUrl, setFrozenPhotoUrl] = useState<string | null>(null);
  const [mediaSize, setMediaSize] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });

  useEffect(() => {
    let cancelled = false;
    loadVisionCatalog()
      .then((entries) => {
        if (!cancelled) setCatalog(entries);
      })
      .catch((err) => {
        if (!cancelled) {
          setCameraError(err instanceof Error ? err.message : 'Error cargando índice visual');
        }
      });

    navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((devs) => {
        const cams = devs.filter((d) => d.kind === 'videoinput');
        if (!cancelled) setHasMultipleCameras(cams.length > 1);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      clearVisionCatalogMemory();
      terminateOcrWorker();
    };
  }, []);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) t.stop();
      streamRef.current = null;
    }
    setCameraReady(false);
    setTorchSupported(false);
    setTorchOn(false);
    setZoomRange(null);
  }, []);

  const startCamera = useCallback(
    async (targetFacing: 'environment' | 'user' = facingMode) => {
      stopStream();
      setCameraError(null);
      setFrozenPhotoUrl(null);
      loadedImageRef.current = null;
      pdfDocRef.current = null;
      setPdfTotalPages(0);
      setPdfPage(1);
      setPhotoRotation(0);
      setCropRectNorm(null);
      setCropMode(false);
      setShowProcessed(false);
      setOcrTokens([]);
      trackerRef.current.reset();
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Tu navegador no permite cámara en vivo. Usa «Galería» para subir una foto.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as MediaTrackCapabilities & {
            torch?: boolean;
            zoom?: { min: number; max: number; step?: number };
          };
          setTorchSupported(Boolean(caps.torch));
          if (caps.zoom && caps.zoom.max > caps.zoom.min) {
            setZoomRange({
              min: caps.zoom.min,
              max: caps.zoom.max,
              step: caps.zoom.step || 0.1,
            });
            setZoomVal(caps.zoom.min);
          }
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setMediaSize({
            w: videoRef.current.videoWidth || 1280,
            h: videoRef.current.videoHeight || 720,
          });
          setCameraReady(true);
        }
      } catch {
        setCameraError(
          'No se pudo acceder a la cámara. Puedes importar una fotografía desde tu galería.'
        );
      }
    },
    [facingMode, stopStream]
  );

  useEffect(() => {
    startCamera(facingMode);
    return () => stopStream();
  }, [facingMode, startCamera, stopStream]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const applyHardwareZoom = async (val: number) => {
    setZoomVal(val);
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !zoomRange) return;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: val } as MediaTrackConstraintSet],
      });
    } catch {
      // Ignore
    }
  };

  // Draw HUD mapped strictly into the actual media content rect (never in black letterbox bars!)
  const drawHud = useCallback(
    (res: VisionFrameResult, mw: number, mh: number, fit: 'contain' | 'cover') => {
      const hud = hudCanvasRef.current;
      if (!hud) return;
      const cw = hud.clientWidth || window.innerWidth;
      const ch = hud.clientHeight || window.innerHeight;
      if (hud.width !== cw || hud.height !== ch) {
        hud.width = cw;
        hud.height = ch;
      }
      const ctx = hud.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, cw, ch);

      const rect = getMediaContentRect(cw, ch, mw, mh, fit);

      // Optional illumination-normalized processed image overlay
      if (showProcessed && res.telemetry.normalizedGray && frozenPhotoUrl) {
        if (!diagCanvasRef.current) {
          const dc = document.createElement('canvas');
          dc.width = PROC_W;
          dc.height = PROC_H;
          diagCanvasRef.current = dc;
        }
        const dc = diagCanvasRef.current;
        const dCtx = dc.getContext('2d');
        if (dCtx) {
          const imgData = dCtx.createImageData(PROC_W, PROC_H);
          const ng = res.telemetry.normalizedGray;
          for (let i = 0, j = 0; i < ng.length; i++, j += 4) {
            const v = ng[i];
            imgData.data[j] = v;
            imgData.data[j + 1] = v;
            imgData.data[j + 2] = v;
            imgData.data[j + 3] = 255;
          }
          dCtx.putImageData(imgData, 0, 0);
          ctx.drawImage(dc, rect.x, rect.y, rect.w, rect.h);
        }
      }

      if (!showHud) return;

      const toX = (nx: number) => rect.x + nx * rect.w;
      const toY = (ny: number) => rect.y + ny * rect.h;

      const { quad, lines, intersections, textRegions, keypoints, figureBox } = res.telemetry;

      // 1. Document Quad
      if (quad) {
        const pts = quad.map((p) => ({ x: toX(p.x), y: toY(p.y) }));
        ctx.save();
        ctx.strokeStyle =
          res.status === 'confirmed'
            ? '#10B981'
            : res.status === 'verifying'
            ? '#3B82F6'
            : '#F59E0B';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.lineTo(pts[2].x, pts[2].y);
        ctx.lineTo(pts[3].x, pts[3].y);
        ctx.closePath();
        ctx.stroke();

        for (const pt of pts) {
          ctx.fillStyle = ctx.strokeStyle;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // AR Compare Overlay ONLY when confirmed match exists
        if ((mode === 'compare' || res.status === 'confirmed') && res.confirmedEntry) {
          const db = lessCadEngine.getDatabase();
          if (db) {
            const scene = extractCalcoScene(
              db,
              res.confirmedEntry.title,
              res.confirmedEntry.bounds,
              res.confirmedEntry.id
            );
            const H = solveHomography(
              [
                { x: scene.bounds.minX, y: scene.bounds.maxY },
                { x: scene.bounds.maxX, y: scene.bounds.maxY },
                { x: scene.bounds.maxX, y: scene.bounds.minY },
                { x: scene.bounds.minX, y: scene.bounds.minY },
              ],
              [pts[0], pts[1], pts[2], pts[3]]
            );
            if (H) {
              ctx.save();
              ctx.globalAlpha = arOpacity;
              ctx.strokeStyle = '#38BDF8';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              for (const d of scene.drawables) {
                if (d.kind === 'line') {
                  const p1 = applyHomography(H, d.x1, d.y1);
                  const p2 = applyHomography(H, d.x2, d.y2);
                  ctx.moveTo(p1.x, p1.y);
                  ctx.lineTo(p2.x, p2.y);
                } else if (d.kind === 'polyline' && d.points.length >= 2) {
                  const p0 = applyHomography(H, d.points[0].x, d.points[0].y);
                  ctx.moveTo(p0.x, p0.y);
                  for (let i = 1; i < d.points.length; i++) {
                    const pi = applyHomography(H, d.points[i].x, d.points[i].y);
                    ctx.lineTo(pi.x, pi.y);
                  }
                }
              }
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }

      // 2. Figure ROI
      if (mode === 'figure' && figureBox) {
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(
          toX(figureBox.minX),
          toY(figureBox.minY),
          (figureBox.maxX - figureBox.minX) * rect.w,
          (figureBox.maxY - figureBox.minY) * rect.h
        );
        ctx.restore();
      }

      // 3. Real Detected Lines (mapped strictly to media rect)
      if (lines.length > 0) {
        ctx.save();
        ctx.lineWidth = 1.25;
        for (const l of lines) {
          ctx.strokeStyle =
            l.orientation === 'diagonal'
              ? 'rgba(56, 189, 248, 0.8)'
              : 'rgba(16, 185, 129, 0.7)';
          ctx.beginPath();
          ctx.moveTo(toX(l.x1), toY(l.y1));
          ctx.lineTo(toX(l.x2), toY(l.y2));
          ctx.stroke();
        }
        ctx.restore();
      }

      // 3b. Matched Geometric RANSAC Correspondences (Photo <-> CAD Candidate)
      const topCorrs = res.candidates[0]?.correspondences;
      if (topCorrs && topCorrs.length > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.95)';
        ctx.fillStyle = 'rgba(52, 211, 153, 0.95)';
        ctx.lineWidth = 2.3;
        for (const c of topCorrs) {
          const x1 = toX(c.qx1);
          const y1 = toY(c.qy1);
          const x2 = toX(c.qx2);
          const y2 = toY(c.qy2);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x1, y1, 2.2, 0, Math.PI * 2);
          ctx.arc(x2, y2, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 4. Real Intersections
      if (intersections.length > 0) {
        ctx.save();
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 1.4;
        for (const pt of intersections) {
          const ix = toX(pt.x);
          const iy = toY(pt.y);
          ctx.beginPath();
          ctx.moveTo(ix - 5, iy);
          ctx.lineTo(ix + 5, iy);
          ctx.moveTo(ix, iy - 5);
          ctx.lineTo(ix, iy + 5);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5. Real Text Regions
      if (textRegions.length > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        for (const tr of textRegions) {
          ctx.strokeRect(toX(tr.x), toY(tr.y), tr.w * rect.w, tr.h * rect.h);
        }
        ctx.restore();
      }

      // 6. Real Keypoints
      if (keypoints.length > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
        for (const kp of keypoints) {
          ctx.fillRect(toX(kp.x) - 1.5, toY(kp.y) - 1.5, 3, 3);
        }
        ctx.restore();
      }
    },
    [arOpacity, frozenPhotoUrl, mode, showHud, showProcessed]
  );

  // Build rotated / cropped working canvas for static photo edits
  const buildEditedPhotoCanvas = useCallback(
    (img: HTMLImageElement, rotDeg: 0 | 90 | 180 | 270): HTMLCanvasElement => {
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const swap = rotDeg === 90 || rotDeg === 270;
      const rw = swap ? ih : iw;
      const rh = swap ? iw : ih;

      if (!workCanvasRef.current) workCanvasRef.current = document.createElement('canvas');
      const wc = workCanvasRef.current;
      wc.width = rw;
      wc.height = rh;
      const wCtx = wc.getContext('2d');
      if (wCtx) {
        wCtx.save();
        wCtx.translate(rw / 2, rh / 2);
        wCtx.rotate((rotDeg * Math.PI) / 180);
        wCtx.drawImage(img, -iw / 2, -ih / 2);
        wCtx.restore();
      }
      return wc;
    },
    []
  );

  const processSource = useCallback(
    (
      source: CanvasImageSource,
      srcW: number,
      srcH: number,
      fit: 'contain' | 'cover',
      tokensOverride?: string[]
    ) => {
      if (!catalog) return;
      if (!procCanvasRef.current) {
        const c = document.createElement('canvas');
        c.width = PROC_W;
        c.height = PROC_H;
        procCanvasRef.current = c;
      }
      const pCanvas = procCanvasRef.current;
      const pCtx = pCanvas.getContext('2d', { willReadFrequently: true });
      if (!pCtx) return;

      if (cropRectNorm && cropRectNorm.w > 0.08 && cropRectNorm.h > 0.08) {
        pCtx.drawImage(
          source,
          cropRectNorm.x * srcW,
          cropRectNorm.y * srcH,
          cropRectNorm.w * srcW,
          cropRectNorm.h * srcH,
          0,
          0,
          PROC_W,
          PROC_H
        );
      } else {
        pCtx.drawImage(source, 0, 0, PROC_W, PROC_H);
      }

      const rgba = pCtx.getImageData(0, 0, PROC_W, PROC_H).data;
      const gray = grayBufRef.current;
      for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
        gray[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
      }

      const res = trackerRef.current.evaluate(
        gray,
        PROC_W,
        PROC_H,
        catalog,
        tokensOverride ?? ocrTokens,
        mode,
        { enhancePencil, contrastBoost }
      );
      setResult(res);
      drawHud(res, srcW, srcH, fit);
    },
    [catalog, contrastBoost, cropRectNorm, drawHud, enhancePencil, mode, ocrTokens]
  );

  const runOcrOnSource = useCallback(
    async (source: CanvasImageSource, srcW: number, srcH: number, fit: 'contain' | 'cover') => {
      if (ocrRunning) return;
      setOcrRunning(true);
      try {
        if (!ocrCanvasRef.current) {
          const c = document.createElement('canvas');
          c.width = 960;
          c.height = 680;
          ocrCanvasRef.current = c;
        }
        const oCanvas = ocrCanvasRef.current;
        const oCtx = oCanvas.getContext('2d');
        if (!oCtx) return;
        oCtx.drawImage(source, 0, 0, oCanvas.width, oCanvas.height);
        const ocr = await recognizeSheetText(oCanvas);
        if (ocr.tokens.length > 0) {
          setOcrTokens(ocr.tokens);
          processSource(source, srcW, srcH, fit, ocr.tokens);
        }
      } catch {
        // Non-fatal OCR error
      } finally {
        setOcrRunning(false);
      }
    },
    [ocrRunning, processSource]
  );

  // Re-run analysis on loaded photo whenever photo edits (rotation, pencil enhance, contrast, crop, mode) change
  const reanalyzeLoadedPhoto = useCallback(
    (rotDeg: 0 | 90 | 180 | 270 = photoRotation, withOcr = false) => {
      const img = loadedImageRef.current;
      if (!img) return;
      const wc = buildEditedPhotoCanvas(img, rotDeg);
      setFrozenPhotoUrl(wc.toDataURL('image/jpeg', 0.92));
      setMediaSize({ w: wc.width, h: wc.height });
      trackerRef.current.reset();
      processSource(wc, wc.width, wc.height, 'contain');
      processSource(wc, wc.width, wc.height, 'contain');
      processSource(wc, wc.width, wc.height, 'contain');
      if (withOcr) runOcrOnSource(wc, wc.width, wc.height, 'contain');
    },
    [buildEditedPhotoCanvas, photoRotation, processSource, runOcrOnSource]
  );

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const snap = document.createElement('canvas');
    snap.width = vw;
    snap.height = vh;
    const sCtx = snap.getContext('2d');
    if (!sCtx) return;
    sCtx.drawImage(video, 0, 0, vw, vh);
    const url = snap.toDataURL('image/jpeg', 0.92);
    const img = new Image();
    img.onload = () => {
      loadedImageRef.current = img;
      setPhotoRotation(0);
      setFrozenPhotoUrl(url);
      setMediaSize({ w: vw, h: vh });
      trackerRef.current.reset();
      processSource(snap, vw, vh, 'contain');
      processSource(snap, vw, vh, 'contain');
      processSource(snap, vw, vh, 'contain');
      runOcrOnSource(snap, vw, vh, 'contain');
    };
    img.src = url;
  };

  const handleManualScan = () => {
    if (frozenPhotoUrl) {
      reanalyzeLoadedPhoto(photoRotation, true);
      return;
    }
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    processSource(video, vw, vh, 'cover');
    if (mode === 'text' || mode === 'auto') {
      runOcrOnSource(video, vw, vh, 'cover');
    }
  };

  useEffect(() => {
    if (!cameraReady || !catalog || frozenPhotoUrl || !autoScan) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        processSource(video, video.videoWidth || 1280, video.videoHeight || 720, 'cover');
      }
    }, 190);
    return () => window.clearInterval(timer);
  }, [autoScan, cameraReady, catalog, frozenPhotoUrl, processSource]);

  useEffect(() => {
    if (!result || result.candidates.length === 0) return;
    const db = lessCadEngine.getDatabase();
    if (!db) return;

    const next: Record<string, string> = {};
    for (const c of result.candidates) {
      if (!thumbs[c.entry.id]) {
        const url = renderCalcoThumbnail(
          db,
          c.entry.id,
          `${c.entry.code} · ${c.entry.title}`,
          c.entry.bounds,
          180,
          120
        );
        if (url) next[c.entry.id] = url;
      }
    }
    if (Object.keys(next).length > 0) {
      setThumbs((prev) => ({ ...prev, ...next }));
    }
  }, [result, thumbs]);

  const analyzeRenderedImage = useCallback(
    (img: HTMLImageElement, seedTokens?: string[]) => {
      loadedImageRef.current = img;
      setCropRectNorm(null);
      setCropMode(false);
      trackerRef.current.reset();
      const baseTokens = seedTokens ?? [];
      if (seedTokens && seedTokens.length > 0) {
        setOcrTokens(seedTokens);
      }

      // If portrait photo (typical mobile shot of a landscape A4 sheet), test 270° & 90° landscape orientations
      if (img.naturalHeight > img.naturalWidth && catalog) {
        let bestRot: 0 | 90 | 180 | 270 = 270;
        let bestScore = -1;
        for (const candRot of [270, 90, 0] as const) {
          const wc = buildEditedPhotoCanvas(img, candRot);
          const pCanvas = procCanvasRef.current ?? document.createElement('canvas');
          pCanvas.width = PROC_W;
          pCanvas.height = PROC_H;
          procCanvasRef.current = pCanvas;
          const pCtx = pCanvas.getContext('2d', { willReadFrequently: true });
          if (pCtx) {
            pCtx.drawImage(wc, 0, 0, PROC_W, PROC_H);
            const rgba = pCtx.getImageData(0, 0, PROC_W, PROC_H).data;
            const g = grayBufRef.current;
            for (let i = 0, j = 0; i < g.length; i++, j += 4) {
              g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
            }
            trackerRef.current.reset();
            const probe = trackerRef.current.evaluate(g, PROC_W, PROC_H, catalog, baseTokens, mode, {
              enhancePencil,
              contrastBoost,
            });
            const s = probe.candidates[0]?.score ?? 0;
            if (s > bestScore) {
              bestScore = s;
              bestRot = candRot;
            }
          }
        }
        const bestCanvas = buildEditedPhotoCanvas(img, bestRot);
        setPhotoRotation(bestRot);
        setFrozenPhotoUrl(bestCanvas.toDataURL('image/jpeg', 0.92));
        setMediaSize({ w: bestCanvas.width, h: bestCanvas.height });
        trackerRef.current.reset();
        processSource(bestCanvas, bestCanvas.width, bestCanvas.height, 'contain', baseTokens);
        processSource(bestCanvas, bestCanvas.width, bestCanvas.height, 'contain', baseTokens);
        processSource(bestCanvas, bestCanvas.width, bestCanvas.height, 'contain', baseTokens);
        if (baseTokens.length < 3) {
          runOcrOnSource(bestCanvas, bestCanvas.width, bestCanvas.height, 'contain');
        }
        return;
      }

      setPhotoRotation(0);
      setFrozenPhotoUrl(img.src);
      setMediaSize({ w: img.naturalWidth, h: img.naturalHeight });
      processSource(img, img.naturalWidth, img.naturalHeight, 'contain', baseTokens);
      processSource(img, img.naturalWidth, img.naturalHeight, 'contain', baseTokens);
      processSource(img, img.naturalWidth, img.naturalHeight, 'contain', baseTokens);
      if (baseTokens.length < 3) {
        runOcrOnSource(img, img.naturalWidth, img.naturalHeight, 'contain');
      }
    },
    [buildEditedPhotoCanvas, catalog, contrastBoost, enhancePencil, mode, processSource, runOcrOnSource]
  );

  const loadPdfPageNumber = useCallback(
    async (pageNum: number) => {
      const pdfDoc = pdfDocRef.current;
      if (!pdfDoc) return;
      setPdfLoading(true);
      try {
        const rendered = await renderPdfPageToImage(pdfDoc, pageNum);
        setPdfPage(rendered.pageNumber);
        setPdfTotalPages(rendered.numPages);
        const img = new Image();
        img.onload = () => {
          analyzeRenderedImage(img, rendered.embeddedTokens);
          setPdfLoading(false);
        };
        img.onerror = () => setPdfLoading(false);
        img.src = rendered.dataUrl;
      } catch {
        setPdfLoading(false);
      }
    },
    [analyzeRenderedImage]
  );

  const handlePhotoUpload = async (file: File) => {
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      setPdfLoading(true);
      try {
        const pdfDoc = await loadPdfDocumentFromFile(file);
        pdfDocRef.current = pdfDoc;
        setPdfTotalPages(pdfDoc.numPages);
        setPdfPage(1);
        await loadPdfPageNumber(1);
      } catch {
        setPdfLoading(false);
      }
      return;
    }

    pdfDocRef.current = null;
    setPdfTotalPages(0);
    setPdfPage(1);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      analyzeRenderedImage(img);
    };
    img.src = url;
  };

  const resolveSheet = (entry: VisionCatalogEntry): ExerciseSheet | null => {
    return (
      exercises.find((e) => e.id === entry.id) ??
      exercises.find((e) => e.code === entry.code && e.title === entry.title) ??
      null
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 sm:p-4">
      <div className="relative flex h-full w-full flex-col overflow-hidden bg-black text-white sm:max-h-[92vh] sm:max-w-4xl sm:rounded-3xl sm:border sm:border-white/15 sm:shadow-2xl">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handlePhotoUpload(f);
            e.currentTarget.value = '';
          }}
        />

        {/* Top Technical Viewfinder Bar */}
        <header className="relative z-20 flex items-center justify-between border-b border-white/10 bg-black/75 px-3.5 py-2.5 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5">
              <ScanLine className="h-4 w-4 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-bold tracking-wide uppercase">LessCAD Vision</h2>
                {ocrRunning && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-300">
                    OCR…
                  </span>
                )}
              </div>
              <p className="font-mono text-[10px] text-white/55">
                {result ? STAGE_LABELS[result.stage] : 'Inicializando óptica…'}
                {result ? ` · ${result.processTimeMs}ms` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                title="Linterna"
                className={`flex h-9 w-9 items-center justify-center rounded-xl transition ${
                  torchOn ? 'bg-amber-500 text-black' : 'bg-white/10 hover:bg-white/20'
                }`}
              >
                <Flashlight className="h-4 w-4" />
              </button>
            )}
            {hasMultipleCameras && !frozenPhotoUrl && (
              <button
                type="button"
                onClick={() =>
                  setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                }
                title="Cambiar cámara"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
              >
                <SwitchCamera className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowDiagnostics((v) => !v)}
              title="Diagnóstico visual de reconocimiento"
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                showDiagnostics ? 'bg-sky-500 text-black' : 'bg-white/10 hover:bg-white/20'
              }`}
            >
              <Bug className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowHud((v) => !v)}
              title="Mostrar/ocultar detecciones geométricas"
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                showHud ? 'bg-white/15 text-amber-300' : 'bg-white/8 text-white/50'
              }`}
            >
              {showHud ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              title="Instrucciones"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar LessCAD Vision"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Full-Bleed Camera / Photo Viewport + Accurate Letterbox-Aware HUD */}
        <div
          className="relative flex-1 overflow-hidden bg-[#07090D]"
          onPointerDown={(e) => {
            if (!cropMode || !hudCanvasRef.current) return;
            const r = hudCanvasRef.current.getBoundingClientRect();
            cropDragRef.current = {
              active: true,
              x1: e.clientX - r.left,
              y1: e.clientY - r.top,
            };
          }}
          onPointerUp={(e) => {
            if (!cropMode || !cropDragRef.current.active || !hudCanvasRef.current) return;
            cropDragRef.current.active = false;
            const r = hudCanvasRef.current.getBoundingClientRect();
            const x2 = e.clientX - r.left;
            const y2 = e.clientY - r.top;
            const mediaRect = getMediaContentRect(r.width, r.height, mediaSize.w, mediaSize.h, 'contain');
            const nx1 = Math.max(0, Math.min(1, (Math.min(cropDragRef.current.x1, x2) - mediaRect.x) / mediaRect.w));
            const ny1 = Math.max(0, Math.min(1, (Math.min(cropDragRef.current.y1, y2) - mediaRect.y) / mediaRect.h));
            const nx2 = Math.max(0, Math.min(1, (Math.max(cropDragRef.current.x1, x2) - mediaRect.x) / mediaRect.w));
            const ny2 = Math.max(0, Math.min(1, (Math.max(cropDragRef.current.y1, y2) - mediaRect.y) / mediaRect.h));
            if (nx2 - nx1 > 0.1 && ny2 - ny1 > 0.1) {
              setCropRectNorm({ x: nx1, y: ny1, w: nx2 - nx1, h: ny2 - ny1 });
              setCropMode(false);
              window.setTimeout(() => reanalyzeLoadedPhoto(photoRotation, true), 40);
            }
          }}
        >
          {frozenPhotoUrl ? (
            <img
              src={frozenPhotoUrl}
              alt="Captura analizada"
              className="h-full w-full object-contain"
            />
          ) : (
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full object-cover"
            />
          )}

          <canvas
            ref={hudCanvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
          />

          {/* Telemetry Badge */}
          {result && showHud && (
            <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-1.5 font-mono text-[10px]">
              <span className="rounded bg-black/75 px-2 py-0.5 text-emerald-300">
                Lín: {result.telemetry.lines.length}
              </span>
              <span className="rounded bg-black/75 px-2 py-0.5 text-amber-300">
                Int: {result.telemetry.intersections.length}
              </span>
              <span className="rounded bg-black/75 px-2 py-0.5 text-sky-300">
                Txt: {result.telemetry.textRegions.length}
              </span>
              <span className="rounded bg-black/75 px-2 py-0.5 text-white/75">
                Nit: {result.telemetry.sharpness}
              </span>
            </div>
          )}

          {/* Photo-Specific Preprocessing Toolbar when a photo or PDF is loaded */}
          {frozenPhotoUrl && (
            <div className="absolute top-3 right-3 z-20 flex flex-wrap items-center gap-1 rounded-2xl border border-white/15 bg-black/80 p-1 backdrop-blur-md">
              {pdfTotalPages > 1 && (
                <div className="flex items-center gap-0.5 rounded-xl bg-white/10 px-1">
                  <button
                    type="button"
                    disabled={pdfLoading || pdfPage <= 1}
                    onClick={() => void loadPdfPageNumber(pdfPage - 1)}
                    title="Página anterior del PDF"
                    className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/15 disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-1 font-mono text-[10px] font-bold text-amber-300">
                    {pdfLoading ? '…' : `${pdfPage}/${pdfTotalPages}`}
                  </span>
                  <button
                    type="button"
                    disabled={pdfLoading || pdfPage >= pdfTotalPages}
                    onClick={() => void loadPdfPageNumber(pdfPage + 1)}
                    title="Página siguiente del PDF"
                    className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/15 disabled:opacity-35"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  const next = ((photoRotation + 90) % 360) as 0 | 90 | 180 | 270;
                  setPhotoRotation(next);
                  reanalyzeLoadedPhoto(next, true);
                }}
                title="Girar fotografía 90°"
                className="flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold hover:bg-white/15"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>{photoRotation}°</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEnhancePencil((v) => !v);
                  window.setTimeout(() => reanalyzeLoadedPhoto(photoRotation, false), 20);
                }}
                title="Normalizar iluminación y reforzar lápiz"
                className={`flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold ${
                  enhancePencil ? 'bg-amber-500 text-black' : 'hover:bg-white/15'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Lápiz</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = contrastBoost >= 1.7 ? 1.0 : contrastBoost + 0.35;
                  setContrastBoost(Number(next.toFixed(2)));
                  window.setTimeout(() => reanalyzeLoadedPhoto(photoRotation, false), 20);
                }}
                title="Ajustar contraste del trazo"
                className="flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold hover:bg-white/15"
              >
                <span>×{contrastBoost.toFixed(1)}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowProcessed((v) => !v)}
                title="Ver imagen procesada (iluminación normalizada)"
                className={`flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold ${
                  showProcessed ? 'bg-sky-500 text-black' : 'hover:bg-white/15'
                }`}
              >
                <span>Proc.</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (cropRectNorm) {
                    setCropRectNorm(null);
                    window.setTimeout(() => reanalyzeLoadedPhoto(photoRotation, true), 20);
                  } else {
                    setCropMode((v) => !v);
                  }
                }}
                title="Recortar región del ejercicio"
                className={`flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-bold ${
                  cropMode || cropRectNorm ? 'bg-blue-600 text-white' : 'hover:bg-white/15'
                }`}
              >
                <Crop className="h-3.5 w-3.5" />
                <span>{cropRectNorm ? 'Quitar' : 'Recortar'}</span>
              </button>
              <button
                type="button"
                onClick={() => reanalyzeLoadedPhoto(photoRotation, true)}
                title="Volver a analizar"
                className="flex h-8 items-center gap-1 rounded-xl bg-white/15 px-2 text-[11px] font-bold hover:bg-white/25"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {cropMode && (
            <div className="pointer-events-none absolute top-14 left-1/2 z-20 -translate-x-1/2 rounded-full bg-blue-600 px-3.5 py-1 text-xs font-bold shadow-lg">
              Arrastra un rectángulo sobre el ejercicio que quieres analizar
            </div>
          )}

          {/* Contextual Guidance Pill */}
          {result && !result.confirmedEntry && (
            <div className="pointer-events-none absolute inset-x-4 bottom-3 flex justify-center">
              <div className="rounded-full border border-white/15 bg-black/85 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-md">
                {result.message}
              </div>
            </div>
          )}

          {/* Visual CV Diagnostic Drawer */}
          {showDiagnostics && result && (
            <div className="absolute inset-y-0 right-0 z-30 w-72 overflow-y-auto border-l border-white/15 bg-zinc-950/95 p-3 text-[11px] backdrop-blur-md">
              <div className="flex items-center justify-between pb-2">
                <span className="font-bold uppercase tracking-wider text-sky-300">
                  Diagnóstico CV
                </span>
                <button
                  type="button"
                  onClick={() => setShowDiagnostics(false)}
                  className="rounded p-1 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="space-y-1.5 font-mono text-[10px] text-white/80">
                <p>Etapa: {STAGE_LABELS[result.stage]}</p>
                <p>Estado: {result.status}</p>
                <p>Tiempo: {result.processTimeMs} ms</p>
                <p>
                  Líneas: {result.telemetry.lines.length} (H:
                  {result.telemetry.lines.filter((l) => l.orientation === 'horizontal').length}, V:
                  {result.telemetry.lines.filter((l) => l.orientation === 'vertical').length}, D:
                  {result.telemetry.lines.filter((l) => l.orientation === 'diagonal').length})
                </p>
                <p>Intersecciones: {result.telemetry.intersections.length}</p>
                <p>Keypoints: {result.telemetry.keypoints.length}</p>
                <p>Regiones texto: {result.telemetry.textRegions.length}</p>
                <p>OCR: {ocrTokens.length > 0 ? ocrTokens.slice(0, 8).join(', ') : '(sin texto)'}</p>
                {result.rejectionReason && (
                  <p className="rounded bg-rose-500/20 p-1.5 text-rose-300">
                    Razón: {result.rejectionReason}
                  </p>
                )}
              </div>
              {result.candidates.length > 0 && (
                <div className="mt-3 space-y-1.5 border-t border-white/10 pt-2">
                  <p className="font-bold text-white/70">Candidatos evaluados:</p>
                  {result.candidates.map((c) => (
                    <div
                      key={c.entry.id}
                      className="rounded-lg border border-white/10 bg-white/5 p-1.5 font-mono text-[10px]"
                    >
                      <p className="font-bold text-amber-300">{c.entry.code}</p>
                      <p className="truncate text-white/75">{c.entry.title}</p>
                      <p className="text-white/55">
                        vis={c.visualScore.toFixed(2)} topo={c.topologyScore.toFixed(2)} txt=
                        {c.textScore.toFixed(2)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {zoomRange && !frozenPhotoUrl && (
            <div className="absolute right-3 top-1/2 flex -translate-y-1/2 flex-col items-center gap-1.5 rounded-2xl border border-white/15 bg-black/70 px-2 py-3 backdrop-blur-md">
              <span className="font-mono text-[9px] text-white/70">{zoomVal.toFixed(1)}×</span>
              <input
                type="range"
                min={zoomRange.min}
                max={zoomRange.max}
                step={zoomRange.step}
                value={zoomVal}
                onChange={(e) => applyHardwareZoom(Number(e.target.value))}
                className="h-24 w-1.5 accent-amber-400"
                style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
              />
            </div>
          )}

          {!catalog && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/70">
              <div className="flex items-center gap-2 rounded-2xl border border-white/15 bg-zinc-900 px-4 py-3 text-xs font-semibold">
                <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                <span>Cargando índice de 280 láminas…</span>
              </div>
            </div>
          )}

          {cameraError && !frozenPhotoUrl && (
            <div className="absolute inset-x-4 top-1/3 mx-auto max-w-sm rounded-2xl border border-white/15 bg-zinc-950/95 p-4 text-center">
              <p className="text-xs leading-relaxed text-white/85">{cameraError}</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 text-xs font-bold text-black"
              >
                <ImagePlus className="h-4 w-4" />
                <span>Importar desde galería</span>
              </button>
            </div>
          )}

          {showHelp && (
            <div
              onClick={() => setShowHelp(false)}
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="max-w-sm rounded-2xl border border-white/15 bg-zinc-950 p-4 text-xs leading-relaxed"
              >
                <h3 className="font-bold text-amber-300">Cómo usar LessCAD Vision</h3>
                <ul className="mt-2 space-y-1.5 text-white/80">
                  <li>• <strong>Automático:</strong> combina trazos a lápiz con lectura OCR.</li>
                  <li>• <strong>Documento:</strong> encuadra las 4 esquinas de la lámina.</li>
                  <li>• <strong>Figura:</strong> apunta solo a una construcción sin bordes.</li>
                  <li>• <strong>Texto:</strong> lee el título o número de lámina con OCR local.</li>
                  <li>• <strong>Comparar:</strong> proyecta el DWG real encima del papel.</li>
                  <li>• Si subes una foto vertical, usa <strong>Girar 90°</strong> arriba para alinearla.</li>
                </ul>
                <button
                  type="button"
                  onClick={() => setShowHelp(false)}
                  className="mt-3 h-9 w-full rounded-xl bg-white/15 font-bold"
                >
                  Entendido
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Mode Selector + Shutter / Result Panel */}
        <div className="relative z-20 border-t border-white/12 bg-zinc-950 p-3 pb-[max(14px,env(safe-area-inset-bottom))]">
          <div className="mb-2.5 space-y-1.5">
            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5">
              {MODE_OPTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMode(m.id);
                    trackerRef.current.reset();
                    if (frozenPhotoUrl) {
                      window.setTimeout(() => reanalyzeLoadedPhoto(photoRotation, m.id === 'text'), 20);
                    }
                  }}
                  className={`shrink-0 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                    mode === m.id
                      ? 'bg-amber-500 text-black'
                      : 'bg-white/8 text-white/75 hover:bg-white/15'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-white/60">
              {MODE_OPTIONS.find((m) => m.id === mode)?.desc}
            </p>
          </div>

          {result?.confirmedEntry ? (
            (() => {
              const entry = result.confirmedEntry;
              const sheet = resolveSheet(entry);
              const thumb = thumbs[entry.id];
              return (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3">
                    {thumb && (
                      <img
                        src={thumb}
                        alt={entry.code}
                        className="h-16 w-24 shrink-0 rounded-xl border border-white/15 bg-white object-contain p-1"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-emerald-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-black">
                          {entry.code}
                        </span>
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          Verificado
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs font-bold">{entry.title}</p>
                      {result.evidences.length > 0 && (
                        <p className="mt-0.5 truncate font-mono text-[10px] text-white/55">
                          {result.evidences.join(' · ')}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => startCamera(facingMode)}
                      title="Buscar nuevamente"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  </div>

                  {mode === 'compare' && (
                    <div className="flex items-center gap-2 text-[11px] text-white/75">
                      <span>Opacidad superposición</span>
                      <input
                        type="range"
                        min={0.15}
                        max={0.95}
                        step={0.05}
                        value={arOpacity}
                        onChange={(e) => setArOpacity(Number(e.target.value))}
                        className="flex-1 accent-sky-400"
                      />
                    </div>
                  )}

                  {sheet && (
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onCalcarSheet(sheet);
                        }}
                        className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-amber-500 text-xs font-bold text-black"
                      >
                        <SunMedium className="h-3.5 w-3.5" />
                        Calcar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenSheet(sheet);
                        }}
                        className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-blue-600 text-xs font-bold text-white"
                      >
                        <Focus className="h-3.5 w-3.5" />
                        Abrir
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onExportPdfSheet(sheet);
                        }}
                        className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/12 text-xs font-bold"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenExercises();
                        }}
                        className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/12 text-xs font-bold"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        Ejercicio
                      </button>
                      {onFilterByMatch && (
                        <button
                          type="button"
                          onClick={() => {
                            onFilterByMatch(entry.code);
                            onClose();
                          }}
                          className="col-span-2 flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/12 text-xs font-bold sm:col-span-1"
                        >
                          <Filter className="h-3.5 w-3.5" />
                          Filtrar
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })()
          ) : result?.status === 'ambiguous' && result.candidates.length > 0 ? (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-amber-300">
                Candidatos cercanos — toca el tuyo o acerca más al título:
              </p>
              <div className="grid grid-cols-3 gap-2">
                {result.candidates.slice(0, 3).map((c) => {
                  const sheet = resolveSheet(c.entry);
                  const thumb = thumbs[c.entry.id];
                  return (
                    <button
                      key={c.entry.id}
                      type="button"
                      onClick={() => {
                        if (sheet) {
                          onClose();
                          onOpenSheet(sheet);
                        }
                      }}
                      className="flex flex-col overflow-hidden rounded-xl border border-white/15 bg-white/5 p-1.5 text-left hover:bg-white/10"
                    >
                      {thumb && (
                        <img
                          src={thumb}
                          alt={c.entry.code}
                          className="h-12 w-full rounded-lg bg-white object-contain"
                        />
                      )}
                      <span className="mt-1 truncate font-mono text-[10px] font-bold text-amber-300">
                        {c.entry.code}
                      </span>
                      <span className="line-clamp-1 text-[10px] text-white/75">
                        {c.entry.title}
                      </span>
                      <span className="mt-0.5 truncate font-mono text-[9px] text-emerald-300/80">
                        {Math.round(c.score * 100)}%
                        {c.chamferScore !== undefined ? ` · Ch ${Math.round(c.chamferScore * 100)}%` : ''}
                        {c.inliers ? ` · ${c.inliers} inl` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-11 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs font-semibold hover:bg-white/20"
              >
                <ImagePlus className="h-4 w-4" />
                <span>Galería</span>
              </button>

              {frozenPhotoUrl ? (
                <button
                  type="button"
                  onClick={() => startCamera(facingMode)}
                  className="flex h-12 items-center gap-2 rounded-full bg-amber-500 px-5 text-xs font-bold text-black"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>Nueva foto / Cámara</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCapturePhoto}
                  disabled={!cameraReady}
                  aria-label="Capturar foto y analizar"
                  className="flex h-13 w-13 items-center justify-center rounded-full border-2 border-white bg-white/15 transition active:scale-95 disabled:opacity-35"
                >
                  <Camera className="h-5 w-5 text-white" />
                </button>
              )}

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setAutoScan((v) => !v)}
                  title={autoScan ? 'Pausar auto-escaneo' : 'Activar auto-escaneo'}
                  className={`flex h-11 items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold ${
                    autoScan ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-white/70'
                  }`}
                >
                  {autoScan ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">Auto</span>
                </button>
                {!autoScan && !frozenPhotoUrl && (
                  <button
                    type="button"
                    onClick={handleManualScan}
                    className="flex h-11 items-center gap-1 rounded-xl bg-amber-500 px-3 text-[11px] font-bold text-black"
                  >
                    <ScanLine className="h-3.5 w-3.5" />
                    <span>Escanear</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
