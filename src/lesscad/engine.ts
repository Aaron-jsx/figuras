import {
  AcApDocManager,
  AcApOpenViewMode,
  AcEdOpenMode,
  AcEdViewMode,
  AcTrView2d,
  layoutBackgroundColorFromRgb,
} from '@mlightcad/cad-simple-viewer';
import {
  AcDbDatabase,
  AcDbDatabaseConverterManager,
  AcDbFileType,
  AcDbLayout,
  AcDbSysVarManager,
  AcGeBox2d,
} from '@mlightcad/data-model';
import { AcDbLibreDwgConverter } from '@mlightcad/libredwg-converter';
import {
  type ActiveEngineKind,
  type DeviceGraphicsReport,
  getRecordedErrors,
  getSavedRenderProfile,
  installGlobalErrorCapture,
  probeDeviceGraphics,
  recordCadDiagnosticError,
  type RenderProfileId,
  resolveEffectiveProfile,
  type RuntimeDiagnosticsLog,
  saveRenderProfile,
} from './adaptiveGraphics';
import {
  DEFAULT_DWG_FILENAME,
  DEFAULT_DWG_URL,
  getCachedDwgFile,
  getCachedExercises,
  setCachedDwgFile,
  setCachedExercises,
} from './cache';
import {
  type C2DEntity,
  Canvas2DFallbackViewer,
  extractCanvas2DEntities,
} from './canvas2dEngine';
import { detectExerciseSheets } from './exerciseDetector';
import {
  CadSpatialIndex,
  type IndexedCircle,
  type InspectedEntityInfo,
  type SnapPoint,
} from './spatialCad';
import type {
  ActiveCommandPrompt,
  CadEngineStats,
  CadLayerSnapshot,
  CadLayoutInfo,
  CadTheme,
  ExerciseSheet,
  WorldBox2D,
} from './types';

export function formatCadError(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message || err.name;
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    if (typeof rec.message === 'string' && rec.message) return rec.message;
    if (typeof rec.reason === 'string' && rec.reason) return rec.reason;
    try {
      return JSON.stringify(err);
    } catch {
      return 'Error desconocido en el motor CAD';
    }
  }
  return String(err ?? 'Error desconocido');
}

const LIGHT_BG_HEX = 0xffffff; // Pure white so ACI 7 text/lines auto-invert to crisp black
const DARK_BG_HEX = 0x0e1116;  // Deep drafting slate

let dwgConverterRegistered = false;

function ensureDwgConverterRegistered(): void {
  if (dwgConverterRegistered) return;
  AcDbDatabaseConverterManager.instance.register(
    AcDbFileType.DWG,
    new AcDbLibreDwgConverter({
      convertByEntityType: false,
      useWorker: true,
      parserWorkerUrl: '/workers/libredwg-parser-worker.js',
    })
  );
  dwgConverterRegistered = true;
}

export class LessCadEngine {
  private manager: AcApDocManager | null = null;
  private container: HTMLElement | null = null;
  private theme: CadTheme = 'light';
  private initialized = false;
  private currentFileName = DEFAULT_DWG_FILENAME;
  private currentFileSize = 0;
  private spatialIndex = new CadSpatialIndex();
  private viewHistory: WorldBox2D[] = [];
  private initialModelBox: WorldBox2D | null = null;

  private graphicsReport: DeviceGraphicsReport = probeDeviceGraphics();
  private preferredProfile: RenderProfileId = getSavedRenderProfile();
  private activeProfile: Exclude<RenderProfileId, 'auto'> = resolveEffectiveProfile(
    this.preferredProfile,
    this.graphicsReport
  );
  private activeEngine: ActiveEngineKind =
    this.activeProfile === 'compatibility' ? 'canvas2d' : 'webgl';
  private fallbackViewer: Canvas2DFallbackViewer | null = null;
  private cachedC2DEntities: C2DEntity[] = [];
  private contextLossCount = 0;
  private lastLoadTimeMs = 0;
  private lastFromCache = false;
  private lastEntityCount = 0;
  private resourceStatus = 'Inicializando';
  private onFallbackActivated?: (reason: string) => void;

