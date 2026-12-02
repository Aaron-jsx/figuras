export const VISION_RECT_W = 192;
export const VISION_RECT_H = 136;
export const EDGE_GRID_COLS = 8;
export const EDGE_GRID_ROWS = 6;
export const EDGE_ANGLE_BINS = 8;
export const DENSITY_COLS = 12;
export const DENSITY_ROWS = 8;
export const TOPOLOGY_DIMS = 8;

export interface Point2D {
  x: number;
  y: number;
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

export interface VisionDescriptor {
  edgeGrid: Float32Array; // 384 dims
  densityGrid: Float32Array; // 96 dims
  topology: Float32Array; // 8 dims
  sharpness: number;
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
  normalizedGray?: Uint8Array;
}

/**
 * Fast separable 2-pass box blur + divisive paper illumination normalization.
 * Eliminates shadows, uneven desk lighting, and warm paper tint while boosting
 * faint pencil strokes without clipping bright areas.
 */
export function normalizePaperIllumination(
  gray: Uint8Array,
  w: number,
  h: number,
  enhancePencil = true,
  contrastBoost = 1.0
): Uint8Array {
  const n = w * h;
  const horiz = new Float32Array(n);
  const bg = new Float32Array(n);
  const r = Math.max(6, Math.min(14, Math.floor(Math.min(w, h) * 0.05)));

  // Pass 1: horizontal sliding sum
  for (let y = 0; y < h; y++) {
    const ro = y * w;
    let sum = 0;
    let count = 0;
    for (let x = 0; x < Math.min(w, r); x++) {
      sum += gray[ro + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      const addIdx = x + r;
      if (addIdx < w) {
        sum += gray[ro + addIdx];
        count++;
      }
      const remIdx = x - r - 1;
      if (remIdx >= 0) {
        sum -= gray[ro + remIdx];
        count--;
      }
      horiz[ro + x] = sum / Math.max(1, count);
    }
  }

  // Pass 2: vertical sliding sum
  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y < Math.min(h, r); y++) {
      sum += horiz[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      const addY = y + r;
      if (addY < h) {
        sum += horiz[addY * w + x];
        count++;
      }
      const remY = y - r - 1;
      if (remY >= 0) {
        sum -= horiz[remY * w + x];
        count--;
      }
      bg[y * w + x] = sum / Math.max(1, count);
    }
  }

  const out = new Uint8Array(n);
  const gain = (enhancePencil ? 1.85 : 1.15) * contrastBoost;

  for (let i = 0; i < n; i++) {
    const localBg = Math.max(36, bg[i]);
    // Ratio <= 1.0 where pencil stroke is darker than local paper
    const ratio = gray[i] / localBg;
    if (ratio >= 0.97) {
      out[i] = 255;
    } else {
      const darkness = (1 - ratio) * gain;
      const val = Math.max(0, Math.min(255, Math.round(255 * (1 - darkness))));
      out[i] = val;
    }
  }
  return out;
}

/**
 * Computes 3x3 homography mapping dst (0..dw, 0..dh) -> src quad (tl, tr, br, bl).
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
      dst[y * dstW + x] = Math.round(
        srcGray[idx] * (1 - fx) * (1 - fy) +
          srcGray[idx + 1] * fx * (1 - fy) +
          srcGray[idx + srcW] * (1 - fx) * fy +
          srcGray[idx + srcW + 1] * fx * fy
      );
    }
  }
  return dst;
}

/**
 * Directional edge-chaining Line Segment Detector (LSD-style) on normalized gray image.
 * Detects horizontal, vertical, and arbitrary-angle diagonal pencil lines.
 */
export function detectPencilLineSegments(
  normGray: Uint8Array,
  w: number,
  h: number
): DetectedLineSegment[] {
  const n = w * h;
  const isStroke = new Uint8Array(n);
  const dirBin = new Uint8Array(n);

  // Mark dark pencil stroke pixels & compute local gradient orientation
  for (let y = 2; y < h - 2; y++) {
    const ro = y * w;
    for (let x = 2; x < w - 2; x++) {
      const idx = ro + x;
      if (normGray[idx] < 215) {
        isStroke[idx] = 1;
        const gx = normGray[idx + 1] - normGray[idx - 1];
        const gy = normGray[idx + w] - normGray[idx - w];
        // Tangent along line is perpendicular to gradient
        let tang = Math.atan2(gx, -gy);
        if (tang < 0) tang += Math.PI;
        dirBin[idx] = Math.min(7, Math.floor((tang / Math.PI) * 8));
      }
    }
  }

  const visited = new Uint8Array(n);
  const lines: DetectedLineSegment[] = [];
  const minLenPx = Math.max(12, Math.min(w, h) * 0.065);

  // Connected component chaining for collinear stroke pixels
  const stackX = new Int16Array(1024);
  const stackY = new Int16Array(1024);

  for (let sy = 4; sy < h - 4; sy += 2) {
    for (let sx = 4; sx < w - 4; sx += 2) {
      const sIdx = sy * w + sx;
      if (!isStroke[sIdx] || visited[sIdx]) continue;

      const targetBin = dirBin[sIdx];
      let top = 0;
      stackX[top] = sx;
      stackY[top] = sy;
      top++;
      visited[sIdx] = 1;

      let count = 0;
      let sumX = 0,
        sumY = 0,
        sumXX = 0,
        sumYY = 0,
        sumXY = 0;
      let minX = sx,
        maxX = sx,
        minY = sy,
        maxY = sy;

      while (top > 0 && count < 600) {
        top--;
        const cx = stackX[top];
        const cy = stackY[top];
        count++;
        sumX += cx;
        sumY += cy;
        sumXX += cx * cx;
        sumYY += cy * cy;
        sumXY += cx * cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 2 || nx >= w - 2 || ny < 2 || ny >= h - 2) continue;
            const nIdx = ny * w + nx;
            if (!isStroke[nIdx] || visited[nIdx]) continue;
            const diff = Math.abs(dirBin[nIdx] - targetBin);
            if (diff <= 1 || diff >= 7) {
              visited[nIdx] = 1;
              if (top < 1020) {
                stackX[top] = nx;
                stackY[top] = ny;
                top++;
              }
            }
          }
        }
      }

