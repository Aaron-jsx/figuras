import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import { convertDwgDatabaseToImportResult } from './formats/dwgFormat';
import { inspectDwgBinary } from './formats/meshFormats';
import type { CadImportResult } from './types';

export interface DwgImportProgress {
  percent: number;
  stage: string;
}

interface DwgWorkerRequest {
  requestId: number;
  bytes: ArrayBuffer;
  fileName: string;
}

type DwgWorkerMessage =
  | { requestId: number; kind: 'progress'; progress: DwgImportProgress }
  | { requestId: number; kind: 'result'; result: CadImportResult }
  | { requestId: number; kind: 'error'; error: string };

let libredwgPromise: ReturnType<typeof LibreDwg.create> | null = null;

async function getLibreDwgInstance(wasmBasePath: string) {
  if (!libredwgPromise) {
    libredwgPromise = LibreDwg.create(wasmBasePath);
  }
  return libredwgPromise;
}

export async function decodeDwgBufferDirect(
  bytes: ArrayBuffer,
  fileName: string,
  wasmBasePath = '/wasm',
  onProgress?: (p: DwgImportProgress) => void,
): Promise<CadImportResult> {
  onProgress?.({ percent: 18, stage: 'Cargando motor LibreDWG WASM…' });
  const dwg = await getLibreDwgInstance(wasmBasePath);

  onProgress?.({ percent: 48, stage: 'Decodificando binario DWG…' });
  const headerInfo = inspectDwgBinary(new Uint8Array(bytes), fileName);
  const dataPtr = dwg.dwg_read_data(bytes, Dwg_File_Type.DWG);
  if (!dataPtr) {
    return {
      ...headerInfo,
      warnings: [
        'LibreDWG no pudo abrir la estructura binaria de este DWG.',
        ...headerInfo.warnings,
      ],
    };
  }

  let versionStr = String(headerInfo.metadata.Firma ?? 'DWG');
  try {
    try {
      const detectedVer = dwg.dwg_get_version_type(dataPtr);
      if (detectedVer) versionStr = String(detectedVer);
    } catch {
      // keep header version
    }
    onProgress?.({ percent: 76, stage: 'Convirtiendo capas, bloques y entidades…' });
    const { database, stats } = dwg.convertEx(dataPtr);
    const result = convertDwgDatabaseToImportResult(database, fileName, {
      stats,
      version: versionStr,
    });
    if (result.entities2d.length === 0 && result.solids3d.length === 0) {
      onProgress?.({ percent: 100, stage: 'Cabecera DWG verificada' });
      return {
        ...headerInfo,
        metadata: {
          ...headerInfo.metadata,
          ...result.metadata,
        },
        warnings: [...result.warnings, ...headerInfo.warnings],
      };
    }
    onProgress?.({ percent: 100, stage: 'Importación DWG completada' });
    return {
      ...result,
      metadata: {
        ...headerInfo.metadata,
        ...result.metadata,
      },
    };
  } finally {
    try {
      dwg.dwg_free(dataPtr);
    } catch {
      // ignore cleanup error
    }
  }
}

// Worker runtime handler (executes inside dedicated Web Worker)
if (
  typeof self !== 'undefined' &&
  typeof window === 'undefined' &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function'
) {
  self.onmessage = async (event: MessageEvent<DwgWorkerRequest>) => {
    const { requestId, bytes, fileName } = event.data;
    try {
      const originWasm =
        typeof self.location?.origin === 'string' && self.location.origin !== 'null'
          ? `${self.location.origin}/wasm`
          : '/wasm';
      const result = await decodeDwgBufferDirect(
        bytes,
        fileName,
        originWasm,
        (progress) => {
          const msg: DwgWorkerMessage = { requestId, kind: 'progress', progress };
          self.postMessage(msg);
        },
      );
      const done: DwgWorkerMessage = { requestId, kind: 'result', result };
      self.postMessage(done);
    } catch (err) {
      const fail: DwgWorkerMessage = {
        requestId,
        kind: 'error',
        error: err instanceof Error ? err.message : 'Error decodificando archivo DWG',
      };
      self.postMessage(fail);
    }
  };
}

let dwgWorker: Worker | null = null;
let dwgSeq = 1;

/**
 * Parses a binary AutoCAD DWG file asynchronously in a Web Worker using GNU LibreDWG WASM,
 * with automatic fallback for headless/Node environments.
 */
export async function importDwgBytesAsync(
  bytes: Uint8Array,
  fileName: string,
  onProgress?: (p: DwgImportProgress) => void,
): Promise<CadImportResult> {
  const bufCopy = bytes.slice().buffer;

  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    const nodeWasm = './node_modules/@mlightcad/libredwg-web/wasm';
    return decodeDwgBufferDirect(bufCopy, fileName, nodeWasm, onProgress);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finishFallback = async () => {
      if (settled) return;
      settled = true;
      try {
        resolve(await decodeDwgBufferDirect(bytes.slice().buffer, fileName, '/wasm', onProgress));
      } catch (err) {
        const headerFallback = inspectDwgBinary(bytes, fileName);
        resolve({
          ...headerFallback,
          warnings: [
            err instanceof Error ? err.message : 'No se pudo decodificar el archivo DWG.',
            ...headerFallback.warnings,
          ],
        });
      }
    };

    try {
      if (!dwgWorker) {
        dwgWorker = new Worker(new URL('./dwgWorker.ts', import.meta.url), {
          type: 'module',
        });
      }
      const requestId = dwgSeq++;
      const timer = window.setTimeout(() => {
        void finishFallback();
      }, 25000);

      const onMessage = (ev: MessageEvent<DwgWorkerMessage>) => {
        if (ev.data.requestId !== requestId) return;
        if (ev.data.kind === 'progress') {
          onProgress?.(ev.data.progress);
          return;
        }
        window.clearTimeout(timer);
        dwgWorker?.removeEventListener('message', onMessage);
        if (settled) return;
        settled = true;
        if (ev.data.kind === 'result') {
          resolve(ev.data.result);
        } else {
          const headerFallback = inspectDwgBinary(bytes, fileName);
          resolve({
            ...headerFallback,
            warnings: [ev.data.error, ...headerFallback.warnings],
          });
        }
      };

      const onError = () => {
        window.clearTimeout(timer);
        dwgWorker?.removeEventListener('message', onMessage);
        dwgWorker?.removeEventListener('error', onError);
        dwgWorker = null;
        void finishFallback();
      };

      dwgWorker.addEventListener('message', onMessage);
      dwgWorker.addEventListener('error', onError, { once: true });
      onProgress?.({ percent: 8, stage: 'Iniciando Worker DWG…' });
      dwgWorker.postMessage(
        { requestId, bytes: bufCopy, fileName } satisfies DwgWorkerRequest,
        [bufCopy],
      );
    } catch {
      void finishFallback();
    }
  });
}
