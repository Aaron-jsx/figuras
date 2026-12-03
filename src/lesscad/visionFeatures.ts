export const VISION_RECT_W = 192;
export const VISION_RECT_H = 136;
export const EDGE_GRID_COLS = 8;
export const EDGE_GRID_ROWS = 6;
export const EDGE_ANGLE_BINS = 8;
export const DENSITY_COLS = 12;
export const DENSITY_ROWS = 8;
export const TOPOLOGY_DIMS = 8;

export const ORIENT_COLS = 16;
export const ORIENT_ROWS = 11;
export const ORIENT_BINS = 4;
export const ORIENT_DIM = ORIENT_COLS * ORIENT_ROWS * ORIENT_BINS; // 704

export type NormSegment = [number, number, number, number]; // [x1, y1, x2, y2] in [0..1]

export interface SegmentCorrespondence {
  qx1: number;
  qy1: number;
  qx2: number;
  qy2: number;
  rx1: number;
  ry1: number;
  rx2: number;
  ry2: number;
}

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
 * Non-Maximum Suppression + Probabilistic Hough Line Segment Detector.
 * Reliably extracts faint pencil segments across arbitrary orientations.
 */
export function detectPencilLineSegments(
  normGray: Uint8Array,
  w: number,
  h: number
): DetectedLineSegment[] {
  const n = w * h;
  const mag = new Float32Array(n);
  const gxArr = new Float32Array(n);
  const gyArr = new Float32Array(n);

  const marginX = Math.max(3, Math.floor(w * 0.025));
  const marginY = Math.max(3, Math.floor(h * 0.025));

  for (let y = marginY; y < h - marginY; y++) {
    const ro = y * w;
    for (let x = marginX; x < w - marginX; x++) {
      const i = ro + x;
      const gx =
        normGray[i - w + 1] + 2 * normGray[i + 1] + normGray[i + w + 1] -
        (normGray[i - w - 1] + 2 * normGray[i - 1] + normGray[i + w - 1]);
      const gy =
        normGray[i + w - 1] + 2 * normGray[i + w] + normGray[i + w + 1] -
        (normGray[i - w - 1] + 2 * normGray[i - w] + normGray[i - w + 1]);
      gxArr[i] = gx;
      gyArr[i] = gy;
      mag[i] = Math.hypot(gx, gy);
    }
  }

  // Adaptive edge threshold from non-zero gradient distribution
  const edgeMap = new Uint8Array(n);
  const edgeXs: number[] = [];
  const edgeYs: number[] = [];
  const gradThresh = 48;

  for (let y = marginY + 1; y < h - marginY - 1; y++) {
    const ro = y * w;
    for (let x = marginX + 1; x < w - marginX - 1; x++) {
      const i = ro + x;
      const m = mag[i];
      if (m < gradThresh) continue;
      // Only keep dark-pencil-side or strong ridge edges
      if (normGray[i] > 246 && normGray[i - 1] > 242 && normGray[i + 1] > 242) continue;

      const ang = Math.atan2(gyArr[i], gxArr[i]);
      const absA = Math.abs(ang);
      let m1 = 0;
      let m2 = 0;
      if (absA < Math.PI / 8 || absA >= (7 * Math.PI) / 8) {
        m1 = mag[i - 1];
        m2 = mag[i + 1];
      } else if (absA < (3 * Math.PI) / 8) {
        const s = gxArr[i] * gyArr[i] >= 0 ? 1 : -1;
        m1 = mag[i - w - s];
        m2 = mag[i + w + s];
      } else if (absA < (5 * Math.PI) / 8) {
        m1 = mag[i - w];
        m2 = mag[i + w];
      } else {
        const s = gxArr[i] * gyArr[i] >= 0 ? 1 : -1;
        m1 = mag[i - w - s];
        m2 = mag[i + w + s];
      }
      if (m >= m1 && m >= m2) {
        edgeMap[i] = 1;
        edgeXs.push(x);
        edgeYs.push(y);
      }
    }
  }

  if (edgeXs.length < 15) return [];

  // Hough Transform (45 angle bins = 4 deg step)
  const numTheta = 45;
  const maxRho = Math.ceil(Math.hypot(w, h));
  const numRho = maxRho * 2 + 1;
  const accum = new Uint16Array(numTheta * numRho);
  const cosT = new Float32Array(numTheta);
  const sinT = new Float32Array(numTheta);
  for (let t = 0; t < numTheta; t++) {
    const theta = (t / numTheta) * Math.PI;
    cosT[t] = Math.cos(theta);
    sinT[t] = Math.sin(theta);
  }

  // Subsample if ultra-dense (noise) so Hough stays <12ms
  const stepPts = edgeXs.length > 5500 ? Math.ceil(edgeXs.length / 5500) : 1;
  for (let p = 0; p < edgeXs.length; p += stepPts) {
    const px = edgeXs[p];
    const py = edgeYs[p];
    for (let t = 0; t < numTheta; t++) {
      const r = Math.round(px * cosT[t] + py * sinT[t]) + maxRho;
      accum[t * numRho + r]++;
    }
  }

  // Collect top Hough peaks
  const minVotes = Math.max(10, Math.round(Math.min(w, h) * 0.065));
  const peaks: Array<{ t: number; r: number; votes: number }> = [];
  for (let t = 0; t < numTheta; t++) {
    const off = t * numRho;
    for (let r = 1; r < numRho - 1; r++) {
      const v = accum[off + r];
      if (v >= minVotes && v >= accum[off + r - 1] && v >= accum[off + r + 1]) {
        peaks.push({ t, r: r - maxRho, votes: v });
      }
    }
  }
  peaks.sort((a, b) => b.votes - a.votes);

  const lines: DetectedLineSegment[] = [];
  const minSegLen = Math.max(14, Math.min(w, h) * 0.07);
  const maxGap = 5;

  for (let p = 0; p < Math.min(peaks.length, 160); p++) {
    const { t, r } = peaks[p];
    const ct = cosT[t];
    const st = sinT[t];
    // Direction along line: (-st, ct)
    const dx = -st;
    const dy = ct;

    // Parameterize line across image bounds
    const x0 = r * ct;
    const y0 = r * st;
    const maxS = Math.hypot(w, h);
    let inSeg = false;
    let gap = 0;
    let sx = 0;
    let sy = 0;
    let ex = 0;
    let ey = 0;
    let hits = 0;

    const flush = () => {
      if (!inSeg) return;
      const len = Math.hypot(ex - sx, ey - sy);
      if (len >= minSegLen && hits >= 8) {
        // Clear claimed edge pixels in 1px band so we don't duplicate
        const steps = Math.ceil(len);
        for (let k = 0; k <= steps; k++) {
          const cx = Math.round(sx + ((ex - sx) * k) / Math.max(1, steps));
          const cy = Math.round(sy + ((ey - sy) * k) / Math.max(1, steps));
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              const nx = cx + ox;
              const ny = cy + oy;
              if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                edgeMap[ny * w + nx] = 0;
              }
            }
          }
        }
        const absAng = Math.abs(Math.atan2(ey - sy, ex - sx));
        const orientation: DetectedLineSegment['orientation'] =
          absAng < 0.18 || absAng > Math.PI - 0.18
            ? 'horizontal'
            : Math.abs(absAng - Math.PI / 2) < 0.18
            ? 'vertical'
            : 'diagonal';
        lines.push({
          x1: Math.max(0, Math.min(1, sx / w)),
          y1: Math.max(0, Math.min(1, sy / h)),
          x2: Math.max(0, Math.min(1, ex / w)),
          y2: Math.max(0, Math.min(1, ey / h)),
          orientation,
        });
      }
      inSeg = false;
      gap = 0;
      hits = 0;
    };

    for (let s = -maxS; s <= maxS; s += 1) {
      const px = Math.round(x0 + dx * s);
      const py = Math.round(y0 + dy * s);
      if (px < 1 || px >= w - 1 || py < 1 || py >= h - 1) {
        if (inSeg) flush();
        continue;
      }
      // Check 3px perpendicular tolerance for slightly curved hand-drawn pencil lines
      let found = false;
      const idx = py * w + px;
      if (
        edgeMap[idx] ||
        edgeMap[idx - 1] ||
        edgeMap[idx + 1] ||
        edgeMap[idx - w] ||
        edgeMap[idx + w]
      ) {
        found = true;
      }
      if (found) {
        if (!inSeg) {
          inSeg = true;
          sx = px;
          sy = py;
          hits = 1;
        } else {
          hits++;
        }
        ex = px;
        ey = py;
        gap = 0;
      } else if (inSeg) {
        gap++;
        if (gap > maxGap) flush();
      }
      if (lines.length >= 110) return lines;
    }
    flush();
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