  async init(
    container: HTMLElement,
    initialTheme: CadTheme,
    onFallbackActivated?: (reason: string) => void
  ): Promise<void> {
    installGlobalErrorCapture();
    this.container = container;
    this.theme = initialTheme;
    this.onFallbackActivated = onFallbackActivated;

    ensureDwgConverterRegistered();

    if (!this.initialized) {
      let existing: AcApDocManager | undefined;
      try {
        existing = AcApDocManager.instance;
      } catch {
        existing = undefined;
      }
      if (existing) {
        this.manager = existing;
      } else {
        try {
          const created = AcApDocManager.createInstance({
            container,
            autoResize: true,
            simpleUi: false,
            // In 'optimized' (Android/Samsung) or 'compatibility', avoid spawning extra MTEXT worker
            useMainThreadDraw: this.activeProfile !== 'advanced',
            preloadDefaultFonts: false,
            webworkerFileUrls: {
              dwgParser: '/workers/libredwg-parser-worker.js',
              mtextRender: '/workers/mtext-renderer-worker.js',
            },
          });
          if (!created) {
            throw new Error('No se pudo crear el contexto WebGL.');
          }
          this.manager = created;
          this.attachWebGLContextLossMonitor(container);
        } catch (err) {
          recordCadDiagnosticError(formatCadError(err));
          this.activateCanvas2DFallback('Fallo al inicializar WebGL');
        }
      }
      this.initialized = true;
    } else if (this.manager && this.activeEngine === 'webgl') {
      // Re-attach canvas if React remounted the container
      const view = this.manager.curView as AcTrView2d | undefined;
      const viewContainer = (view as unknown as { container?: HTMLElement })?.container;
      if (viewContainer && viewContainer !== container) {
        while (viewContainer.firstChild) {
          container.appendChild(viewContainer.firstChild);
        }
      }
      this.resize();
    }
  }

  private attachWebGLContextLossMonitor(container: HTMLElement): void {
    const attach = () => {
      const canvas = container.querySelector('canvas');
      if (!canvas) return;
      canvas.addEventListener(
        'webglcontextlost',
        (ev) => {
          ev.preventDefault();
          this.contextLossCount += 1;
          recordCadDiagnosticError('webglcontextlost detectado en GPU móvil');
          this.activateCanvas2DFallback(
            'Se perdió el contexto WebGL; activando motor compatible Canvas 2D'
          );
        },
        false
      );
    };
    window.setTimeout(attach, 300);
  }

  private activateCanvas2DFallback(reason: string): void {
    if (!this.container) return;
    this.activeEngine = 'canvas2d';
    this.activeProfile = 'compatibility';
    if (!this.fallbackViewer) {
      this.fallbackViewer = new Canvas2DFallbackViewer(this.container, this.theme);
    }
    if (this.cachedC2DEntities.length > 0 && this.initialModelBox) {
      this.fallbackViewer.setScene(
        this.cachedC2DEntities,
        this.initialModelBox,
        this.getLayers()
      );
    }
    this.onFallbackActivated?.(reason);
  }

  setRenderProfile(profile: RenderProfileId): void {
    this.preferredProfile = profile;
    saveRenderProfile(profile);
    const resolved = resolveEffectiveProfile(profile, this.graphicsReport);
    this.activeProfile = resolved;
    if (resolved === 'compatibility') {
      this.activateCanvas2DFallback('Perfil Compatibilidad (Canvas 2D) seleccionado');
    } else if (this.activeEngine === 'canvas2d' && this.manager && this.container) {
      // Restore WebGL canvas if switching back from compatibility
      this.fallbackViewer?.dispose();
      this.fallbackViewer = null;
      this.activeEngine = 'webgl';
      const view = this.manager.curView as AcTrView2d | undefined;
      if (view?.canvas) {
        this.container.innerHTML = '';
        this.container.appendChild(view.canvas);
        this.resize();
      }
    }
  }

