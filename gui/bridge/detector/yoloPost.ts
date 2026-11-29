/** Where a source frame sits inside the 640x640 model input (ffmpeg scale + pad, centred). */
export interface Letterbox {
  size: number;
  scale: number;
  contentWidth: number;
  contentHeight: number;
  padX: number;
  padY: number;
}

/** A box in normalised (0..1) coordinates of the original frame. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

export interface DecodeOptions {
  scoreThreshold: number;
  iouThreshold: number;
  classIndex: number;
}

/** Thresholds from perception/vision/README.md: confidence 0.50, NMS 0.45, class 0 (person). */
export const PERCEPTION_DEFAULTS: DecodeOptions = { scoreThreshold: 0.5, iouThreshold: 0.45, classIndex: 0 };

export function letterboxFor(srcWidth: number, srcHeight: number, size = 640): Letterbox {
  const scale = Math.min(size / srcWidth, size / srcHeight);
  const contentWidth = Math.round(srcWidth * scale);
  const contentHeight = Math.round(srcHeight * scale);
  return { size, scale, contentWidth, contentHeight, padX: Math.floor((size - contentWidth) / 2), padY: Math.floor((size - contentHeight) / 2) };
}

/** The ffmpeg filter that produces exactly this letterbox. */
export function letterboxFilter(size = 640): string {
  return `scale=${size}:${size}:force_original_aspect_ratio=decrease,pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2`;
}

export function iou(a: Pick<Box, "x" | "y" | "w" | "h">, b: Pick<Box, "x" | "y" | "w" | "h">): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const inter = ix * iy;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Decodes a YOLO11 detection head ([1, 84, N] or [1, N, 84]: cx, cy, w, h,
 * then 80 class scores, in model-input pixels) into boxes for one class.
 */
export function decodeYolo(output: Float32Array, dims: readonly number[], lb: Letterbox, opts: DecodeOptions = PERCEPTION_DEFAULTS): Box[] {
  const channelsFirst = dims[1] === 84 || (dims[1] !== undefined && dims[2] !== undefined && dims[1] < dims[2]);
  const rows = channelsFirst ? dims[1]! : dims[2]!;
  const anchors = channelsFirst ? dims[2]! : dims[1]!;
  const at = (row: number, i: number) => (channelsFirst ? output[row * anchors + i]! : output[i * rows + row]!);

  const candidates: Box[] = [];
  for (let i = 0; i < anchors; i++) {
    const score = at(4 + opts.classIndex, i);
    if (score < opts.scoreThreshold) continue;
    const cx = at(0, i);
    const cy = at(1, i);
    const w = at(2, i);
    const h = at(3, i);
    const x0 = clamp01((cx - w / 2 - lb.padX) / lb.contentWidth);
    const y0 = clamp01((cy - h / 2 - lb.padY) / lb.contentHeight);
    const x1 = clamp01((cx + w / 2 - lb.padX) / lb.contentWidth);
    const y1 = clamp01((cy + h / 2 - lb.padY) / lb.contentHeight);
    if (x1 > x0 && y1 > y0) candidates.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, score });
  }

  candidates.sort((a, b) => b.score - a.score);
  const kept: Box[] = [];
  for (const box of candidates) {
    if (kept.every((k) => iou(k, box) <= opts.iouThreshold)) kept.push(box);
  }
  return kept;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
