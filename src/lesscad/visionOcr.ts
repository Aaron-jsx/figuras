import type { Worker } from 'tesseract.js';

let ocrWorker: Worker | null = null;
let ocrInitPromise: Promise<Worker> | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (ocrWorker) return ocrWorker;
  if (ocrInitPromise) return ocrInitPromise;

  ocrInitPromise = (async () => {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('spa', 1, {
      logger: () => {},
    });
    ocrWorker = worker;
    return worker;
  })();

  return ocrInitPromise;
}

export async function terminateOcrWorker(): Promise<void> {
  try {
    if (ocrWorker) {
      await ocrWorker.terminate();
    }
  } catch {
    // Ignore
  } finally {
    ocrWorker = null;
    ocrInitPromise = null;
  }
}

export interface OcrScanResult {
  rawText: string;
  tokens: string[];
  laminaNumber: string | null;
}

export async function recognizeSheetText(
  canvas: HTMLCanvasElement
): Promise<OcrScanResult> {
  const worker = await getOcrWorker();
  const { data } = await worker.recognize(canvas);
  const rawText = (data.text || '').replace(/\s+/g, ' ').trim();
  const norm = rawText
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const laminaMatch = norm.match(/LAMINA\s*(\d+[A-Z-]*)/);
  const tokens = Array.from(
    new Set(norm.split(/[^A-Z0-9]+/).filter((t) => t.length >= 2))
  );

  return {
    rawText,
    tokens,
    laminaNumber: laminaMatch ? laminaMatch[1] : null,
  };
}