  getDiagnostics(): {
    device: DeviceGraphicsReport;
    runtime: RuntimeDiagnosticsLog;
    preferredProfile: RenderProfileId;
  } {
    const canvas = this.container?.querySelector('canvas');
    const c2dSize = this.fallbackViewer?.getCanvasSize();
    return {
      device: this.graphicsReport,
      preferredProfile: this.preferredProfile,
      runtime: {
        jsErrors: getRecordedErrors(),
        contextLossCount: this.contextLossCount,
        resourceStatus: this.resourceStatus,
        canvasWidth: c2dSize?.width ?? canvas?.width ?? 0,
        canvasHeight: c2dSize?.height ?? canvas?.height ?? 0,
        activeProfile: this.activeProfile,
        activeEngine: this.activeEngine,
        entitiesProcessed: this.lastEntityCount,
        entitiesRenderedLastFrame:
          this.activeEngine === 'canvas2d'
            ? (this.fallbackViewer?.getLastRenderedCount() ?? 0)
            : this.lastEntityCount,
        loadTimeMs: this.lastLoadTimeMs,
        fromCache: this.lastFromCache,
      },
    };
  }

  getDocManager(): AcApDocManager {
    if (!this.manager) {
      throw new Error('Motor CAD no inicializado');
    }
    return this.manager;
  }

  getView(): AcTrView2d {
    return this.getDocManager().curView as AcTrView2d;
  }

  getDatabase(): AcDbDatabase | null {
    try {
      return this.getDocManager().curDocument?.database ?? null;
    } catch {
      return null;
    }
  }