/**
 * Extracts normalized [0..1] pencil stroke intensity from illumination-normalized grayscale,
 * clearing outer 3% border margins.
 */
export function extractPencilStrokeMap(
  normGray: Uint8Array,
  w: number,
  h: number
): Float32Array {
  const stroke = new Float32Array(w * h);
  const bx = Math.max(2, Math.floor(w * 0.03));
  const by = Math.max(2, Math.floor(h * 0.03));
  for (let y = by; y < h - by; y++) {
    const ro = y * w;
    for (let x = bx; x < w - bx; x++) {
      const v = (238 - normGray[ro + x]) / 125;
      if (v > 0) stroke[ro + x] = v > 1 ? 1 : v;
    }
  }
  return stroke;
}

/**
 * 4-orientation Sobel spatial descriptor (16x11 x 4 = 704 dims), L2-normalized.
 * Captures directional geometry (0, 45, 90, 135 deg) across the sheet.
 */
export function computeOrientedEdgeDescriptor(
  strokeMap: Float32Array,
  w: number,
  h: number
): Float32Array {
  const out = new Float32Array(ORIENT_DIM);
  const centers = [
    Math.PI * 0.125,
    Math.PI * 0.375,
    Math.PI * 0.625,
    Math.PI * 0.875,
  ];
  const binStep = Math.PI / 4;

  for (let y = 1; y < h - 1; y++) {
    const ro = y * w;
    const gr = Math.min(ORIENT_ROWS - 1, Math.floor((y / h) * ORIENT_ROWS));
    for (let x = 1; x < w - 1; x++) {
      const i = ro + x;
      if (strokeMap[i] <= 0.12) continue;
      const gx =
        strokeMap[i - w + 1] + 2 * strokeMap[i + 1] + strokeMap[i + w + 1] -
        (strokeMap[i - w - 1] + 2 * strokeMap[i - 1] + strokeMap[i + w - 1]);
      const gy =
        strokeMap[i + w - 1] + 2 * strokeMap[i + w] + strokeMap[i + w + 1] -
        (strokeMap[i - w - 1] + 2 * strokeMap[i - w] + strokeMap[i - w + 1]);
      const mag = Math.hypot(gx, gy);
      if (mag < 0.05) continue;

      let ang = Math.atan2(gy, gx);
      if (ang < 0) ang += Math.PI;
      if (ang >= Math.PI) ang -= Math.PI;

      const gc = Math.min(ORIENT_COLS - 1, Math.floor((x / w) * ORIENT_COLS));
      const base = (gr * ORIENT_COLS + gc) * ORIENT_BINS;
      for (let b = 0; b < 4; b++) {
        let d = Math.abs(ang - centers[b]);
        if (d > Math.PI - d) d = Math.PI - d;
        const wBin = 1 - d / binStep;
        if (wBin > 0) out[base + b] += mag * wBin;
      }
    }
  }

  l2Normalize(out);
  return out;
}

