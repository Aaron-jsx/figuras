import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import { extractCalcoScene } from '../../lesscad/calcoModel';
import { formatCadError, lessCadEngine } from '../../lesscad/engine';
import type { MeasurementRecord } from '../../lesscad/measurements';
import {
  downloadPdfBytes,
  generateVectorPdf,
  getPaperDimensionsDisplay,
} from '../../lesscad/pdfExport';
import type {
  CadLayoutInfo,
  CadTheme,
  ExerciseSheet,
  PdfColorMode,
  PdfExportConfig,
  PdfOrientation,
  PdfPaperSize,
  PdfScalePreset,
  PdfScope,
  WorldBox2D,
} from '../../lesscad/types';

interface PdfExportModalProps {
  open: boolean;
  theme: CadTheme;
  fileName: string;
  exercises: ExerciseSheet[];
  layouts: CadLayoutInfo[];
  regionBox: WorldBox2D | null;
  measurements?: MeasurementRecord[];
  initialScope?: PdfScope;
  initialExerciseIds?: string[];
  onClose: () => void;
  onRequestSelectRegion: () => void;
}

const PAPER_SIZES: Array<{ id: PdfPaperSize; label: string }> = [
  { id: 'A4', label: 'A4' },
  { id: 'A3', label: 'A3' },
  { id: 'A2', label: 'A2' },
  { id: 'A1', label: 'A1' },
  { id: 'A0', label: 'A0' },
  { id: 'extents', label: 'Auto' },
];

const SCALE_PRESETS: PdfScalePreset[] = [
  'fit',
  '1:1',
  '1:2',
  '1:5',
  '1:10',
  '1:20',
  '1:50',
  '1:100',
  '1:200',
];

