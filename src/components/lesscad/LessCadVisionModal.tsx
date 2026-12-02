import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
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
  ScanLine,
  SunMedium,
  SwitchCamera,
  X,
} from 'lucide-react';
import { extractCalcoScene, renderCalcoThumbnail } from '../../lesscad/calcoModel';
import { lessCadEngine } from '../../lesscad/engine';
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

const PROC_W = 240;
const PROC_H = 170;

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
    desc: 'Combina el dibujo completo con lectura OCR del título y número de lámina.',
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
    desc: 'Lee el título o número (ej. LAMINA 28) con OCR local cuando las líneas son tenues.',
  },
  {
    id: 'compare',
    label: 'Comparar',
    desc: 'Superpone el plano DWG original encima del papel para revisar tu dibujo.',
  },
];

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
  const ocrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const grayBufRef = useRef<Uint8Array>(new Uint8Array(PROC_W * PROC_H));
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<VisionTemporalTracker>(new VisionTemporalTracker());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [catalog, setCatalog] = useState<VisionCatalogEntry[] | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);

  // Real hardware capabilities (never faked!)
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number; step: number } | null>(
    null
  );
  const [zoomVal, setZoomVal] = useState(1);

  // Recognition state & controls
  const [mode, setMode] = useState<VisionSearchMode>('auto');
  const [autoScan, setAutoScan] = useState(true);
  const [showHud, setShowHud] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [result, setResult] = useState<VisionFrameResult | null>(null);
  const [ocrTokens, setOcrTokens] = useState<string[]>([]);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [arOpacity, setArOpacity] = useState(0.6);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [frozenPhotoUrl, setFrozenPhotoUrl] = useState<string | null>(null);

  // Lazy-load index & release on unmount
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
      // Ignore if driver rejects dynamic zoom
    }
  };

  // Real-time CV Overlay HUD
  const drawHud = useCallback(
    (res: VisionFrameResult) => {
      const hud = hudCanvasRef.current;
      if (!hud) return;
      const w = hud.clientWidth || window.innerWidth;
      const h = hud.clientHeight || window.innerHeight;
      if (hud.width !== w || hud.height !== h) {
        hud.width = w;
        hud.height = h;
      }
      const ctx = hud.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      if (!showHud) return;

      const { quad, lines, intersections, textRegions, keypoints, figureBox } = res.telemetry;

      // 1. Document Quad & Corners
      if (quad) {
        const pts = quad.map((p) => ({ x: p.x * w, y: p.y * h }));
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

        // AR Compare Overlay (in Compare mode or when confirmed)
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

      // 2. Figure ROI highlight in Figure mode
      if (mode === 'figure' && figureBox) {
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(
          figureBox.minX * w,
          figureBox.minY * h,
          (figureBox.maxX - figureBox.minX) * w,
          (figureBox.maxY - figureBox.minY) * h
        );
        ctx.restore();
      }

      // 3. Real Detected Lines (horizontal, vertical, diagonal)
      if (lines.length > 0) {
        ctx.save();
        ctx.lineWidth = 1.1;
        for (const l of lines) {
          ctx.strokeStyle =
            l.orientation === 'diagonal'
              ? 'rgba(56, 189, 248, 0.7)'
              : 'rgba(16, 185, 129, 0.55)';
          ctx.beginPath();
          ctx.moveTo(l.x1 * w, l.y1 * h);
          ctx.lineTo(l.x2 * w, l.y2 * h);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4. Real Geometric Intersections
      if (intersections.length > 0) {
        ctx.save();
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 1.3;
        for (const pt of intersections) {
          const ix = pt.x * w;
          const iy = pt.y * h;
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
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.75)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        for (const tr of textRegions) {
          ctx.strokeRect(tr.x * w, tr.y * h, tr.w * w, tr.h * h);
        }
        ctx.restore();
      }

      // 6. Real Corner Keypoints
      if (keypoints.length > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
        for (const kp of keypoints) {
          ctx.fillRect(kp.x * w - 1.5, kp.y * h - 1.5, 3, 3);
        }
        ctx.restore();
      }
    },
    [arOpacity, mode, showHud]
  );

  const processSource = useCallback(
    (source: CanvasImageSource, tokensOverride?: string[]) => {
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

      pCtx.drawImage(source, 0, 0, PROC_W, PROC_H);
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
        mode
      );
      setResult(res);
      drawHud(res);
    },
    [catalog, drawHud, mode, ocrTokens]
  );

  const runOcrOnSource = useCallback(
    async (source: CanvasImageSource) => {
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
          processSource(source, ocr.tokens);
        }
      } catch {
        // Non-fatal OCR error
      } finally {
        setOcrRunning(false);
      }
    },
    [ocrRunning, processSource]
  );

  // Capture photo from live video & run full multi-pass + OCR
  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    const snap = document.createElement('canvas');
    snap.width = video.videoWidth || 1280;
    snap.height = video.videoHeight || 720;
    const sCtx = snap.getContext('2d');
    if (!sCtx) return;
    sCtx.drawImage(video, 0, 0, snap.width, snap.height);
    const url = snap.toDataURL('image/jpeg', 0.92);
    setFrozenPhotoUrl(url);
    trackerRef.current.reset();
    processSource(snap);
    processSource(snap);
    processSource(snap);
    runOcrOnSource(snap);
  };

  // Manual single-frame scan
  const handleManualScan = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    processSource(video);
    if (mode === 'text' || mode === 'auto') {
      runOcrOnSource(video);
    }
  };

  // Adaptive ~5Hz loop when autoScan is active
  useEffect(() => {
    if (!cameraReady || !catalog || frozenPhotoUrl || !autoScan) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        processSource(video);
      }
    }, 190);
    return () => window.clearInterval(timer);
  }, [autoScan, cameraReady, catalog, frozenPhotoUrl, processSource]);

  // Lazy DWG thumbnails for candidates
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

  const handlePhotoUpload = (file: File) => {
    const url = URL.createObjectURL(file);
    setFrozenPhotoUrl(url);
    trackerRef.current.reset();
    const img = new Image();
    img.onload = () => {
      processSource(img);
      processSource(img);
      processSource(img);
      runOcrOnSource(img);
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
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handlePhotoUpload(f);
            e.currentTarget.value = '';
          }}
        />

        {/* Top Technical Viewfinder Bar */}
        <header className="relative z-20 flex items-center justify-between border-b border-white/10 bg-black/70 px-3.5 py-2.5 backdrop-blur-md">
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

        {/* Full-Bleed Camera Viewport + Real-Time CV HUD */}
        <div className="relative flex-1 overflow-hidden bg-[#07090D]">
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

          {/* Subtle Technical Telemetry Readout (Top Left) */}
          {result && showHud && (
            <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-1.5 font-mono text-[10px]">
              <span className="rounded bg-black/70 px-2 py-0.5 text-emerald-300">
                Lín: {result.telemetry.lines.length}
              </span>
              <span className="rounded bg-black/70 px-2 py-0.5 text-amber-300">
                Int: {result.telemetry.intersections.length}
              </span>
              <span className="rounded bg-black/70 px-2 py-0.5 text-sky-300">
                Txt: {result.telemetry.textRegions.length}
              </span>
            </div>
          )}

          {/* Contextual Personalized Guidance Pill */}
          {result && !result.confirmedEntry && (
            <div className="pointer-events-none absolute inset-x-4 bottom-3 flex justify-center">
              <div className="rounded-full border border-white/15 bg-black/80 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-md">
                {result.message}
              </div>
            </div>
          )}

          {/* Hardware Zoom Slider (only when device supports optical/digital camera zoom) */}
          {zoomRange && !frozenPhotoUrl && (
            <div className="absolute right-3 top-1/2 flex -translate-y-1/2 flex-col items-center gap-1.5 rounded-2xl border border-white/15 bg-black/70 px-2 py-3 backdrop-blur-md">
              <span className="font-mono text-[9px] text-white/70">
                {zoomVal.toFixed(1)}×
              </span>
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

          {/* Instructions Overlay */}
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
                  <li>• <strong>Automático:</strong> combina geometría y texto OCR.</li>
                  <li>• <strong>Documento:</strong> encuadra las 4 esquinas de la lámina.</li>
                  <li>• <strong>Figura:</strong> apunta solo a una construcción sin bordes.</li>
                  <li>• <strong>Texto:</strong> lee el título y número de lámina con OCR local.</li>
                  <li>• <strong>Comparar:</strong> proyecta el DWG real encima del papel.</li>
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
          {/* 5 Modes + Active Mode Explanation */}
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
                      const img = new Image();
                      img.onload = () => {
                        processSource(img);
                        processSource(img);
                        processSource(img);
                      };
                      img.src = frozenPhotoUrl;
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
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Camera Shutter & Controls Bar */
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
                  <span>Repetir escaneo</span>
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
