import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  FolderOpen,
  History,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  type CadProjectMeta,
  createBlankCadDocument,
  createMechanicalBracketStarterDocument,
  createPavilionStarterDocument,
  deleteCadProject,
  listSavedProjectMetas,
  loadAutosaveRecoverySnapshot,
  loadCadDocument,
} from '../../cad/cadStorage';
import { exportDocumentToDxf } from '../../cad/formats/dxfFormat';
import type { DwgImportProgress } from '../../cad/dwgWorker';
import { CAD_FORMAT_CAPABILITIES, importCadFile } from '../../cad/formats/formatRegistry';
import { exportDocumentToGlbOrGltf } from '../../cad/formats/gltfFormat';
import {
  exportDocumentToFbxAscii,
  exportDocumentToIfc,
  exportDocumentToIges,
  exportDocumentToObj,
  exportDocumentToStep,
  exportDocumentToStlBinary,
} from '../../cad/formats/meshFormats';
import { exportDocumentToVectorPdf } from '../../cad/formats/pdfVectorFormat';
import { exportDocumentToSvg } from '../../cad/formats/svgFormat';
import type { CadDocument, CadImportResult } from '../../cad/types';

export interface CadFileDialogProps {
  open: boolean;
  doc: CadDocument;
  onLoadDocument: (nextDoc: CadDocument, statusMsg: string) => void;
  onMergeImport: (result: CadImportResult) => void;
  onClose: () => void;
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function safeSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'lesscad-proyecto'
  );
}

