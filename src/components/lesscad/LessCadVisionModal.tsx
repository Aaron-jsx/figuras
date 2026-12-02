import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Eye,
  FileDown,
  Focus,
  ImagePlus,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  SunMedium,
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
  VisionTemporalTracker,
} from '../../lesscad/visionEngine';
import { applyHomography, solveHomography } from '../../lesscad/visionFeatures';

interface LessCadVisionModalProps {
  exercises: ExerciseSheet[];
  onClose: () => void;
  onOpenSheet: (sheet: ExerciseSheet) => void;
  onCalcarSheet: (sheet: ExerciseSheet) => void;
  onExportPdfSheet: (sheet: ExerciseSheet) => void;
  onOpenExercises: () => void;
}

const PROC_W = 240;
const PROC_H = 170;

export function LessCadVisionModal({
  exercises,
  onClose,
  onOpenSheet,
  onCalcarSheet,
  onExportPdfSheet,
  onOpenExercises,
}: LessCadVisionModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const procCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const grayBufRef = useRef<Uint8Array>(new Uint8Array(PROC_W * PROC_H));
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<VisionTemporalTracker>(new VisionTemporalTracker());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [catalog, setCatalog] = useState<VisionCatalogEntry[] | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [result, setResult] = useState<VisionFrameResult | null>(null);
  const [arEnabled, setArEnabled] = useState(true);
  const [arOpacity, setArOpacity] = useState(0.55);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [frozenPhotoUrl, setFrozenPhotoUrl] = useState<string | null>(null);

  // Lazy-load vision index only when modal opens; free memory on exit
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

    return () => {
      cancelled = true;
      clearVisionCatalogMemory();
    };
  }, []);

  // Start rear camera
  const startCamera = useCallback(async () => {
    setCameraError(null);
    setFrozenPhotoUrl(null);
    trackerRef.current.reset();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Tu navegador no expone cámara en vivo; puedes subir una foto.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
      }
    } catch {
      setCameraError(
        'No se pudo abrir la cámara trasera. Puedes tomar o subir una fotografía desde tu galería.'
      );
    }
  }, []);

  useEffect(() => {
    startCamera();
    return () => {
      if (streamRef.current) {
        for (const t of streamRef.current.getTracks()) t.stop();
        streamRef.current = null;
      }
    };
  }, [startCamera]);

  // Draw real-time CV HUD + optional AR vector overlay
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

      const { quad, keypoints } = res.telemetry;

      // 1. Real detected document quad
      if (quad) {
        const pts = quad.map((p) => ({ x: p.x * w, y: p.y * h }));
        ctx.save();
        ctx.strokeStyle =
          res.status === 'confirmed'
            ? '#10B981'
            : res.status === 'verifying'
            ? '#3B82F6'
            : '#F59E0B';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.lineTo(pts[2].x, pts[2].y);
        ctx.lineTo(pts[3].x, pts[3].y);
        ctx.closePath();
        ctx.stroke();

        // Corner brackets
        for (const pt of pts) {
          ctx.fillStyle = ctx.strokeStyle;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // 2. Experimental Architecture AR Vector Overlay when matched
        if (arEnabled && res.confirmedEntry) {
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
              ctx.lineWidth = 1.4;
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

      // 3. Real detected corner/intersection keypoints
      if (keypoints.length > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
        for (const kp of keypoints) {
          const kx = kp.x * w;
          const ky = kp.y * h;
          ctx.fillRect(kx - 2, ky - 2, 4, 4);
        }
        ctx.restore();
      }
    },
    [arEnabled, arOpacity]
  );

  // Process a single ImageBitmap / Video / Image frame
  const processSource = useCallback(
    (source: CanvasImageSource) => {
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

      const res = trackerRef.current.evaluate(gray, PROC_W, PROC_H, catalog);
      setResult(res);
      drawHud(res);
    },
    [catalog, drawHud]
  );

  // Adaptive ~5Hz camera analysis loop (separates smooth video from CV analysis)
  useEffect(() => {
    if (!cameraReady || !catalog || frozenPhotoUrl) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        processSource(video);
      }
    }, 190);
    return () => window.clearInterval(timer);
  }, [cameraReady, catalog, frozenPhotoUrl, processSource]);

  // Generate real DWG thumbnails for candidates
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

  // Upload or capture photo fallback
  const handlePhotoUpload = (file: File) => {
    const url = URL.createObjectURL(file);
    setFrozenPhotoUrl(url);
    trackerRef.current.reset();
    const img = new Image();
    img.onload = () => {
      if (!catalog) return;
      // Evaluate 3 times on static image to confirm if clear
      processSource(img);
      processSource(img);
      processSource(img);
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
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white select-none">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handlePhotoUpload(f);
          e.currentTarget.value = '';
        }}
      />

      {/* Top Vision Bar */}
      <header className="relative z-20 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
            <Camera className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-xs font-bold tracking-tight">LessCAD Vision</h2>
            <p className="text-[10px] text-white/60">
              {catalog ? `${catalog.length} láminas indexadas localmente` : 'Cargando índice…'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {result?.confirmedEntry && (
            <button
              type="button"
              onClick={() => setArEnabled((v) => !v)}
              className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold ${
                arEnabled ? 'bg-sky-500 text-white' : 'bg-white/10 text-white/80'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              AR
            </button>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-9 items-center gap-1 rounded-xl bg-white/12 px-2.5 text-[11px] font-bold hover:bg-white/20"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Foto</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar LessCAD Vision"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/12 hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Camera / Frozen Image + Real-Time CV HUD */}
      <div className="relative flex-1 overflow-hidden">
        {frozenPhotoUrl ? (
          <img
            src={frozenPhotoUrl}
            alt="Foto capturada"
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

        {!catalog && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60">
            <div className="flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-xs font-semibold">
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              <span>Preparando reconocimiento local…</span>
            </div>
          </div>
        )}

        {cameraError && !frozenPhotoUrl && (
          <div className="absolute inset-x-4 top-1/3 mx-auto max-w-sm rounded-2xl border border-white/15 bg-slate-900/95 p-4 text-center">
            <p className="text-xs leading-relaxed text-white/85">{cameraError}</p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-sky-500 text-xs font-bold text-white"
            >
              <ImagePlus className="h-4 w-4" />
              <span>Elegir o tomar fotografía</span>
            </button>
          </div>
        )}

        {/* Personalized Real-Time Status Pill */}
        {result && (
          <div className="pointer-events-none absolute inset-x-4 top-3 flex justify-center">
            <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/75 px-3.5 py-1.5 text-xs font-semibold backdrop-blur-md">
              {result.status === 'confirmed' ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-sky-400" />
              )}
              <span>{result.message}</span>
              <span className="font-mono text-[10px] text-white/50">
                {result.processTimeMs}ms
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Match / Candidates Card */}
      <div className="relative z-20 border-t border-white/12 bg-slate-950/95 p-3 pb-[max(14px,env(safe-area-inset-bottom))] backdrop-blur-md">
        {result?.confirmedEntry ? (
          (() => {
            const entry = result.confirmedEntry;
            const sheet = resolveSheet(entry);
            const thumb = thumbs[entry.id];
            return (
              <div className="mx-auto max-w-xl space-y-3">
                <div className="flex items-center gap-3">
                  {thumb && (
                    <img
                      src={thumb}
                      alt={entry.code}
                      className="h-16 w-24 shrink-0 rounded-xl border border-white/15 bg-white object-contain p-1"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-emerald-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                        {entry.code}
                      </span>
                      <span className="text-[10px] font-semibold text-emerald-400">
                        Coincidencia verificada
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs font-bold">{entry.title}</p>
                  </div>
                  {frozenPhotoUrl && (
                    <button
                      type="button"
                      onClick={startCamera}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
                      title="Escanear otra"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {arEnabled && (
                  <div className="flex items-center gap-2 text-[11px] text-white/75">
                    <Eye className="h-3.5 w-3.5 text-sky-400" />
                    <span>Opacidad AR</span>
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
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onCalcarSheet(sheet);
                      }}
                      className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-amber-500 text-xs font-bold text-white hover:bg-amber-600"
                    >
                      <SunMedium className="h-4 w-4" />
                      Calcar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSheet(sheet);
                      }}
                      className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-blue-600 text-xs font-bold text-white hover:bg-blue-700"
                    >
                      <Focus className="h-4 w-4" />
                      Abrir lámina
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onExportPdfSheet(sheet);
                      }}
                      className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white/12 text-xs font-bold hover:bg-white/20"
                    >
                      <FileDown className="h-4 w-4" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenExercises();
                      }}
                      className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white/12 text-xs font-bold hover:bg-white/20"
                    >
                      <Layers className="h-4 w-4" />
                      Ejercicio
                    </button>
                  </div>
                )}
              </div>
            );
          })()
        ) : result?.status === 'ambiguous' && result.candidates.length > 0 ? (
          <div className="mx-auto max-w-xl space-y-2">
            <p className="text-[11px] font-semibold text-amber-300">
              Candidatos similares — toca el tuyo:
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
                        className="h-14 w-full rounded-lg bg-white object-contain"
                      />
                    )}
                    <span className="mt-1 truncate font-mono text-[10px] font-bold text-sky-300">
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
          <div className="mx-auto flex max-w-xl items-center justify-between text-xs text-white/70">
            <span>
              Encuadra la hoja completa sobre una mesa iluminada para reconocerla automáticamente.
            </span>
            {frozenPhotoUrl && (
              <button
                type="button"
                onClick={startCamera}
                className="ml-2 shrink-0 rounded-xl bg-white/15 px-3 py-1.5 text-[11px] font-bold text-white"
              >
                Reintentar
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