export function PdfExportModal({
  open,
  theme,
  fileName,
  exercises,
  layouts,
  regionBox,
  measurements = [],
  initialScope = 'full',
  initialExerciseIds = [],
  onClose,
  onRequestSelectRegion,
}: PdfExportModalProps) {
  const [config, setConfig] = useState<PdfExportConfig>({
    scope: initialScope,
    paperSize: 'A3',
    orientation: 'auto',
    marginMm: 10,
    scalePreset: 'fit',
    colorMode: 'color',
    selectedExerciseIds: initialExerciseIds,
    selectedLayoutIds: layouts.filter((l) => !l.isModel).map((l) => l.id),
    regionBox,
    includeMeasurements: true,
  });

  const [generating, setGenerating] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [progress, setProgress] = useState({ pct: 0, label: '' });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [lastBytes, setLastBytes] = useState<Uint8Array | null>(null);

  useEffect(() => {
    if (open) {
      setConfig((prev) => ({
        ...prev,
        scope: initialScope,
        regionBox,
        selectedExerciseIds:
          initialExerciseIds.length > 0
            ? initialExerciseIds
            : prev.selectedExerciseIds.length > 0
              ? prev.selectedExerciseIds
              : exercises[0]
                ? [exercises[0].id]
                : [],
        selectedLayoutIds:
          prev.selectedLayoutIds.length > 0
            ? prev.selectedLayoutIds
            : layouts.filter((l) => !l.isModel).map((l) => l.id),
      }));
      setErrorMsg(null);
    }
  }, [open, initialScope, initialExerciseIds, regionBox, exercises, layouts]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const buildPdf = useCallback(async (): Promise<Uint8Array | null> => {
    const db = lessCadEngine.getDatabase();
    if (!db) {
      setErrorMsg('No hay ningún plano abierto para exportar.');
      return null;
    }

    setGenerating(true);
    setErrorMsg(null);
    setProgress({ pct: 5, label: 'Preparando exportación vectorial…' });

    try {
      const stem = fileName.replace(/\.(dwg|dxf)$/i, '');
      const bytes = await generateVectorPdf(
        db,
        { ...config, regionBox },
        exercises,
        layouts,
        stem,
        (pct, label) => setProgress({ pct, label }),
        measurements
      );

      setLastBytes(bytes);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        const safe = new Uint8Array(bytes.byteLength);
        safe.set(bytes);
        return URL.createObjectURL(new Blob([safe.buffer], { type: 'application/pdf' }));
      });
      return bytes;
    } catch (err) {
      setErrorMsg(formatCadError(err));
      return null;
    } finally {
      setGenerating(false);
    }
  }, [config, regionBox, exercises, layouts, fileName]);

  const handleDownload = async () => {
    const bytes = lastBytes ?? (await buildPdf());
    if (!bytes) return;
    const stem = fileName.replace(/\.(dwg|dxf)$/i, '');
    const suffix =
      config.scope === 'exercises'
        ? `-${config.selectedExerciseIds.length}-laminas`
        : config.scope === 'layouts'
          ? '-presentaciones'
          : config.scope === 'region'
            ? '-region'
            : '';
    downloadPdfBytes(bytes, `${stem}${suffix}.pdf`);
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2200);
  };

  const handleDownloadPng = () => {
    const db = lessCadEngine.getDatabase();
    if (!db) {
      setErrorMsg('Abre un plano primero para exportar PNG.');
      return;
    }

    let targetBounds = lessCadEngine.getCurrentViewBox();
    let targetTitle = fileName.replace(/\.(dwg|dxf)$/i, '');
    let cacheKey: string | undefined;

    if (config.scope === 'exercises' && config.selectedExerciseIds.length > 0) {
      const ex = exercises.find((e) => e.id === config.selectedExerciseIds[0]);
      if (ex) {
        targetBounds = ex.bounds;
        targetTitle = `${ex.code}`;
        cacheKey = ex.id;
      }
    } else if (config.scope === 'region' && regionBox) {
      targetBounds = regionBox;
      targetTitle = `${targetTitle}-region`;
    }

    const scene = extractCalcoScene(db, targetTitle, targetBounds, cacheKey);
    const bw = Math.max(1, scene.bounds.maxX - scene.bounds.minX);
    const bh = Math.max(1, scene.bounds.maxY - scene.bounds.minY);

    const outW = 2400;
    const outH = Math.max(800, Math.min(3200, Math.round(outW * (bh / bw))));
    const pad = 48;

    const offscreen = document.createElement('canvas');
    offscreen.width = outW;
    offscreen.height = outH;
    const ctx = offscreen.getContext('2d', { alpha: false });
    if (!ctx) {
      setErrorMsg('No se pudo generar la imagen PNG.');
      return;
    }

    const isDarkBg = theme === 'dark' && config.colorMode !== 'monochrome';
    ctx.fillStyle = isDarkBg ? '#0E1116' : '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);

    const scale = Math.min((outW - pad * 2) / bw, (outH - pad * 2) / bh);
    const cx = (scene.bounds.minX + scene.bounds.maxX) / 2;
    const cy = (scene.bounds.minY + scene.bounds.maxY) / 2;

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    ctx.scale(scale, -scale);
    ctx.translate(-cx, -cy);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.4 / scale, 0.05);

    const mono = config.colorMode === 'monochrome';
    for (const d of scene.drawables) {
      let col = mono ? '#000000' : d.color ?? '#111827';
      if (isDarkBg && (col === '#111827' || col === '#000000')) col = '#F1F5F9';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;

      if (d.kind === 'line') {
        ctx.beginPath();
        ctx.moveTo(d.x1, d.y1);
        ctx.lineTo(d.x2, d.y2);
        ctx.stroke();
      } else if (d.kind === 'polyline' && d.points.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(d.points[0].x, d.points[0].y);
        for (let i = 1; i < d.points.length; i++) {
          ctx.lineTo(d.points[i].x, d.points[i].y);
        }
        if (d.closed) ctx.closePath();
        ctx.stroke();
      } else if (d.kind === 'circle' && d.r > 0) {
        ctx.beginPath();
        ctx.arc(d.cx, d.cy, d.r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (d.kind === 'arc' && d.r > 0) {
        ctx.beginPath();
        ctx.arc(d.cx, d.cy, d.r, d.startAngle, d.endAngle);
        ctx.stroke();
      } else if (d.kind === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(d.cx, d.cy, d.rx, d.ry, d.rotation, d.startAngle, d.endAngle);
        ctx.stroke();
      } else if (d.kind === 'text' && d.text) {
        const fontPx = d.height * scale;
        if (fontPx < 3) continue;
        ctx.save();
        ctx.translate(d.x, d.y);
        if (d.rotation) ctx.rotate(d.rotation);
        ctx.scale(1 / scale, -1 / scale);
        ctx.font = `500 ${Math.min(72, fontPx)}px Archivo, sans-serif`;
        ctx.fillText(d.text, 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();

    const safeName = targetTitle.replace(/[^\w\-áéíóúñÁÉÍÓÚÑ\s]/g, '').trim() || 'lesscad';
    offscreen.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeName}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2200);
    }, 'image/png');
  };

  if (!open) return null;

  const isDark = theme === 'dark';
  const surface = isDark
    ? 'bg-[#141820] text-slate-100 border-white/12'
    : 'bg-white text-[#0B0F19] border-slate-900/12';
  const subBg = isDark ? 'bg-white/[0.04] border-white/10' : 'bg-slate-50 border-slate-900/10';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const toggleExercise = (id: string) => {
    setLastBytes(null);
    setConfig((prev) => ({
      ...prev,
      selectedExerciseIds: prev.selectedExerciseIds.includes(id)
        ? prev.selectedExerciseIds.filter((x) => x !== id)
        : [...prev.selectedExerciseIds, id],
    }));
  };

  const toggleLayout = (id: string) => {
    setLastBytes(null);
    setConfig((prev) => ({
      ...prev,
      selectedLayoutIds: prev.selectedLayoutIds.includes(id)
        ? prev.selectedLayoutIds.filter((x) => x !== id)
        : [...prev.selectedLayoutIds, id],
    }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Exportación profesional a PDF vectorial"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:h-[min(86dvh,780px)] sm:max-w-4xl sm:rounded-2xl ${surface}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-current/10 px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600/12 text-blue-600">
              <Printer className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-tight sm:text-base">
                Exportar PDF Vectorial
              </h2>
              <p className={`font-mono-tabular text-[11px] ${muted}`}>
                {getPaperDimensionsDisplay(config.paperSize, config.orientation)} ·{' '}
                {config.colorMode === 'monochrome' ? 'Monocromo' : 'Color'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar exportación PDF"
            className="tactile-btn flex h-10 w-10 items-center justify-center rounded-xl hover:bg-current/8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="cad-scroll grid flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[360px_1fr]">
          {/* Configuration column */}
          <div className="space-y-4 border-b border-current/10 p-4 md:border-r md:border-b-0 md:overflow-y-auto">
            {/* Scope */}
            <div>
              <label className={`mb-1.5 block text-[11px] font-bold tracking-wider uppercase ${muted}`}>
                Contenido a exportar
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'full', label: 'Plano completo' },
                    { id: 'exercises', label: 'Ejercicios' },
                    { id: 'layouts', label: 'Presentaciones' },
                    { id: 'region', label: 'Región' },
                  ] as Array<{ id: PdfScope; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setLastBytes(null);
                      setConfig((p) => ({ ...p, scope: item.id }));
                    }}
                    className={`tactile-btn min-h-[40px] rounded-xl border px-2.5 text-xs font-semibold ${
                      config.scope === item.id
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : `${subBg} hover:bg-current/5`
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scope details */}
            {config.scope === 'region' && (
              <div className={`rounded-xl border p-3 text-xs ${subBg}`}>
                {regionBox ? (
                  <div className="space-y-2">
                    <p className="font-semibold">Región seleccionada lista</p>
                    <p className={`font-mono-tabular text-[11px] ${muted}`}>
                      {Math.round(regionBox.maxX - regionBox.minX)} ×{' '}
                      {Math.round(regionBox.maxY - regionBox.minY)} uds
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestSelectRegion();
                      }}
                      className="tactile-btn min-h-[36px] rounded-lg border border-current/15 px-3 text-[11px] font-semibold"
                    >
                      Volver a seleccionar
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className={muted}>Aún no has marcado una región en el plano.</p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestSelectRegion();
                      }}
                      className="tactile-btn min-h-[38px] w-full rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white"
                    >
                      Marcar región en el plano
                    </button>
                  </div>
                )}
              </div>
            )}

            {config.scope === 'exercises' && (
              <div className={`rounded-xl border p-2.5 ${subBg}`}>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-bold">
                    {config.selectedExerciseIds.length} seleccionados (1 pág. c/u)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLastBytes(null);
                      setConfig((p) => ({
                        ...p,
                        selectedExerciseIds:
                          p.selectedExerciseIds.length === exercises.length
                            ? []
                            : exercises.map((e) => e.id),
                      }));
                    }}
                    className="text-[11px] font-semibold text-blue-600"
                  >
                    {config.selectedExerciseIds.length === exercises.length
                      ? 'Ninguno'
                      : 'Todos'}
                  </button>
                </div>
                <div className="cad-scroll max-h-40 space-y-1 overflow-y-auto pr-1">
                  {exercises.map((ex) => {
                    const checked = config.selectedExerciseIds.includes(ex.id);
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => toggleExercise(ex.id)}
                        className="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs hover:bg-current/5"
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            checked ? 'border-blue-600 bg-blue-600 text-white' : 'border-current/25'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" />}
                        </span>
                        <span className="font-mono-tabular shrink-0 text-[10px] font-bold opacity-70">
                          {ex.code}
                        </span>
                        <span className="truncate">{ex.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {config.scope === 'layouts' && (
              <div className={`rounded-xl border p-2.5 ${subBg}`}>
                <p className="mb-2 text-[11px] font-bold">
                  Presentaciones del archivo
                </p>
                <div className="space-y-1">
                  {layouts.map((lay) => {
                    const checked = config.selectedLayoutIds.includes(lay.id);
                    return (
                      <button
                        key={lay.id}
                        type="button"
                        onClick={() => toggleLayout(lay.id)}
                        className="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs hover:bg-current/5"
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            checked ? 'border-blue-600 bg-blue-600 text-white' : 'border-current/25'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" />}
                        </span>
                        <span className="font-medium">{lay.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Paper Size */}
            <div>
              <label className={`mb-1.5 block text-[11px] font-bold tracking-wider uppercase ${muted}`}>
                Tamaño de papel
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {PAPER_SIZES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setLastBytes(null);
                      setConfig((prev) => ({ ...prev, paperSize: p.id }));
                    }}
                    className={`tactile-btn font-mono-tabular min-h-[38px] rounded-xl border text-xs font-bold ${
                      config.paperSize === p.id
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : `${subBg} hover:bg-current/5`
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Orientation & Color */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={`mb-1.5 block text-[11px] font-bold tracking-wider uppercase ${muted}`}>
                  Orientación
                </label>
                <select
                  value={config.orientation}
                  onChange={(e) => {
                    setLastBytes(null);
                    setConfig((p) => ({
                      ...p,
                      orientation: e.target.value as PdfOrientation,
                    }));
                  }}
                  className={`min-h-[40px] w-full rounded-xl border px-2.5 text-xs font-semibold outline-none ${subBg}`}
                >
                  <option value="auto">Automática</option>
                  <option value="landscape">Horizontal</option>
                  <option value="portrait">Vertical</option>
                </select>
              </div>

              <div>
                <label className={`mb-1.5 block text-[11px] font-bold tracking-wider uppercase ${muted}`}>
                  Trazado
                </label>
                <select
                  value={config.colorMode}
                  onChange={(e) => {
                    setLastBytes(null);
                    setConfig((p) => ({
                      ...p,
                      colorMode: e.target.value as PdfColorMode,
                    }));
                  }}
                  className={`min-h-[40px] w-full rounded-xl border px-2.5 text-xs font-semibold outline-none ${subBg}`}
                >
                  <option value="color">Color de capas</option>
                  <option value="monochrome">Monocromo (B/N)</option>
                </select>
              </div>
            </div>

            {/* Scale & Margin */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={`mb-1.5 block text-[11px] font-bold tracking-wider uppercase ${muted}`}>
                  Escala
                </label>
                <select
                  value={config.scalePreset}
                  onChange={(e) => {
                    setLastBytes(null);
                    setConfig((p) => ({
                      ...p,
                      scalePreset: e.target.value as PdfScalePreset,
                    }));
                  }}
                  className={`font-mono-tabular min-h-[40px] w-full rounded-xl border px-2.5 text-xs font-semibold outline-none ${subBg}`}
                >
                  {SCALE_PRESETS.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc === 'fit' ? 'Ajustar' : sc}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={`mb-1.5 block text-[11px] font-bold tracking-wider uppercase ${muted}`}>
                  Margen (mm)
                </label>
                <select
                  value={config.marginMm}
                  onChange={(e) => {
                    setLastBytes(null);
                    setConfig((p) => ({ ...p, marginMm: Number(e.target.value) }));
                  }}
                  className={`font-mono-tabular min-h-[40px] w-full rounded-xl border px-2.5 text-xs font-semibold outline-none ${subBg}`}
                >
                  <option value={0}>0 mm</option>
                  <option value={5}>5 mm</option>
                  <option value={10}>10 mm</option>
                  <option value={15}>15 mm</option>
                  <option value={20}>20 mm</option>
                </select>
              </div>
            </div>

            {measurements.some((m) => m.visible) && (
              <button
                type="button"
                onClick={() => {
                  setLastBytes(null);
                  setConfig((p) => ({
                    ...p,
                    includeMeasurements: !p.includeMeasurements,
                  }));
                }}
                className={`flex min-h-[40px] w-full items-center justify-between rounded-xl border px-3 text-xs font-semibold ${subBg}`}
              >
                <span>Incluir mediciones ({measurements.filter((m) => m.visible).length})</span>
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-md border ${
                    config.includeMeasurements
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-current/25'
                  }`}
                >
                  {config.includeMeasurements && <Check className="h-3.5 w-3.5" />}
                </span>
              </button>
            )}

            {errorMsg && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-500">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Live Vector Preview Column */}
          <div className="flex min-h-[260px] flex-col p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className={`text-[11px] font-bold tracking-wider uppercase ${muted}`}>
                Vista previa de impresión
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={generating}
                  onClick={buildPdf}
                  className="tactile-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-current/15 px-3 text-xs font-semibold hover:bg-current/5 disabled:opacity-50"
                >
                  {generating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  Generar vista previa
                </button>
                {previewUrl && (
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="tactile-btn inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-current/15 px-2.5 text-xs font-semibold hover:bg-current/5"
                    title="Abrir PDF en nueva pestaña"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>

            <div
              className={`relative flex flex-1 items-center justify-center overflow-hidden rounded-2xl border p-4 ${subBg}`}
            >
              {generating ? (
                <div className="flex flex-col items-center gap-2 p-6 text-center">
                  <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
                  <p className="text-xs font-semibold">{progress.label}</p>
                  <p className={`font-mono-tabular text-[11px] ${muted}`}>
                    {progress.pct}%
                  </p>
                </div>
              ) : previewUrl && lastBytes ? (
                <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
                  {/* Architectural Sheet Proportion Preview */}
                  <div
                    className="relative flex w-44 items-center justify-center rounded-sm border border-slate-900/20 bg-white shadow-lg"
                    style={{
                      aspectRatio:
                        config.orientation === 'portrait' ? '1 / 1.414' : '1.414 / 1',
                    }}
                  >
                    <div
                      className="flex h-full w-full items-center justify-center border border-dashed border-blue-500/40"
                      style={{
                        margin: `${Math.max(4, Math.round(config.marginMm * 0.6))}px`,
                      }}
                    >
                      <div className="space-y-1 px-2">
                        <FileText className="mx-auto h-7 w-7 text-blue-600" strokeWidth={1.6} />
                        <p className="font-mono-tabular text-[10px] font-bold text-slate-800">
                          {getPaperDimensionsDisplay(config.paperSize, config.orientation)}
                        </p>
                        <p className="font-mono-tabular text-[9px] text-slate-500">
                          {(lastBytes.byteLength / (1024 * 1024)).toFixed(2)} MB · Vectorial
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className="text-xs font-bold">
                      Documento PDF vectorial listo
                    </p>
                    <p className={`text-[11px] ${muted}`}>
                      Textos, líneas, arcos y cotas exportados como vectores puros.
                    </p>
                  </div>

                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="tactile-btn inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-current/15 px-4 text-xs font-semibold hover:bg-current/5"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Abrir vista previa en pestaña
                  </a>
                </div>
              ) : (
                <div className="flex max-w-xs flex-col items-center gap-2 p-6 text-center">
                  <FileText className={`h-8 w-8 ${muted}`} strokeWidth={1.5} />
                  <p className="text-xs font-semibold">
                    PDF Vectorial de Alta Precisión
                  </p>
                  <p className={`text-[11px] leading-relaxed ${muted}`}>
                    Toca «Generar vista previa» para inspeccionar el encuadre real o pulsa «Descargar PDF» directamente.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-current/10 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="tactile-btn min-h-[44px] rounded-xl border border-current/15 px-4 text-xs font-semibold hover:bg-current/5"
          >
            Cerrar
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="tactile-btn inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-current/15 px-3.5 text-xs font-semibold hover:bg-current/5"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Imagen PNG</span>
            </button>

            <button
              type="button"
              disabled={generating || (config.scope === 'region' && !regionBox)}
              onClick={handleDownload}
              className="tactile-btn inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-45"
            >
              {generating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : downloaded ? (
                <Check className="h-4 w-4" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {downloaded ? 'Descargado' : 'Exportar PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
