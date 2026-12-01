import { performCsgBoolean, type CsgOperation } from './csg';
import type { CadTriangleMeshData, Vec3Obj } from './types';

export interface CsgWorkerRequest {
  requestId: number;
  meshA: CadTriangleMeshData;
  transformA: { position: Vec3Obj; rotation: Vec3Obj; scale: Vec3Obj };
  meshB: CadTriangleMeshData;
  transformB: { position: Vec3Obj; rotation: Vec3Obj; scale: Vec3Obj };
  op: CsgOperation;
}

export interface CsgWorkerResponse {
  requestId: number;
  mesh?: CadTriangleMeshData;
  error?: string;
}

// Worker runtime handler (executes only inside Web Worker global scope)
if (
  typeof self !== 'undefined' &&
  typeof window === 'undefined' &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function'
) {
  self.onmessage = (event: MessageEvent<CsgWorkerRequest>) => {
    const { requestId, meshA, transformA, meshB, transformB, op } = event.data;
    try {
      const result = performCsgBoolean(meshA, transformA, meshB, transformB, op);
      const response: CsgWorkerResponse = { requestId, mesh: result };
      self.postMessage(response);
    } catch (err) {
      const response: CsgWorkerResponse = {
        requestId,
        error: err instanceof Error ? err.message : 'Error en booleana CSG 3D',
      };
      self.postMessage(response);
    }
  };
}

let workerInstance: Worker | null = null;
let seq = 1;

/**
 * Executes heavy 3D BSP CSG boolean operations off the main thread in a Web Worker
 * when supported, with automatic synchronous fallback.
 */
export function runCsgBooleanAsync(
  meshA: CadTriangleMeshData,
  transformA: { position: Vec3Obj; rotation: Vec3Obj; scale: Vec3Obj },
  meshB: CadTriangleMeshData,
  transformB: { position: Vec3Obj; rotation: Vec3Obj; scale: Vec3Obj },
  op: CsgOperation,
): Promise<CadTriangleMeshData> {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return Promise.resolve(
      performCsgBoolean(meshA, transformA, meshB, transformB, op),
    );
  }

  return new Promise((resolve, reject) => {
    try {
      if (!workerInstance) {
        workerInstance = new Worker(new URL('./cadWorker.ts', import.meta.url), {
          type: 'module',
        });
      }
      const requestId = seq++;
      const timeout = window.setTimeout(() => {
        // Fallback synchronously if worker stalls
        try {
          resolve(performCsgBoolean(meshA, transformA, meshB, transformB, op));
        } catch (err) {
          reject(err);
        }
      }, 8000);

      const onMsg = (ev: MessageEvent<CsgWorkerResponse>) => {
        if (ev.data.requestId !== requestId) return;
        window.clearTimeout(timeout);
        workerInstance?.removeEventListener('message', onMsg);
        if (ev.data.error) reject(new Error(ev.data.error));
        else if (ev.data.mesh) resolve(ev.data.mesh);
        else reject(new Error('Respuesta CSG vacía'));
      };

      workerInstance.addEventListener('message', onMsg);
      const payload: CsgWorkerRequest = {
        requestId,
        meshA,
        transformA,
        meshB,
        transformB,
        op,
      };
      workerInstance.postMessage(payload);
    } catch {
      resolve(performCsgBoolean(meshA, transformA, meshB, transformB, op));
    }
  });
}
