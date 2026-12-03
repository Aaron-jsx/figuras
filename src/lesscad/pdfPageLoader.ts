import * as pdfjsLib from 'pdfjs-dist';

let workerConfigured = false;

function ensurePdfWorker(): void {
  if (workerConfigured || typeof window === 'undefined') return;
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
    workerConfigured = true;
  } catch {
    // Fallback if worker URL fails in non-standard environment
  }
}

export interface RenderedPdfPage {
  dataUrl: string;
  width: number;
  height: number;
  numPages: number;
  pageNumber: number;
  embeddedTokens: string[];
}

export async function loadPdfDocumentFromFile(
  file: File
): Promise<pdfjsLib.PDFDocumentProxy> {
  ensurePdfWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjsLib.getDocument({ data });
  return task.promise;
}

export async function loadPdfDocumentFromUrl(
  url: string
): Promise<pdfjsLib.PDFDocumentProxy> {
  ensurePdfWorker();
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`No se pudo cargar el PDF (${res.status}).`);
  }
  const data = new Uint8Array(await res.arrayBuffer());
  const task = pdfjsLib.getDocument({ data });
  return task.promise;
}

export async function renderPdfPageToImage(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  targetWidth = 1280
): Promise<RenderedPdfPage> {
  const safePage = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
  const page = await pdfDoc.getPage(safePage);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.max(1, Math.min(3, targetWidth / Math.max(1, baseViewport.width)));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo crear el contexto 2D para renderizar el PDF.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  // Extract embedded vector text if available (works for CAD-exported PDFs; empty for scanned PDFs)
  const embeddedTokens: string[] = [];
  try {
    const textContent = await page.getTextContent();
    const rawText = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ');
    const cleaned = rawText
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    for (const tk of cleaned) {
      if (!embeddedTokens.includes(tk)) embeddedTokens.push(tk);
      if (embeddedTokens.length >= 40) break;
    }
  } catch {
    // Ignore text extraction failures; CV + Tesseract OCR still run on the rendered page
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
    numPages: pdfDoc.numPages,
    pageNumber: safePage,
    embeddedTokens,
  };
}
