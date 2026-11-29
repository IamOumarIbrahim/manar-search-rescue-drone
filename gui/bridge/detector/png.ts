import { deflateSync } from "node:zlib";
import type { Letterbox } from "./yoloPost.js";

// Minimal PNG writer for detector snapshots: the operator reviews the exact
// frame YOLO11n scored, so no second decoder or encoder process is needed.

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** 8-bit RGB PNG; every row uses filter 0 and zlib does the compression. */
export function encodePng(rgb: Uint8Array, width: number, height: number): Buffer {
  const stride = width * 3;
  if (rgb.length !== stride * height) throw new Error(`RGB buffer size ${rgb.length} does not match the image size ${width}x${height}.`);
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) raw.set(rgb.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB
  return Buffer.concat([SIGNATURE, chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** Copies a w x h rectangle at (x, y) out of a packed RGB image `width` pixels wide. */
export function cropRgb(rgb: Uint8Array, width: number, x: number, y: number, w: number, h: number): Buffer {
  const out = Buffer.alloc(w * h * 3);
  for (let row = 0; row < h; row++) {
    const start = ((y + row) * width + x) * 3;
    out.set(rgb.subarray(start, start + w * 3), row * w * 3);
  }
  return out;
}

/**
 * The picture part of a letterboxed detector frame as PNG. Candidate boxes are
 * normalised to this area, so they line up with the snapshot. Null if the
 * letterbox does not fit the frame.
 */
export function letterboxSnapshot(frame: Uint8Array, lb: Letterbox): Buffer | null {
  const x = Math.round(lb.padX);
  const y = Math.round(lb.padY);
  const w = Math.round(lb.contentWidth);
  const h = Math.round(lb.contentHeight);
  if (w <= 0 || h <= 0 || x < 0 || y < 0 || x + w > lb.size || y + h > lb.size || frame.length < lb.size * lb.size * 3) return null;
  return encodePng(cropRgb(frame, lb.size, x, y, w, h), w, h);
}