export function computeOrientationHistogram(segs: NormSegment[]): Float32Array {
  const hist = new Float32Array(8);
  for (let i = 0; i < segs.length; i++) {
    const [x1, y1, x2, y2] = segs[i];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.003) continue;
    let ang = Math.atan2(dy, dx);
    if (ang < 0) ang += Math.PI;
    const bin = Math.min(7, Math.floor((ang / Math.PI) * 8));
    hist[bin] += len;
  }
  l2Normalize(hist);
  return hist;
}

/**
 * Fast 2-pass 3-4 Chamfer Distance Transform (in pixels) for binary mask (1 = feature).
 */
export function chamferDistanceTransform(
  mask: Uint8Array,
  w: number,
  h: number
): Float32Array {
  const n = w * h;
  const dt = new Float32Array(n);
  const INF = 1e5;
  for (let i = 0; i < n; i++) {
    dt[i] = mask[i] ? 0 : INF;
  }

  // Forward pass
  for (let y = 0; y < h; y++) {
    const ro = y * w;
    for (let x = 0; x < w; x++) {
      const i = ro + x;
      let v = dt[i];
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, dt[i - 1] + 1);
      if (y > 0) {
        v = Math.min(v, dt[i - w] + 1);
        if (x > 0) v = Math.min(v, dt[i - w - 1] + 1.414);
        if (x < w - 1) v = Math.min(v, dt[i - w + 1] + 1.414);
      }
      dt[i] = v;
    }
  }

  // Backward pass
  for (let y = h - 1; y >= 0; y--) {
    const ro = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const i = ro + x;
      let v = dt[i];
      if (v === 0) continue;
      if (x < w - 1) v = Math.min(v, dt[i + 1] + 1);
      if (y < h - 1) {
        v = Math.min(v, dt[i + w] + 1);
        if (x > 0) v = Math.min(v, dt[i + w - 1] + 1.414);
        if (x < w - 1) v = Math.min(v, dt[i + w + 1] + 1.414);
      }
      dt[i] = v;
    }
  }

  return dt;
}