      if (count < 8) continue;
      const span = Math.hypot(maxX - minX, maxY - minY);
      if (span < minLenPx) continue;

      // PCA principal axis for clean endpoint projection
      const mx = sumX / count;
      const my = sumY / count;
      const cxx = sumXX / count - mx * mx;
      const cyy = sumYY / count - my * my;
      const cxy = sumXY / count - mx * my;
      const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      const ux = Math.cos(theta);
      const uy = Math.sin(theta);

      // Linearity check (eigenvalue ratio)
      const trace = cxx + cyy;
      const det = cxx * cyy - cxy * cxy;
      const disc = Math.sqrt(Math.max(0, trace * trace - 4 * det));
      const l1 = (trace + disc) / 2;
      const l2 = Math.max(0.01, (trace - disc) / 2);
      if (l1 / l2 < 6) continue;

      const halfLen = span * 0.5;
      const x1 = (mx - ux * halfLen) / w;
      const y1 = (my - uy * halfLen) / h;
      const x2 = (mx + ux * halfLen) / w;
      const y2 = (my + uy * halfLen) / h;

      const absAng = Math.abs(Math.atan2(uy, ux));
      const orientation: DetectedLineSegment['orientation'] =
        absAng < 0.18 || absAng > Math.PI - 0.18
          ? 'horizontal'
          : Math.abs(absAng - Math.PI / 2) < 0.18
          ? 'vertical'
          : 'diagonal';

      lines.push({
        x1: Math.max(0, Math.min(1, x1)),
        y1: Math.max(0, Math.min(1, y1)),
        x2: Math.max(0, Math.min(1, x2)),
        y2: Math.max(0, Math.min(1, y2)),
        orientation,
      });

      if (lines.length >= 90) return lines;
    }
  }

  return lines;
}

/**
 * Extracts real document quad, illumination-normalized pencil lines, intersections,
 * text regions, and keypoints from a camera or photo frame.
 */
