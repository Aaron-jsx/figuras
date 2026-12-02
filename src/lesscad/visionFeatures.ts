export const VISION_RECT_W = 192;
export const VISION_RECT_H = 136;
export const EDGE_GRID_COLS = 8;
export const EDGE_GRID_ROWS = 6;
export const EDGE_ANGLE_BINS = 8;
export const DENSITY_COLS = 12;
export const DENSITY_ROWS = 8;

export interface Point2D {
  x: number;
  y: number;
}

export interface VisionDescriptor {
  edgeGrid: Float32Array; // 384 dims
  densityGrid: Float32Array; // 96 dims
  sharpness: number;
}

export interface DetectedLineSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  orientation: 'horizontal' | 'vertical' | 'diagonal';
}

export interface DetectedTextRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VisionOverlayTelemetry {
  quad: [Point2D, Point2D, Point2D, Point2D] | null;
  quadConfidence: number;
  keypoints: Point2D[];
  lines: DetectedLineSegment[];
  intersections: Point2D[];
  textRegions: DetectedTextRegion[];
  figureBox: { minX: number; minY: number; maxX: number; maxY: number } | null;
  sharpness: number;
  isBlurry: boolean;
  isLowLight: boolean;
}

/**
 * Computes 3x3 homography mapping dst (0..dw, 0..dh) -> src quad (tl, tr, br, bl)
 * using Direct Linear Transform (8x8 Gaussian elimination).
 */
export function solveHomography(
  dst: [Point2D, Point2D, Point2D, Point2D],
  src: [Point2D, Point2D, Point2D, Point2D]
): Float64Array | null {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const x = dst[i].x;
    const y = dst[i].y;
    const u = src[i].x;
    const v = src[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(A[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) return null;
    if (pivotRow !== col) {
      [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }
    const diag = A[col][col];
    for (let j = col; j < n; j++) A[col][j] /= diag;
    b[col] /= diag;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j < n; j++) A[r][j] -= factor * A[col][j];
      b[r] -= factor * b[col];
    }
  }

  return new Float64Array([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1]);
}

export function applyHomography(H: Float64Array, x: number, y: number): Point2D {
  const w = H[6] * x + H[7] * y + H[8];
  const invW = Math.abs(w) > 1e-9 ? 1 / w : 1;
  return {
    x: (H[0] * x + H[1] * y + H[2]) * invW,
    y: (H[3] * x + H[4] * y + H[5]) * invW,
  };
}

/**
 * Inverse-warps a grayscale buffer using homography H (dst -> src) into a canonical rectified sheet.
 */
export function warpGrayscaleRectified(
  srcGray: Uint8Array,
  srcW: number,
  srcH: number,
  quad: [Point2D, Point2D, Point2D, Point2D],
  dstW = VISION_RECT_W,
  dstH = VISION_RECT_H
): Uint8Array {
  const dst = new Uint8Array(dstW * dstH);
  const H = solveHomography(
    [
      { x: 0, y: 0 },
      { x: dstW - 1, y: 0 },
      { x: dstW - 1, y: dstH - 1 },
      { x: 0, y: dstH - 1 },
    ],
    quad
  );

  if (!H) {
    // Fallback nearest-center crop
    for (let y = 0; y < dstH; y++) {
      const sy = Math.min(srcH - 1, Math.floor((y / dstH) * srcH));
      for (let x = 0; x < dstW; x++) {
        const sx = Math.min(srcW - 1, Math.floor((x / dstW) * srcW));
        dst[y * dstW + x] = srcGray[sy * srcW + sx];
      }
    }
    return dst;
  }

  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const w = H[6] * x + H[7] * y + H[8];
      const sx = (H[0] * x + H[1] * y + H[2]) / w;
      const sy = (H[3] * x + H[4] * y + H[5]) / w;
      const x0 = sx | 0;
      const y0 = sy | 0;
      if (x0 < 0 || y0 < 0 || x0 >= srcW - 1 || y0 >= srcH - 1) {
        dst[y * dstW + x] = 255;
        continue;
      }
      const fx = sx - x0;
      const fy = sy - y0;
      const idx = y0 * srcW + x0;
      const v00 = srcGray[idx];
      const v10 = srcGray[idx + 1];
      const v01 = srcGray[idx + srcW];
      const v11 = srcGray[idx + srcW + 1];
      dst[y * dstW + x] = Math.round(
        v00 * (1 - fx) * (1 - fy) +
          v10 * fx * (1 - fy) +
          v01 * (1 - fx) * fy +
          v11 * fx * fy
      );
    }
  }
  return dst;
}