export function computeSymmetricChamfer(
  qMask: Uint8Array,
  qDt: Float32Array,
  refMask: Uint8Array,
  refDt: Float32Array
): number {
  let qSum = 0;
  let qCnt = 0;
  for (let i = 0; i < qMask.length; i++) {
    if (qMask[i]) {
      qSum += refDt[i];
      qCnt++;
    }
  }
  if (qCnt < 20) return 0;

  let rSum = 0;
  let rCnt = 0;
  for (let i = 0; i < refMask.length; i++) {
    if (refMask[i]) {
      rSum += qDt[i];
      rCnt++;
    }
  }
  if (rCnt < 15) return 0;

  const dQ2R = qSum / qCnt;
  const dR2Q = rSum / rCnt;
  return Math.exp(-0.115 * (0.5 * dQ2R + 0.5 * dR2Q));
}

export function rasterizeNormSegments(
  segs: NormSegment[],
  w: number,
  h: number
): { mask: Uint8Array; stroke: Float32Array } {
  const mask = new Uint8Array(w * h);
  const stroke = new Float32Array(w * h);
  for (let s = 0; s < segs.length; s++) {
    const [nx1, ny1, nx2, ny2] = segs[s];
    let x0 = Math.round(nx1 * (w - 1));
    let y0 = Math.round(ny1 * (h - 1));
    const x1 = Math.round(nx2 * (w - 1));
    const y1 = Math.round(ny2 * (h - 1));
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let guard = 0;
    while (guard++ < 600) {
      if (x0 >= 0 && x0 < w && y0 >= 0 && y0 < h) {
        const idx = y0 * w + x0;
        mask[idx] = 1;
        stroke[idx] = 1;
      }
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }
  }
  return { mask, stroke };
}

/**
 * 2D Shift RANSAC over angle-compatible segment midpoints.
 * Returns inlier ratio, count, best shift (dx, dy), and visual correspondences.
 */
