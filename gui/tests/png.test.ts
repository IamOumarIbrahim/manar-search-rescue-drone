import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { cropRgb, encodePng, letterboxSnapshot } from "../bridge/detector/png";

describe("encodePng", () => {
  it("writes a valid 8-bit RGB PNG", () => {
    const rgb = Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9]); // 2 x 2
    const png = encodePng(rgb, 2, 2);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.subarray(12, 16).toString("ascii")).toBe("IHDR");
    expect(png.readUInt32BE(16)).toBe(2);
    expect(png.readUInt32BE(20)).toBe(2);
    expect([png[24], png[25]]).toEqual([8, 2]); // bit depth 8, colour type RGB
    // IEND with its well-known CRC closes every PNG.
    expect([...png.subarray(-12)]).toEqual([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
    const idatLen = png.readUInt32BE(33);
    expect(png.subarray(37, 41).toString("ascii")).toBe("IDAT");
    const raw = inflateSync(png.subarray(41, 41 + idatLen));
    expect([...raw]).toEqual([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 9, 9, 9]);
  });

  it("refuses a buffer that does not match the size", () => {
    expect(() => encodePng(new Uint8Array(5), 2, 2)).toThrow(/size/);
  });
});

describe("cropRgb", () => {
  it("copies one rectangle out of a packed RGB image", () => {
    // 3 x 2 image; pixel value = index
    const rgb = Uint8Array.from(Array.from({ length: 6 }, (_, i) => [i, i, i]).flat());
    expect([...cropRgb(rgb, 3, 1, 0, 2, 2)]).toEqual([1, 1, 1, 2, 2, 2, 4, 4, 4, 5, 5, 5]);
  });
});

describe("letterboxSnapshot", () => {
  it("keeps only the picture, without the letterbox padding", () => {
    const size = 8;
    const frame = new Uint8Array(size * size * 3).fill(114); // padding grey
    for (let y = 2; y < 6; y++) for (let x = 0; x < 8; x++) frame.fill(200, (y * size + x) * 3, (y * size + x) * 3 + 3);
    const png = letterboxSnapshot(frame, { size, scale: 1, contentWidth: 8, contentHeight: 4, padX: 0, padY: 2 });
    expect(png).not.toBeNull();
    expect(png!.readUInt32BE(16)).toBe(8);
    expect(png!.readUInt32BE(20)).toBe(4);
    const raw = inflateSync(png!.subarray(41, 41 + png!.readUInt32BE(33)));
    expect(raw.filter((_, i) => i % 25 !== 0).every((b) => b === 200)).toBe(true);
  });

  it("returns null for a letterbox that does not fit the frame", () => {
    expect(letterboxSnapshot(new Uint8Array(8 * 8 * 3), { size: 8, scale: 1, contentWidth: 9, contentHeight: 4, padX: 0, padY: 2 })).toBeNull();
  });
});