/**
 * Extracts real document quad (bright paper region) + real gradient corner keypoints
 * from a downsampled grayscale camera frame.
 */
export function analyzeCameraFrame(
  gray: Uint8Array,
  w: number,
  h: number
): VisionOverlayTelemetry {
  let sumLuma = 0;
  for (let i = 0; i < gray.length; i += 4) sumLuma += gray[i];
  const meanLuma = sumLuma / (gray.length / 4);
  const isLowLight = meanLuma < 52;

  // Threshold for bright paper sheet relative to frame brightness
  const paperThresh = Math.max(70, Math.min(200, meanLuma * 0.92 + 12));

  // Find bounding extremes of the largest bright paper region using 4-corner projections
  // (x+y min = TL, x-y max = TR, x+y max = BR, x-y min = BL)
  let minSum = Infinity,
    maxSum = -Infinity,
    minDiff = Infinity,
    maxDiff = -Infinity;
  let tl: Point2D = { x: w * 0.08, y: h * 0.1 };
  let tr: Point2D = { x: w * 0.92, y: h * 0.1 };
  let br: Point2D = { x: w * 0.92, y: h * 0.9 };
  let bl: Point2D = { x: w * 0.08, y: h * 0.9 };
  let paperPixels = 0;

  const marginX = Math.floor(w * 0.03);
  const marginY = Math.floor(h * 0.03);

  for (let y = marginY; y < h - marginY; y += 2) {
    const rowOffset = y * w;
    for (let x = marginX; x < w - marginX; x += 2) {
      if (gray[rowOffset + x] >= paperThresh) {
        // Require 3x3 local support to ignore specular noise dots
        if (
          gray[rowOffset + x - 2] >= paperThresh &&
          gray[rowOffset + x + 2] >= paperThresh
        ) {
          paperPixels++;
          const s = x + y;
          const d = x - y;
          if (s < minSum) {
            minSum = s;
            tl = { x, y };
          }
          if (s > maxSum) {
            maxSum = s;
            br = { x, y };
          }
          if (d > maxDiff) {
            maxDiff = d;
            tr = { x, y };
          }
          if (d < minDiff) {
            minDiff = d;
            bl = { x, y };
          }
        }
      }
    }
  }

  const totalSampled = ((w - marginX * 2) * (h - marginY * 2)) / 4;
  const paperRatio = paperPixels / Math.max(1, totalSampled);
  const quadW = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const quadH = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const quadValid =
    paperRatio > 0.14 &&
    quadW > w * 0.25 &&
    quadH > h * 0.2;

  const quad: [Point2D, Point2D, Point2D, Point2D] | null = quadValid
    ? [
        { x: tl.x / w, y: tl.y / h },
        { x: tr.x / w, y: tr.y / h },
        { x: br.x / w, y: br.y / h },
        { x: bl.x / w, y: bl.y / h },
      ]
    : null;

  // Real gradient corner / intersection keypoints + Laplacian sharpness
  const candidates: Array<{ x: number; y: number; score: number }> = [];
  let lapSum = 0;
  let lapCount = 0;

  for (let y = 4; y < h - 4; y += 3) {
    const ro = y * w;
    for (let x = 4; x < w - 4; x += 3) {
      const c = gray[ro + x];
      const lap = Math.abs(
        4 * c - gray[ro + x - 1] - gray[ro + x + 1] - gray[ro - w + x] - gray[ro + w + x]
      );
      lapSum += lap;
      lapCount++;

      // Simple real cornerness: strong horizontal AND vertical gradient
      const gx = Math.abs(gray[ro + x + 2] - gray[ro + x - 2]);
      const gy = Math.abs(gray[ro + 2 * w + x] - gray[ro - 2 * w + x]);
      const cornerScore = Math.min(gx, gy);
      if (cornerScore > 26) {
        candidates.push({ x: x / w, y: y / h, score: cornerScore });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const keypoints: Point2D[] = [];
  for (const c of candidates) {
    if (keypoints.length >= 36) break;
    // Non-maximum suppression spacing
    const tooClose = keypoints.some(
      (k) => Math.hypot(k.x - c.x, k.y - c.y) < 0.045
    );
    if (!tooClose) keypoints.push({ x: c.x, y: c.y });
  }

  const sharpness = Math.round((lapSum / Math.max(1, lapCount)) * 10) / 10;

  // Real Line Segment Detection (horizontal, vertical & 45-deg diagonal runs)
  const lines: DetectedLineSegment[] = [];
  const edgeRowThresh = 26;

  // Horizontal runs
  for (let y = 6; y < h - 6; y += 3) {
    const ro = y * w;
    let runStart = -1;
    for (let x = 6; x < w - 6; x++) {
      const gy = Math.abs(gray[ro + w + x] - gray[ro - w + x]);
      if (gy > edgeRowThresh) {
        if (runStart < 0) runStart = x;
      } else {
        if (runStart >= 0 && x - runStart >= 16) {
          lines.push({
            x1: runStart / w,
            y1: y / h,
            x2: x / w,
            y2: y / h,
            orientation: 'horizontal',
          });
        }
        runStart = -1;
      }
    }
  }

  // Vertical runs
  for (let x = 6; x < w - 6; x += 3) {
    let runStart = -1;
    for (let y = 6; y < h - 6; y++) {
      const ro = y * w;
      const gx = Math.abs(gray[ro + x + 1] - gray[ro + x - 1]);
      if (gx > edgeRowThresh) {
        if (runStart < 0) runStart = y;
      } else {
        if (runStart >= 0 && y - runStart >= 14) {
          lines.push({
            x1: x / w,
            y1: runStart / h,
            x2: x / w,
            y2: y / h,
            orientation: 'vertical',
          });
        }
        runStart = -1;
      }
    }
  }

  // Diagonal runs (connecting strong nearby non-axis-aligned keypoints)
  for (let i = 0; i < keypoints.length && lines.length < 75; i++) {
    for (let j = i + 1; j < keypoints.length && lines.length < 75; j++) {
      const a = keypoints[i];
      const b = keypoints[j];
      const dx = (b.x - a.x) * w;
      const dy = (b.y - a.y) * h;
      const dist = Math.hypot(dx, dy);
      if (dist < 18 || dist > 110) continue;
      const ang = Math.abs(Math.atan2(dy, dx));
      if (ang > 0.22 && ang < Math.PI / 2 - 0.22) {
        // Verify midpoint has real edge support in frame
        const mx = Math.round(((a.x + b.x) * 0.5) * w);
        const my = Math.round(((a.y + b.y) * 0.5) * h);
        const mIdx = my * w + mx;
        if (mIdx > w && mIdx < gray.length - w) {
          const mg =
            Math.abs(gray[mIdx + 1] - gray[mIdx - 1]) +
            Math.abs(gray[mIdx + w] - gray[mIdx - w]);
          if (mg > 28) {
            lines.push({
              x1: a.x,
              y1: a.y,
              x2: b.x,
              y2: b.y,
              orientation: 'diagonal',
            });
          }
        }
      }
    }
  }

  // Real Geometric Intersections between detected line segments
  const intersections: Point2D[] = [];
  const clippedLines = lines.slice(0, 64);
  for (let i = 0; i < clippedLines.length && intersections.length < 32; i++) {
    const l1 = clippedLines[i];
    for (let j = i + 1; j < clippedLines.length && intersections.length < 32; j++) {
      const l2 = clippedLines[j];
      if (l1.orientation === l2.orientation && l1.orientation !== 'diagonal') continue;
      const denom =
        (l1.x1 - l1.x2) * (l2.y1 - l2.y2) - (l1.y1 - l1.y2) * (l2.x1 - l2.x2);
      if (Math.abs(denom) < 1e-6) continue;
      const t =
        ((l1.x1 - l2.x1) * (l2.y1 - l2.y2) - (l1.y1 - l2.y1) * (l2.x1 - l2.x2)) / denom;
      const u =
        -((l1.x1 - l1.x2) * (l1.y1 - l2.y1) - (l1.y1 - l1.y2) * (l1.x1 - l2.x1)) / denom;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
        const ix = l1.x1 + t * (l1.x2 - l1.x1);
        const iy = l1.y1 + t * (l1.y2 - l1.y1);
        if (!intersections.some((p) => Math.hypot(p.x - ix, p.y - iy) < 0.03)) {
          intersections.push({ x: ix, y: iy });
        }
      }
    }
  }

  // Real Text Region Detection (dense high-frequency horizontal character transitions)
  const textRegions: DetectedTextRegion[] = [];
  const blockW = 24;
  const blockH = 12;
  for (let by = 6; by < h - blockH - 4; by += blockH) {
    for (let bx = 6; bx < w - blockW - 4; bx += blockW) {
      let transitions = 0;
      for (let y = by + 2; y < by + blockH - 2; y += 3) {
        const ro = y * w;
        for (let x = bx + 1; x < bx + blockW - 1; x += 2) {
          if (Math.abs(gray[ro + x + 1] - gray[ro + x - 1]) > 24) {
            transitions++;
          }
        }
      }
      if (transitions >= 12 && transitions <= 52) {
        // Merge with adjacent horizontal text region if close
        const nx = bx / w;
        const ny = by / h;
        const nw = blockW / w;
        const nh = blockH / h;
        const prev = textRegions.find(
          (r) => Math.abs(r.y - ny) < nh * 0.6 && Math.abs(r.x + r.w - nx) < nw * 0.5
        );
        if (prev) {
          prev.w = nx + nw - prev.x;
        } else if (textRegions.length < 12) {
          textRegions.push({ x: nx, y: ny, w: nw, h: nh });
        }
      }
    }
  }

  // Compute tight inner geometric figure bounding box for Figura mode
  let figureBox: VisionOverlayTelemetry['figureBox'] = null;
  if (intersections.length >= 2 || keypoints.length >= 4) {
    const pts = intersections.length >= 2 ? intersections : keypoints;
    let fMinX = 1,
      fMinY = 1,
      fMaxX = 0,
      fMaxY = 0;
    for (const p of pts) {
      if (p.x < fMinX) fMinX = p.x;
      if (p.y < fMinY) fMinY = p.y;
      if (p.x > fMaxX) fMaxX = p.x;
      if (p.y > fMaxY) fMaxY = p.y;
    }
    if (fMaxX - fMinX > 0.12 && fMaxY - fMinY > 0.12) {
      figureBox = {
        minX: Math.max(0.02, fMinX - 0.06),
        minY: Math.max(0.02, fMinY - 0.06),
        maxX: Math.min(0.98, fMaxX + 0.06),
        maxY: Math.min(0.98, fMaxY + 0.06),
      };
    }
  }

  return {
    quad,
    quadConfidence: quadValid ? Math.min(1, paperRatio * 1.4) : 0,
    keypoints,
    lines: clippedLines,
    intersections,
    textRegions,
    figureBox,
    sharpness,
    isBlurry: sharpness < 4.2,
    isLowLight,
  };
}

function l2Normalize(arr: Float32Array): void {
  let sumSq = 0;
  for (let i = 0; i < arr.length; i++) sumSq += arr[i] * arr[i];
  const norm = Math.sqrt(sumSq);
  if (norm > 1e-8) {
    const inv = 1 / norm;
    for (let i = 0; i < arr.length; i++) arr[i] *= inv;
  }
}

/**
 * Extracts the 384-dim Spatial Edge Orientation Histogram + 96-dim Line Density Grid
 * from a canonical 192x136 rectified grayscale image.
 */
export function extractRectifiedDescriptor(
  gray: Uint8Array,
  w = VISION_RECT_W,
  h = VISION_RECT_H
): VisionDescriptor {
  const edgeGrid = new Float32Array(EDGE_GRID_COLS * EDGE_GRID_ROWS * EDGE_ANGLE_BINS);
  const densityGrid = new Float32Array(DENSITY_COLS * DENSITY_ROWS);

  const cellW = w / EDGE_GRID_COLS;
  const cellH = h / EDGE_GRID_ROWS;
  const densW = w / DENSITY_COLS;
  const densH = h / DENSITY_ROWS;

  let lapSum = 0;
  let lapCount = 0;

  // First pass: Sobel magnitudes + adaptive threshold
  const mags = new Float32Array(w * h);
  const angles = new Uint8Array(w * h);
  let magTotal = 0;

  for (let y = 1; y < h - 1; y++) {
    const ro = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = ro + x;
      const gx =
        -gray[idx - w - 1] +
        gray[idx - w + 1] -
        2 * gray[idx - 1] +
        2 * gray[idx + 1] -
        gray[idx + w - 1] +
        gray[idx + w + 1];
      const gy =
        -gray[idx - w - 1] -
        2 * gray[idx - w] -
        gray[idx - w + 1] +
        gray[idx + w - 1] +
        2 * gray[idx + w] +
        gray[idx + w + 1];

      const mag = Math.abs(gx) + Math.abs(gy);
      mags[idx] = mag;
      magTotal += mag;

      if (mag > 10) {
        let ang = Math.atan2(gy, gx); // -pi..pi
        if (ang < 0) ang += Math.PI; // 0..pi undirected
        const bin = Math.min(
          EDGE_ANGLE_BINS - 1,
          Math.floor((ang / Math.PI) * EDGE_ANGLE_BINS)
        );
        angles[idx] = bin;
      }

      if ((x & 1) === 0 && (y & 1) === 0) {
        lapSum += Math.abs(
          4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w]
        );
        lapCount++;
      }
    }
  }

  const meanMag = magTotal / (w * h);
  // Lower adaptive threshold so faint pencil construction lines on paper are preserved
  const edgeThresh = Math.max(12, meanMag * 0.85);

  for (let y = 2; y < h - 2; y++) {
    const er = Math.min(EDGE_GRID_ROWS - 1, Math.floor(y / cellH));
    const dr = Math.min(DENSITY_ROWS - 1, Math.floor(y / densH));
    const ro = y * w;
    for (let x = 2; x < w - 2; x++) {
      const mag = mags[ro + x];
      if (mag < edgeThresh) continue;
      const ec = Math.min(EDGE_GRID_COLS - 1, Math.floor(x / cellW));
      const dc = Math.min(DENSITY_COLS - 1, Math.floor(x / densW));
      const bin = angles[ro + x];

      edgeGrid[(er * EDGE_GRID_COLS + ec) * EDGE_ANGLE_BINS + bin] += mag;
      densityGrid[dr * DENSITY_COLS + dc] += mag;
    }
  }

  l2Normalize(edgeGrid);
  l2Normalize(densityGrid);

  return {
    edgeGrid,
    densityGrid,
    sharpness: Math.round((lapSum / Math.max(1, lapCount)) * 10) / 10,
  };
}

