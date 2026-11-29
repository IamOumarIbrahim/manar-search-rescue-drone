import { describe, expect, it } from "vitest";
import { decodeYolo, iou, letterboxFor } from "../bridge/detector/yoloPost";

const N = 8400;
const ROWS = 84;

function tensor(anchors: Array<{ i: number; cx: number; cy: number; w: number; h: number; cls: number; score: number }>): Float32Array {
  const out = new Float32Array(ROWS * N);
  for (const a of anchors) {
    out[0 * N + a.i] = a.cx;
    out[1 * N + a.i] = a.cy;
    out[2 * N + a.i] = a.w;
    out[3 * N + a.i] = a.h;
    out[(4 + a.cls) * N + a.i] = a.score;
  }
  return out;
}

describe("letterboxFor", () => {
  it("fits a 854x480 frame into 640x640 with bars top and bottom", () => {
    const lb = letterboxFor(854, 480);
    expect(lb.scale).toBeCloseTo(640 / 854, 6);
    expect(lb.contentWidth).toBe(640);
    expect(lb.contentHeight).toBe(360);
    expect(lb.padX).toBe(0);
    expect(lb.padY).toBe(140);
  });
});

describe("decodeYolo", () => {
  const lb = letterboxFor(854, 480);
  const out = tensor([
    { i: 10, cx: 320, cy: 320, w: 64, h: 128, cls: 0, score: 0.9 },
    { i: 11, cx: 324, cy: 322, w: 64, h: 128, cls: 0, score: 0.8 }, // overlaps anchor 10: suppressed
    { i: 12, cx: 100, cy: 200, w: 20, h: 40, cls: 0, score: 0.6 },
    { i: 13, cx: 500, cy: 300, w: 30, h: 30, cls: 0, score: 0.4 }, // below 0.50
    { i: 14, cx: 50, cy: 300, w: 30, h: 30, cls: 1, score: 0.95 }, // not a person
  ]);

  it("keeps people above 0.50, applies NMS at 0.45 and sorts by score", () => {
    const boxes = decodeYolo(out, [1, ROWS, N], lb);
    expect(boxes.map((b) => b.score)).toEqual([expect.closeTo(0.9, 5), expect.closeTo(0.6, 5)]);
  });

  it("maps boxes back to normalised coordinates of the original frame", () => {
    const [top] = decodeYolo(out, [1, ROWS, N], lb);
    // x: (320-32)/640 = 0.45; y: (320-64-140)/360 = 0.32222; w: 64/640 = 0.1; h: 128/360 = 0.35556
    expect(top!.x).toBeCloseTo(0.45, 4);
    expect(top!.y).toBeCloseTo(0.32222, 4);
    expect(top!.w).toBeCloseTo(0.1, 4);
    expect(top!.h).toBeCloseTo(0.35556, 4);
  });

  it("also reads the transposed [1, 8400, 84] layout", () => {
    const transposed = new Float32Array(ROWS * N);
    for (let r = 0; r < ROWS; r++) for (let i = 0; i < N; i++) transposed[i * ROWS + r] = out[r * N + i]!;
    expect(decodeYolo(transposed, [1, N, ROWS], lb)).toHaveLength(2);
  });
});

describe("iou", () => {
  it("is 1 for the same box, 0 for disjoint boxes and 1/7 for half-overlapping ones", () => {
    const a = { x: 0, y: 0, w: 0.2, h: 0.2 };
    expect(iou(a, a)).toBeCloseTo(1, 6);
    expect(iou(a, { x: 0.5, y: 0.5, w: 0.1, h: 0.1 })).toBe(0);
    expect(iou(a, { x: 0.1, y: 0.1, w: 0.2, h: 0.2 })).toBeCloseTo(1 / 7, 6);
  });
});