  resize(): void {
    if (this.activeEngine === 'canvas2d' && this.fallbackViewer) {
      this.fallbackViewer.resize();
      return;
    }
    try {
      const view = this.getView() as unknown as {
        onWindowResize?: () => void;
        renderer?: { setSize?: (w: number, h: number) => void };
      };
      if (this.container && view?.renderer?.setSize) {
        const rect = this.container.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          view.renderer.setSize(rect.width, rect.height);
        }
      }
    } catch {
      // Ignore resize before document open
    }
  }

  async openDefaultProject(
    onProgress?: (pct: number, stage: string) => void
  ): Promise<{
    stats: CadEngineStats;
    layouts: CadLayoutInfo[];
    exercises: ExerciseSheet[];
  }> {
    const start = performance.now();
    const cacheKey = `default:${DEFAULT_DWG_FILENAME}`;
    onProgress?.(8, 'Verificando caché local…');

    let buffer: ArrayBuffer | null = null;
    let fromCache = false;

    const cached = await getCachedDwgFile(cacheKey);
    if (cached && cached.buffer.byteLength > 0) {
      buffer = cached.buffer;
      fromCache = true;
      onProgress?.(32, 'Cargando plano desde caché persistente…');
    } else {
      onProgress?.(14, 'Descargando plano DWG…');
      const res = await fetch(DEFAULT_DWG_URL);
      if (!res.ok) {
        throw new Error(`No se pudo cargar ${DEFAULT_DWG_FILENAME} (HTTP ${res.status})`);
      }
      buffer = await res.arrayBuffer();
      await setCachedDwgFile(cacheKey, DEFAULT_DWG_FILENAME, buffer.slice(0));
      onProgress?.(38, 'Archivo DWG descargado…');
    }

    return this.openBuffer(DEFAULT_DWG_FILENAME, buffer, {
      fromCache,
      startTime: start,
      cacheKey,
      onProgress,
    });
  }

  async openLocalFile(
    file: File,
    onProgress?: (pct: number, stage: string) => void
  ): Promise<{
    stats: CadEngineStats;
    layouts: CadLayoutInfo[];
    exercises: ExerciseSheet[];
  }> {
    const start = performance.now();
    onProgress?.(10, `Leyendo ${file.name}…`);
    const buffer = await file.arrayBuffer();
    return this.openBuffer(file.name, buffer, {
      fromCache: false,
      startTime: start,
      onProgress,
    });
  }

  private async openBuffer(
    fileName: string,
    buffer: ArrayBuffer,
    opts: {
      fromCache: boolean;
      startTime: number;
      cacheKey?: string;
      onProgress?: (pct: number, stage: string) => void;
    }
  ): Promise<{
    stats: CadEngineStats;
    layouts: CadLayoutInfo[];
    exercises: ExerciseSheet[];
  }> {
    const manager = this.getDocManager();
    this.currentFileName = fileName;
    this.currentFileSize = buffer.byteLength;

    opts.onProgress?.(52, 'Procesando geometría DWG en WebAssembly…');

    const bgHex = this.theme === 'light' ? LIGHT_BG_HEX : DARK_BG_HEX;
    const bgColor = layoutBackgroundColorFromRgb(bgHex);
    const dbSysVar = AcDbSysVarManager.instance();

    const success = await manager.openDocument(fileName, buffer, {
      mode: AcEdOpenMode.Write,
      openViewMode: AcApOpenViewMode.Extents,
      progressiveRendering: false,
      drawNoPlotLayers: false,
      sysVars: {
        modelbkcolor: bgColor,
        paperbkcolor: bgColor,
      },
    });
    void dbSysVar;

    if (!success) {
      throw new Error(`El motor CAD no pudo abrir "${fileName}". Verifica que sea un DWG o DXF válido.`);
    }

    opts.onProgress?.(82, 'Indexando presentaciones y láminas…');

    const db = this.getDatabase();
    if (!db) {
      throw new Error('Base de datos CAD vacía tras abrir el documento.');
    }

    // Apply theme cleanly
    this.applyTheme(this.theme);

    const layouts = this.getLayouts();

    let exercises: ExerciseSheet[] | null = null;
    if (opts.cacheKey) {
      exercises = await getCachedExercises(opts.cacheKey);
    }
    if (!exercises || exercises.length === 0) {
      exercises = detectExerciseSheets(db);
      if (opts.cacheKey && exercises.length > 0) {
        await setCachedExercises(opts.cacheKey, exercises);
      }
    }

    // Index Model Space geometry for O(1) OSnap & entity inspection
    this.spatialIndex.buildFromDatabase(db);
    this.viewHistory = [];

    // Pre-extract lightweight Canvas 2D entities (used both for Compatibility profile & WebGL loss recovery)
    const layerColorMap = new Map<string, string>();
    const initialLayers = this.getLayers();
    for (const l of initialLayers) {
      layerColorMap.set(l.name, l.colorCss);
    }
    const extracted2d = extractCanvas2DEntities(db, layerColorMap);
    this.cachedC2DEntities = extracted2d.entities;

    // Compute initial safe extents with generous margin so floating bars never clip sheets
    const extMin = db.extmin;
    const extMax = db.extmax;
    if (
      extMin &&
      extMax &&
      Number.isFinite(extMin.x) &&
      Number.isFinite(extMax.x) &&
      extMax.x > extMin.x &&
      extMax.y > extMin.y
    ) {
      this.initialModelBox = {
        minX: extMin.x,
        minY: extMin.y,
        maxX: extMax.x,
        maxY: extMax.y,
      };
    } else {
      this.initialModelBox = extracted2d.bounds;
    }

    if (this.activeEngine === 'canvas2d' && this.container) {
      if (!this.fallbackViewer) {
        this.fallbackViewer = new Canvas2DFallbackViewer(this.container, this.theme);
      }
      this.fallbackViewer.setScene(
        this.cachedC2DEntities,
        this.initialModelBox,
        initialLayers
      );
    } else {
      // Ensure initial fit with breathing room & activate Pan (drag) mode by default
      try {
        const view = this.getView();
        await view.waitUntilIdle?.();
        this.setNavigationMode('pan');
        if (this.initialModelBox) {
          this.zoomToBox(this.initialModelBox, 0.24, false);
        } else {
          view.zoomToFitDrawing(800);
        }
      } catch {
        // Fallback
      }
    }

    const layers = initialLayers;
    let modelEntityCount = 0;
    try {
      const ms = db.tables.blockTable.modelSpace;
      if (ms) {
        const it = ms.newIterator();
        for (const _ of it as Iterable<unknown>) {
          modelEntityCount++;
        }
      }
    } catch {
      // Ignore count error
    }

    this.lastEntityCount = modelEntityCount;
    this.lastFromCache = opts.fromCache;
    this.lastLoadTimeMs = Math.round(performance.now() - opts.startTime);
    this.resourceStatus = `OK (${this.activeEngine.toUpperCase()} · ${this.activeProfile})`;

    opts.onProgress?.(100, 'Plano listo');

    return {
      stats: {
        fileName,
        fileSizeBytes: buffer.byteLength,
        modelEntityCount,
        layerCount: layers.length,
        layoutCount: layouts.length,
        exerciseCount: exercises.length,
        fromCache: opts.fromCache,
        loadTimeMs: this.lastLoadTimeMs,
      },
      layouts,
      exercises,
    };
  }

  applyTheme(theme: CadTheme): void {
    this.theme = theme;
    if (this.fallbackViewer) {
      this.fallbackViewer.setTheme(theme);
    }
    const db = this.getDatabase();
    if (!db) return;

    const hex = theme === 'light' ? LIGHT_BG_HEX : DARK_BG_HEX;
    const cmColor = layoutBackgroundColorFromRgb(hex);
    const sysVar = AcDbSysVarManager.instance();
    try {
      sysVar.setVar('MODELBKCOLOR', cmColor, db);
      sysVar.setVar('PAPERBKCOLOR', cmColor, db);
    } catch {
      try {
        this.getView().backgroundColor = hex;
      } catch {
        // Ignore
      }
    }
  }

  getLayouts(): CadLayoutInfo[] {
    const db = this.getDatabase();
    if (!db) return [];

    const layoutTable = db.objects?.layout;
    if (!layoutTable) return [];

    const result: CadLayoutInfo[] = [];
    const modelBtrId = db.tables.blockTable.modelSpace.objectId;

    const iter = layoutTable.newIterator();
    for (const layout of iter as Iterable<AcDbLayout>) {
      const btrId = layout.blockTableRecordId;
      if (!btrId) continue;

      let entityCount = 0;
      try {
        const btr = db.tables.blockTable.getAt(layout.layoutName === 'Model' ? '*Model_Space' : '');
        void btr;
      } catch {
        // Ignore
      }

      const btrById = db.tables.blockTable.getIdAt?.(btrId) as
        | { newIterator?: () => Iterable<unknown> }
        | undefined;
      if (btrById?.newIterator) {
        for (const _ of btrById.newIterator()) {
          entityCount++;
        }
      }

      result.push({
        id: layout.objectId || btrId,
        name: layout.layoutName || (btrId === modelBtrId ? 'Model' : 'Presentación'),
        blockTableRecordId: btrId,
        tabOrder: layout.tabOrder ?? 0,
        isModel: btrId === modelBtrId || layout.layoutName === 'Model',
        entityCount,
      });
    }

    result.sort((a, b) => a.tabOrder - b.tabOrder);
    return result;
  }

  getActiveLayoutBtrId(): string {
    try {
      return this.getView().activeLayoutBtrId;
    } catch {
      return '';
    }
  }

  async switchLayout(blockTableRecordId: string): Promise<void> {
    const view = this.getView();
    const db = this.getDatabase();
    if (!view || !db) return;

    this.pushCurrentViewToHistory();
    view.activeLayoutBtrId = blockTableRecordId;
    await view.waitUntilIdle?.();

    const isModel = blockTableRecordId === db.tables.blockTable.modelSpace.objectId;
    if (isModel && this.initialModelBox) {
      this.zoomToBox(this.initialModelBox, 0.24, false);
    } else {
      view.zoomToFitDrawing(1200, blockTableRecordId);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await view.waitUntilIdle?.();
      view.zoomToFitDrawing(1200, blockTableRecordId);
    }
    this.applyTheme(this.theme);
  }

  setNavigationMode(mode: 'pan' | 'select'): void {
    try {
      const view = this.getView();
      view.mode = mode === 'pan' ? AcEdViewMode.PAN : AcEdViewMode.SELECTION;
    } catch {
      // Ignore
    }
  }

  getCurrentViewBox(): WorldBox2D | null {
    try {
      const view = this.getView();
      const canvas = view.canvas;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const p1 = this.screenToWorld(rect.left, rect.top);
      const p2 = this.screenToWorld(rect.right, rect.bottom);
      if (!p1 || !p2) return null;
      return {
        minX: Math.min(p1.x, p2.x),
        minY: Math.min(p1.y, p2.y),
        maxX: Math.max(p1.x, p2.x),
        maxY: Math.max(p1.y, p2.y),
      };
    } catch {
      return null;
    }
  }

  private pushCurrentViewToHistory(): void {
    const current = this.getCurrentViewBox();
    if (!current) return;
    this.viewHistory.push(current);
    if (this.viewHistory.length > 24) {
      this.viewHistory.shift();
    }
  }

  canGoBackView(): boolean {
    return this.viewHistory.length > 0;
  }

  goBackView(): boolean {
    const prev = this.viewHistory.pop();
    if (!prev) return false;
    this.zoomToBox(prev, 0, false);
    return true;
  }

  zoomToFit(): void {
    this.pushCurrentViewToHistory();
    if (this.activeEngine === 'canvas2d' && this.fallbackViewer) {
      this.fallbackViewer.zoomToFit();
      return;
    }
    const view = this.getView();
    const db = this.getDatabase();
    const isModel = db && view.activeLayoutBtrId === db.tables.blockTable.modelSpace.objectId;
    if (isModel && this.initialModelBox) {
      this.zoomToBox(this.initialModelBox, 0.24, false);
      return;
    }
    view.zoomToFitDrawing(800, view.activeLayoutBtrId);
  }

  resetView(): void {
    this.zoomToFit();
  }

  zoomToBox(box: WorldBox2D, marginRatio = 0.14, recordHistory = true): void {
    if (recordHistory) {
      this.pushCurrentViewToHistory();
    }
    if (this.activeEngine === 'canvas2d' && this.fallbackViewer) {
      this.fallbackViewer.zoomToBox(box, marginRatio);
      return;
    }
    const view = this.getView();
    const db = this.getDatabase();
    if (db) {
      const modelId = db.tables.blockTable.modelSpace.objectId;
      if (view.activeLayoutBtrId !== modelId) {
        view.activeLayoutBtrId = modelId;
      }
    }
    const geBox = new AcGeBox2d(
      { x: box.minX, y: box.minY },
      { x: box.maxX, y: box.maxY }
    );
    view.zoomTo(geBox, 1 + marginRatio);
  }

  getLayers(): CadLayerSnapshot[] {
    const doc = this.getDocManager().curDocument;
    if (!doc) return [];

    const db = doc.database;
    const currentLayer = db.clayer || '0';
    const layerInfos = doc.layerStore.getLayers();

    return layerInfos.map((info) => {
      const record = db.tables.layerTable.getAt(info.name);
      const isFrozen = record ? !!record.isFrozen : false;
      const colorCss = info.color || (this.theme === 'light' ? '#1e293b' : '#f8fafc');
      return {
        name: info.name,
        isOn: info.isOn,
        isFrozen,
        isLocked: info.isLocked,
        colorCss,
        isCurrent: info.name === currentLayer,
      };
    });
  }

  toggleLayerVisibility(layerName: string, isOn: boolean): void {
    const doc = this.getDocManager().curDocument;
    if (!doc) return;
    doc.layerStore.setLayerOn(layerName, isOn);
    this.fallbackViewer?.syncLayers(this.getLayers());
  }

  toggleLayerLock(layerName: string, isLocked: boolean): void {
    const doc = this.getDocManager().curDocument;
    if (!doc) return;
    doc.layerStore.setLayerLocked(layerName, isLocked);
  }

  setAllLayersOn(): void {
    const doc = this.getDocManager().curDocument;
    if (!doc) return;
    doc.layerStore.setAllLayersOn();
    this.fallbackViewer?.syncLayers(this.getLayers());
  }

  runCommand(cmd: string): void {
    const manager = this.getDocManager();
    manager.sendStringToExecute(cmd);
  }

  cancelActiveCommand(): void {
    try {
      const manager = this.getDocManager();
      manager.sendStringToExecute('\x1b');
    } catch {
      // Ignore
    }
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } | null {
    if (this.activeEngine === 'canvas2d' && this.fallbackViewer) {
      return this.fallbackViewer.screenToWorld(clientX, clientY);
    }
    try {
      const view = this.getView();
      const canvas = view.canvas;
      const rect = canvas.getBoundingClientRect();
      const pt = view.screenToWorld({
        x: clientX - rect.left,
        y: clientY - rect.top,
      });
      return { x: pt.x, y: pt.y };
    } catch {
      return null;
    }
  }

  worldToScreen(worldX: number, worldY: number): { x: number; y: number } | null {
    if (this.activeEngine === 'canvas2d' && this.fallbackViewer) {
      return this.fallbackViewer.worldToScreen(worldX, worldY);
    }
    try {
      const view = this.getView();
      const canvas = view.canvas;
      const rect = canvas.getBoundingClientRect();
      const pt = view.worldToScreen({ x: worldX, y: worldY });
      return {
        x: pt.x + rect.left,
        y: pt.y + rect.top,
      };
    } catch {
      return null;
    }
  }

  getWorldToleranceForPixels(px = 16): number {
    const p1 = this.screenToWorld(100, 100);
    const p2 = this.screenToWorld(100 + px, 100);
    if (!p1 || !p2) return 10;
    return Math.max(0.5, Math.hypot(p2.x - p1.x, p2.y - p1.y));
  }

  findNearestSnap(worldX: number, worldY: number, toleranceWorld: number): SnapPoint | null {
    return this.spatialIndex.findNearestSnap(worldX, worldY, toleranceWorld);
  }

  findNearestCircleOrArc(
    worldX: number,
    worldY: number,
    toleranceWorld: number
  ): IndexedCircle | null {
    return this.spatialIndex.findNearestCircleOrArc(worldX, worldY, toleranceWorld);
  }

  findNearestEntity(
    worldX: number,
    worldY: number,
    toleranceWorld: number
  ): InspectedEntityInfo | null {
    return this.spatialIndex.findNearestEntity(worldX, worldY, toleranceWorld);
  }

  getInsunits(): number {
    try {
      const db = this.getDatabase();
      return (db as unknown as { insunits?: number })?.insunits ?? 4;
    } catch {
      return 4;
    }
  }

  subscribeCommandEvents(
    onPrompt: (prompt: ActiveCommandPrompt | null) => void
  ): () => void {
    const view = this.getView() as unknown as {
      events?: {
        commandWillStart?: { addEventListener: (fn: (arg: { commandName?: string }) => void) => void; removeEventListener: (fn: (arg: { commandName?: string }) => void) => void };
        commandEnded?: { addEventListener: (fn: () => void) => void; removeEventListener: (fn: () => void) => void };
        commandCancelled?: { addEventListener: (fn: () => void) => void; removeEventListener: (fn: () => void) => void };
      };
    };
    if (!view?.events) return () => {};

    const onStart = ({ commandName }: { commandName?: string }) => {
      onPrompt({
        commandName: commandName || 'COMANDO',
        message: 'Especifica punto en el plano o presiona Esc para cancelar',
      });
    };
    const onEnd = () => onPrompt(null);

    view.events.commandWillStart?.addEventListener(onStart);
    view.events.commandEnded?.addEventListener(onEnd);
    view.events.commandCancelled?.addEventListener(onEnd);

    return () => {
      view.events?.commandWillStart?.removeEventListener(onStart);
      view.events?.commandEnded?.removeEventListener(onEnd);
      view.events?.commandCancelled?.removeEventListener(onEnd);
    };
  }

  getFileName(): string {
    return this.currentFileName;
  }

  getFileSize(): number {
    return this.currentFileSize;
  }
}

export const lessCadEngine = new LessCadEngine();