export function rotateGray90CW(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // (x, y) -> (h - 1 - y, x) in (h x w)
      dst[x * h + (h - 1 - y)] = src[y * w + x];
    }
  }
  return dst;
}

export function rotateDescriptor180(desc: VisionDescriptor): VisionDescriptor {
  const edgeGrid = new Float32Array(desc.edgeGrid.length);
  const totalCells = EDGE_GRID_COLS * EDGE_GRID_ROWS;
  for (let c = 0; c < totalCells; c++) {
    const rc = totalCells - 1 - c;
    for (let b = 0; b < EDGE_ANGLE_BINS; b++) {
      edgeGrid[rc * EDGE_ANGLE_BINS + b] = desc.edgeGrid[c * EDGE_ANGLE_BINS + b];
    }
  }
  const densityGrid = new Float32Array(desc.densityGrid.length);
  for (let i = 0; i < desc.densityGrid.length; i++) {
    densityGrid[desc.densityGrid.length - 1 - i] = desc.densityGrid[i];
  }
  return { edgeGrid, densityGrid, sharpness: desc.sharpness };
}

export function cosineDot(a: Float32Array, b: Float32Array | number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function quantizeDescriptor(arr: Float32Array): number[] {
  const out = new Array<number>(arr.length);
  for (let i = 0; i < arr.length; i++) {
    out[i] = Math.round(arr[i] * 1000) / 1000;
  }
  return out;
}