export function matchSegmentsRansac(
  qSegs: NormSegment[],
  refSegs: NormSegment[]
): {
  inlierRatio: number;
  inliers: number;
  dx: number;
  dy: number;
  correspondences: SegmentCorrespondence[];
} {
  if (qSegs.length < 4 || refSegs.length < 4) {
    return { inlierRatio: 0, inliers: 0, dx: 0, dy: 0, correspondences: [] };
  }

  const qN = Math.min(60, qSegs.length);
  const rN = Math.min(80, refSegs.length);
  const qMeta = new Array<{ mx: number; my: number; ang: number; seg: NormSegment }>(qN);
  const rMeta = new Array<{ mx: number; my: number; ang: number; seg: NormSegment }>(rN);

  for (let i = 0; i < qN; i++) {
    const s = qSegs[i];
    let ang = Math.atan2(s[3] - s[1], s[2] - s[0]);
    if (ang < 0) ang += Math.PI;
    qMeta[i] = { mx: (s[0] + s[2]) * 0.5, my: (s[1] + s[3]) * 0.5, ang, seg: s };
  }
  for (let j = 0; j < rN; j++) {
    const s = refSegs[j];
    let ang = Math.atan2(s[3] - s[1], s[2] - s[0]);
    if (ang < 0) ang += Math.PI;
    rMeta[j] = { mx: (s[0] + s[2]) * 0.5, my: (s[1] + s[3]) * 0.5, ang, seg: s };
  }

  const hyps: Array<[number, number]> = [[0, 0]];
  const qStep = Math.max(1, Math.floor(qN / 14));
  const rStep = Math.max(1, Math.floor(rN / 14));
  for (let qi = 0; qi < qN; qi += qStep) {
    for (let ri = 0; ri < rN; ri += rStep) {
      let da = Math.abs(qMeta[qi].ang - rMeta[ri].ang);
      if (da > Math.PI - da) da = Math.PI - da;
      if (da < 0.18) {
        hyps.push([rMeta[ri].mx - qMeta[qi].mx, rMeta[ri].my - qMeta[qi].my]);
      }
    }
  }

  let bestInliers = 0;
  let bestDx = 0;
  let bestDy = 0;
  const distThresh2 = 0.038 * 0.038;
  const maxHyps = Math.min(80, hyps.length);

  for (let hIdx = 0; hIdx < maxHyps; hIdx++) {
    const [dx, dy] = hyps[hIdx];
    let inl = 0;
    for (let qi = 0; qi < qN; qi++) {
      const qx = qMeta[qi].mx + dx;
      const qy = qMeta[qi].my + dy;
      const qa = qMeta[qi].ang;
      for (let ri = 0; ri < rN; ri++) {
        const d2 = (qx - rMeta[ri].mx) ** 2 + (qy - rMeta[ri].my) ** 2;
        if (d2 >= distThresh2) continue;
        let da = Math.abs(qa - rMeta[ri].ang);
        if (da > Math.PI - da) da = Math.PI - da;
        if (da < 0.19) {
          inl++;
          break;
        }
      }
    }
    if (inl > bestInliers) {
      bestInliers = inl;
      bestDx = dx;
      bestDy = dy;
    }
  }

  // Collect best visual correspondence pairs for the winning transform
  const correspondences: SegmentCorrespondence[] = [];
  if (bestInliers > 0) {
    for (let qi = 0; qi < qN; qi++) {
      const qx = qMeta[qi].mx + bestDx;
      const qy = qMeta[qi].my + bestDy;
      const qa = qMeta[qi].ang;
      let bestR = -1;
      let bestD2 = distThresh2;
      for (let ri = 0; ri < rN; ri++) {
        const d2 = (qx - rMeta[ri].mx) ** 2 + (qy - rMeta[ri].my) ** 2;
        if (d2 >= bestD2) continue;
        let da = Math.abs(qa - rMeta[ri].ang);
        if (da > Math.PI - da) da = Math.PI - da;
        if (da < 0.19) {
          bestD2 = d2;
          bestR = ri;
        }
      }
      if (bestR >= 0) {
        const qs = qMeta[qi].seg;
        const rs = rMeta[bestR].seg;
        correspondences.push({
          qx1: qs[0],
          qy1: qs[1],
          qx2: qs[2],
          qy2: qs[3],
          rx1: rs[0],
          ry1: rs[1],
          rx2: rs[2],
          ry2: rs[3],
        });
        if (correspondences.length >= 24) break;
      }
    }
  }

  return {
    inlierRatio: bestInliers / Math.max(1, qN),
    inliers: bestInliers,
    dx: bestDx,
    dy: bestDy,
    correspondences,
  };
}