export function analyzeCameraFrame(
  gray: Uint8Array,
  w: number,
  h: number,
  enhancePencil = true,
  contrastBoost = 1.0
): VisionOverlayTelemetry {
  let sumLuma = 0;
  for (let i = 0; i < gray.length; i += 4) sumLuma += gray[i];
  const meanLuma = sumLuma / (gray.length / 4);
  const isLowLight = meanLuma < 44;

  // Illumination normalization makes faint pencil lines pop across shadows
  const normGray = normalizePaperIllumination(gray, w, h, enhancePencil, contrastBoost);

  // Paper quad detection on raw luma
  const paperThresh = Math.max(65, Math.min(200, meanLuma * 0.88 + 10));
  let minSum = Infinity,
    maxSum = -Infinity,
    minDiff = Infinity,
    maxDiff = -Infinity;
  let tl: Point2D = { x: 0, y: 0 };
  let tr: Point2D = { x: w - 1, y: 0 };
  let br: Point2D = { x: w - 1, y: h - 1 };
  let bl: Point2D = { x: 0, y: h - 1 };
  let paperPixels = 0;

  const marginX = Math.floor(w * 0.02);
  const marginY = Math.floor(h * 0.02);

  for (let y = marginY; y < h - marginY; y += 2) {
    const ro = y * w;
    for (let x = marginX; x < w - marginX; x += 2) {
      if (gray[ro + x] >= paperThresh) {
        if (gray[ro + x - 2] >= paperThresh && gray[ro + x + 2] >= paperThresh) {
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
  const quadValid = paperRatio > 0.14 && quadW > w * 0.25 && quadH > h * 0.2;

  const quad: [Point2D, Point2D, Point2D, Point2D] | null = quadValid
    ? [
        { x: tl.x / w, y: tl.y / h },
        { x: tr.x / w, y: tr.y / h },
        { x: br.x / w, y: br.y / h },
        { x: bl.x / w, y: bl.y / h },
      ]
    : null;

  // Sharpness on raw gray + corner keypoints on normalized gray
  let lapSum = 0;
  let lapCount = 0;
  const candidates: Array<{ x: number; y: number; score: number }> = [];

  for (let y = 4; y < h - 4; y += 3) {
    const ro = y * w;
    for (let x = 4; x < w - 4; x += 3) {
      const c = gray[ro + x];
      lapSum += Math.abs(
        4 * c - gray[ro + x - 1] - gray[ro + x + 1] - gray[ro - w + x] - gray[ro + w + x]
      );
      lapCount++;

      if (normGray[ro + x] < 210) {
        const gx = Math.abs(normGray[ro + x + 2] - normGray[ro + x - 2]);
        const gy = Math.abs(normGray[ro + 2 * w + x] - normGray[ro - 2 * w + x]);
        const cornerScore = Math.min(gx, gy);
        if (cornerScore > 20) {
          candidates.push({ x: x / w, y: y / h, score: cornerScore });
        }
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const keypoints: Point2D[] = [];
  for (const c of candidates) {
    if (keypoints.length >= 42) break;
    if (!keypoints.some((k) => Math.hypot(k.x - c.x, k.y - c.y) < 0.04)) {
      keypoints.push({ x: c.x, y: c.y });
    }
  }

  const sharpness = Math.round((lapSum / Math.max(1, lapCount)) * 10) / 10;

  // Real LSD-style line detection on illumination-normalized image
  const lines = detectPencilLineSegments(normGray, w, h);

  // Real intersections between detected lines
  const intersections: Point2D[] = [];
  for (let i = 0; i < lines.length && intersections.length < 36; i++) {
    const l1 = lines[i];
    for (let j = i + 1; j < lines.length && intersections.length < 36; j++) {
      const l2 = lines[j];
      if (l1.orientation === l2.orientation && l1.orientation !== 'diagonal') continue;
      const denom =
        (l1.x1 - l1.x2) * (l2.y1 - l2.y2) - (l1.y1 - l1.y2) * (l2.x1 - l2.x2);
      if (Math.abs(denom) < 1e-6) continue;
      const t =
        ((l1.x1 - l2.x1) * (l2.y1 - l2.y2) - (l1.y1 - l2.y1) * (l2.x1 - l2.x2)) / denom;
      const u =
        -((l1.x1 - l1.x2) * (l1.y1 - l2.y1) - (l1.y1 - l1.y2) * (l1.x1 - l2.x1)) / denom;
      if (t >= -0.05 && t <= 1.05 && u >= -0.05 && u <= 1.05) {
        const ix = l1.x1 + t * (l1.x2 - l1.x1);
        const iy = l1.y1 + t * (l1.y2 - l1.y1);
        if (
          ix >= 0 &&
          ix <= 1 &&
          iy >= 0 &&
          iy <= 1 &&
          !intersections.some((p) => Math.hypot(p.x - ix, p.y - iy) < 0.025)
        ) {
          intersections.push({ x: ix, y: iy });
        }
      }
    }
  }

  // Text region detection on normalized gray
  const textRegions: DetectedTextRegion[] = [];
  const blockW = Math.max(18, Math.floor(w * 0.08));
  const blockH = Math.max(10, Math.floor(h * 0.06));
  for (let by = 4; by < h - blockH - 4; by += blockH) {
    for (let bx = 4; bx < w - blockW - 4; bx += blockW) {
      let transitions = 0;
      for (let y = by + 2; y < by + blockH - 2; y += 2) {
        const ro = y * w;
        for (let x = bx + 1; x < bx + blockW - 1; x += 2) {
          if (Math.abs(normGray[ro + x + 1] - normGray[ro + x - 1]) > 45) {
            transitions++;
          }
        }
      }
      if (transitions >= 10 && transitions <= 70) {
        const nx = bx / w;
        const ny = by / h;
        const nw = blockW / w;
        const nh = blockH / h;
        const prev = textRegions.find(
          (r) => Math.abs(r.y - ny) < nh * 0.6 && Math.abs(r.x + r.w - nx) < nw * 0.5
        );
        if (prev) {
          prev.w = nx + nw - prev.x;
        } else if (textRegions.length < 14) {
          textRegions.push({ x: nx, y: ny, w: nw, h: nh });
        }
      }
    }
  }

  let figureBox: VisionOverlayTelemetry['figureBox'] = null;
  if (intersections.length >= 2 || lines.length >= 3) {
    const pts: Point2D[] =
      intersections.length >= 2
        ? intersections
        : lines.flatMap((l) => [
            { x: l.x1, y: l.y1 },
            { x: l.x2, y: l.y2 },
          ]);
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
    if (fMaxX - fMinX > 0.1 && fMaxY - fMinY > 0.1) {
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
    lines,
    intersections,
    textRegions,
    figureBox,
    sharpness,
    isBlurry: sharpness < 2.8,
    isLowLight,
    normalizedGray: normGray,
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

export function extractRectifiedDescriptor(
  normGray: Uint8Array,
  w = VISION_RECT_W,
  h = VISION_RECT_H
): VisionDescriptor {
  const edgeGrid = new Float32Array(EDGE_GRID_COLS * EDGE_GRID_ROWS * EDGE_ANGLE_BINS);
  const densityGrid = new Float32Array(DENSITY_COLS * DENSITY_ROWS);
  const topology = new Float32Array(TOPOLOGY_DIMS);

  const cellW = w / EDGE_GRID_COLS;
  const cellH = h / EDGE_GRID_ROWS;
  const densW = w / DENSITY_COLS;
  const densH = h / DENSITY_ROWS;

  let lapSum = 0;
  let lapCount = 0;
  const mags = new Float32Array(w * h);
  const angles = new Uint8Array(w * h);
  let magTotal = 0;

  for (let y = 1; y < h - 1; y++) {
    const ro = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = ro + x;
      const gx =
        -normGray[idx - w - 1] +
        normGray[idx - w + 1] -
        2 * normGray[idx - 1] +
        2 * normGray[idx + 1] -
        normGray[idx + w - 1] +
        normGray[idx + w + 1];
      const gy =
        -normGray[idx - w - 1] -
        2 * normGray[idx - w] -
        normGray[idx - w + 1] +
        normGray[idx + w - 1] +
        2 * normGray[idx + w] +
        normGray[idx + w + 1];

      const mag = Math.abs(gx) + Math.abs(gy);
      mags[idx] = mag;
      magTotal += mag;

      if (mag > 8) {
        let ang = Math.atan2(gy, gx);
        if (ang < 0) ang += Math.PI;
        angles[idx] = Math.min(
          EDGE_ANGLE_BINS - 1,
          Math.floor((ang / Math.PI) * EDGE_ANGLE_BINS)
        );
      }

      if ((x & 1) === 0 && (y & 1) === 0) {
        lapSum += Math.abs(
          4 * normGray[idx] -
            normGray[idx - 1] -
            normGray[idx + 1] -
            normGray[idx - w] -
            normGray[idx + w]
        );
        lapCount++;
      }
    }
  }

  const meanMag = magTotal / (w * h);
  const edgeThresh = Math.max(12, meanMag * 0.85);

  let horizEnergy = 0,
    vertEnergy = 0,
    diagEnergy = 0,
    strokeCount = 0;

  for (let y = 2; y < h - 2; y++) {
    const er = Math.min(EDGE_GRID_ROWS - 1, Math.floor(y / cellH));
    const dr = Math.min(DENSITY_ROWS - 1, Math.floor(y / densH));
    const ro = y * w;
    for (let x = 2; x < w - 2; x++) {
      const mag = mags[ro + x];
      if (mag < edgeThresh) continue;
      strokeCount++;
      const ec = Math.min(EDGE_GRID_COLS - 1, Math.floor(x / cellW));
      const dc = Math.min(DENSITY_COLS - 1, Math.floor(x / densW));
      const bin = angles[ro + x];

      edgeGrid[(er * EDGE_GRID_COLS + ec) * EDGE_ANGLE_BINS + bin] += mag;
      densityGrid[dr * DENSITY_COLS + dc] += mag;

      if (bin === 0 || bin === 7) vertEnergy += mag;
      else if (bin === 3 || bin === 4) horizEnergy += mag;
      else diagEnergy += mag;
    }
  }

  topology[0] = horizEnergy;
  topology[1] = vertEnergy;
  topology[2] = diagEnergy;
  topology[3] = strokeCount / (w * h);

  l2Normalize(edgeGrid);
  l2Normalize(densityGrid);
  l2Normalize(topology);

  return {
    edgeGrid,
    densityGrid,
    topology,
    sharpness: Math.round((lapSum / Math.max(1, lapCount)) * 10) / 10,
  };
}

export function rotateGray90CW(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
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
  return {
    edgeGrid,
    densityGrid,
    topology: new Float32Array(desc.topology),
    sharpness: desc.sharpness,
  };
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