export function CadFileDialog({
  open,
  doc,
  onLoadDocument,
  onMergeImport,
  onClose,
}: CadFileDialogProps) {
  const [tab, setTab] = useState<'projects' | 'import_export' | 'matrix'>('projects');
  const [metas, setMetas] = useState<CadProjectMeta[]>(() => listSavedProjectMetas());
  const [importReport, setImportReport] = useState<CadImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [dwgProgress, setDwgProgress] = useState<DwgImportProgress | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const autosaveSnap = loadAutosaveRecoverySnapshot();
  const slug = safeSlug(doc.name);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setDwgProgress(null);
    try {
      const res = await importCadFile(file, (prog) => setDwgProgress(prog));
      setImportReport(res);
      if (res.entities2d.length > 0 || res.solids3d.length > 0) {
        onMergeImport(res);
      }
    } finally {
      setBusy(false);
      setDwgProgress(null);
    }
  };

  const handleExport = async (fmt: string) => {
    setBusy(true);
    try {
      if (fmt === 'dxf') {
        downloadBlob(new Blob([exportDocumentToDxf(doc)], { type: 'application/dxf' }), `${slug}.dxf`);
      } else if (fmt === 'dwt') {
        downloadBlob(new Blob([exportDocumentToDxf(doc)], { type: 'text/plain' }), `${slug}.dwt`);
      } else if (fmt === 'svg') {
        downloadBlob(new Blob([exportDocumentToSvg(doc)], { type: 'image/svg+xml' }), `${slug}.svg`);
      } else if (fmt === 'pdf') {
        const bytes = exportDocumentToVectorPdf(doc);
        downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }), `${slug}.pdf`);
      } else if (fmt === 'stl') {
        const bytes = exportDocumentToStlBinary(doc);
        downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: 'model/stl' }), `${slug}.stl`);
      } else if (fmt === 'obj') {
        downloadBlob(new Blob([exportDocumentToObj(doc)], { type: 'text/plain' }), `${slug}.obj`);
      } else if (fmt === 'glb') {
        const bin = (await exportDocumentToGlbOrGltf(doc, true)) as Uint8Array;
        downloadBlob(new Blob([bin.buffer as ArrayBuffer], { type: 'model/gltf-binary' }), `${slug}.glb`);
      } else if (fmt === 'gltf') {
        const json = (await exportDocumentToGlbOrGltf(doc, false)) as string;
        downloadBlob(new Blob([json], { type: 'model/gltf+json' }), `${slug}.gltf`);
      } else if (fmt === 'fbx') {
        downloadBlob(new Blob([exportDocumentToFbxAscii(doc)], { type: 'text/plain' }), `${slug}.fbx`);
      } else if (fmt === 'step') {
        downloadBlob(new Blob([exportDocumentToStep(doc)], { type: 'application/step' }), `${slug}.step`);
      } else if (fmt === 'iges') {
        downloadBlob(new Blob([exportDocumentToIges(doc)], { type: 'text/plain' }), `${slug}.igs`);
      } else if (fmt === 'ifc') {
        downloadBlob(new Blob([exportDocumentToIfc(doc)], { type: 'text/plain' }), `${slug}.ifc`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Archivos, proyectos y formatos CAD"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 p-0 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-[#0B0F19]">
              Gestión de Proyectos y Formatos CAD
            </h2>
            <p className="text-[11px] text-slate-500">
              Autoguardado local + IndexedDB · Exportación e importación vectorial/3D
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar diálogo de archivos"
            className="tactile-btn flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 border-b border-slate-200 bg-slate-50 p-1.5">
          {(
            [
              { id: 'projects', label: 'Proyectos e historial' },
              { id: 'import_export', label: 'Importar / Exportar' },
              { id: 'matrix', label: 'Compatibilidad real' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-xl py-2 text-xs font-semibold ${
                tab === t.id
                  ? 'bg-[#0B0F19] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {tab === 'projects' && (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    onLoadDocument(createBlankCadDocument('Plano Nuevo'), 'Proyecto en blanco creado');
                    onClose();
                  }}
                  className="tactile-btn flex items-center justify-center gap-1.5 rounded-xl bg-[#1E40AF] px-3 py-2.5 font-semibold text-white"
                >
                  <FilePlus2 className="h-4 w-4" />
                  Nuevo en blanco
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onLoadDocument(createPavilionStarterDocument(), 'Cargado Pabellón Reticular 2D/3D');
                    onClose();
                  }}
                  className="tactile-btn rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-[#0B0F19] hover:bg-slate-100"
                >
                  Plantilla Pabellón 2D/3D
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onLoadDocument(createMechanicalBracketStarterDocument(), 'Cargado Soporte Mecánico CSG');
                    onClose();
                  }}
                  className="tactile-btn rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-[#0B0F19] hover:bg-slate-100"
                >
                  Plantilla Soporte CSG
                </button>
              </div>

              {autosaveSnap && (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#0F766E]/30 bg-[#0F766E]/10 p-3">
                  <div>
                    <p className="font-bold text-[#0F766E]">
                      Instantánea de autoguardado disponible
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {autosaveSnap.name} ·{' '}
                      {new Date(autosaveSnap.updatedAt).toLocaleTimeString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadDocument(autosaveSnap, 'Recuperada instantánea de autoguardado');
                      onClose();
                    }}
                    className="rounded-xl bg-[#0F766E] px-3 py-1.5 font-semibold text-white"
                  >
                    Recuperar
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-[#0B0F19]">
                  <History className="h-4 w-4 text-[#1E40AF]" />
                  <span>Historial guardado ({metas.length})</span>
                </div>
                {metas.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-[#0B0F19]">
                        {m.name} {m.id === doc.id ? '(Activo)' : ''}
                      </p>
                      <p className="font-mono-tabular text-[11px] text-slate-500">
                        {m.entityCount} entidades 2D · {m.solidCount} sólidos 3D · {m.units}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const loaded = await loadCadDocument(m.id);
                          if (loaded) {
                            onLoadDocument(loaded, `Abierto "${loaded.name}"`);
                            onClose();
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0B0F19] px-2.5 py-1.5 text-[11px] font-semibold text-white"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Abrir
                      </button>
                      {m.id !== doc.id && (
                        <button
                          type="button"
                          aria-label={`Eliminar ${m.name}`}
                          onClick={() => {
                            deleteCadProject(m.id);
                            setMetas(listSavedProjectMetas());
                          }}
                          className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'import_export' && (
            <>
              <div className="rounded-2xl border border-dashed border-[#1E40AF]/40 bg-[#1E40AF]/5 p-4 text-center">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".dxf,.dwt,.dwg,.svg,.pdf,.stl,.obj,.gltf,.glb,.fbx,.step,.stp,.iges,.igs,.ifc"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="tactile-btn inline-flex items-center gap-2 rounded-xl bg-[#1E40AF] px-4 py-2.5 text-xs font-bold text-white"
                >
                  <Upload className="h-4 w-4" />
                  {busy ? 'Procesando archivo…' : 'Importar DXF, DWT, SVG, STL, OBJ, GLTF/GLB, FBX, STEP, IGES, IFC o DWG'}
                </button>
                <p className="mt-2 text-[11px] text-slate-600">
                  Las entidades y mallas importadas se añaden al proyecto actual listas para editar, medir o extruir. DWG binario se procesa en Web Worker con LibreDWG WASM.
                </p>

                {busy && dwgProgress && (
                  <div className="mt-3 rounded-xl border border-[#1E40AF]/25 bg-white p-2.5 text-left">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-[#0B0F19]">
                      <span>{dwgProgress.stage}</span>
                      <span className="font-mono-tabular text-[#1E40AF]">
                        {Math.round(dwgProgress.percent)}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-[#1E40AF] transition-all duration-150"
                        style={{ width: `${Math.min(100, Math.max(4, dwgProgress.percent))}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {importReport && (
                <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center gap-1.5 font-bold text-[#0B0F19]">
                    {importReport.warnings.length > 0 ? (
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-[#0F766E]" />
                    )}
                    <span>{importReport.fileName}</span>
                  </div>
                  <p className="text-[11px] text-slate-700">{importReport.summary}</p>
                  {Object.keys(importReport.metadata).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1 font-mono-tabular text-[10px]">
                      {Object.entries(importReport.metadata).map(([k, v]) => (
                        <span
                          key={k}
                          className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-slate-700"
                        >
                          {k}: <strong>{String(v)}</strong>
                        </span>
                      ))}
                    </div>
                  )}
                  {importReport.warnings.map((w, idx) => (
                    <p key={idx} className="rounded-lg bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                      {w}
                    </p>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <p className="font-bold text-[#0B0F19]">
                  Exportar proyecto "{doc.name}"
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(
                    [
                      { id: 'dxf', label: 'AutoCAD DXF', sub: '2D + 3DFACE' },
                      { id: 'dwt', label: 'Plantilla DWT', sub: 'Esquema DXF' },
                      { id: 'svg', label: 'SVG Vectorial', sub: 'Capas <g>' },
                      { id: 'pdf', label: 'PDF Vectorial', sub: 'Plano A4' },
                      { id: 'stl', label: 'STL Binario', sub: 'Impresión 3D' },
                      { id: 'obj', label: 'Wavefront OBJ', sub: 'Malla 3D' },
                      { id: 'glb', label: 'glTF Binario .glb', sub: 'PBR 3D' },
                      { id: 'gltf', label: 'glTF JSON', sub: 'Escena 3D' },
                      { id: 'fbx', label: 'FBX 7.4 ASCII', sub: 'Intercambio' },
                      { id: 'step', label: 'STEP AP214', sub: 'ISO 10303-21' },
                      { id: 'iges', label: 'IGES 5.3', sub: '80-col CAD' },
                      { id: 'ifc', label: 'IFC BIM', sub: 'IFC2x3' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={busy}
                      onClick={() => handleExport(item.id)}
                      className="tactile-btn flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-left hover:bg-slate-50"
                    >
                      <div>
                        <div className="font-bold text-[#0B0F19]">{item.label}</div>
                        <div className="text-[10px] text-slate-500">{item.sub}</div>
                      </div>
                      <Download className="h-3.5 w-3.5 text-[#1E40AF]" />
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'matrix' && (
            <div className="space-y-2">
              {CAD_FORMAT_CAPABILITIES.map((cap) => (
                <div
                  key={cap.id}
                  className="rounded-xl border border-slate-200 p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular rounded bg-[#0B0F19] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {cap.ext}
                      </span>
                      <span className="font-bold text-[#0B0F19]">{cap.name}</span>
                    </div>
                    <span className="text-[10px] font-semibold text-slate-500">
                      {cap.category}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600">{cap.note}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono-tabular text-[10px]">
                    <span
                      className={`rounded px-1.5 py-0.5 font-semibold ${
                        cap.importSupport === 'full'
                          ? 'bg-emerald-50 text-emerald-700'
                          : cap.importSupport === 'partial'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      Import:{' '}
                      {cap.importSupport === 'full'
                        ? 'Completa'
                        : cap.importSupport === 'partial'
                          ? 'Parcial / Geometría'
                          : 'Inspector cabecera'}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-semibold ${
                        cap.exportSupport === 'full'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      Export: {cap.exportSupport === 'full' ? 'Completa' : 'Usa DXF'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
