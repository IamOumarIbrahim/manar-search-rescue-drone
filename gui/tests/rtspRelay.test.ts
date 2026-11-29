import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { EvidenceLedger } from "../bridge/evidence/evidenceLedger";
import { createDefaultScope } from "../bridge/scopeGuard";
import { JpegSplitter, RtspRelay, type ViewerSink } from "../bridge/video/rtspRelay";
import { ASSETS_DIR, CORE_DIR } from "./helpers/paths";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DEMO = path.join(ASSETS_DIR, "Videos", "Training videos", "First round", "RGB Partially Concealed Rescuee.mp4");

let relay: RtspRelay | null = null;
let tmp: string | null = null;
afterEach(() => {
  relay?.stop();
  relay = null;
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = null;
});

function viewer(): ViewerSink & { closeNow(): void; bytes(): number } {
  const stream = new PassThrough();
  let total = 0;
  stream.on("data", (c: Buffer) => (total += c.length));
  return Object.assign(stream, {
    writeHead: () => stream,
    closeNow: () => stream.emit("close"),
    bytes: () => total,
  }) as unknown as ViewerSink & { closeNow(): void; bytes(): number };
}

function fakeFfmpeg(script: string): string {
  tmp = mkdtempSync(path.join(os.tmpdir(), "ffmpeg-"));
  const bin = path.join(tmp, "ffmpeg");
  writeFileSync(bin, `#!/bin/sh\n${script}\n`);
  chmodSync(bin, 0o755);
  return bin;
}

describe("JpegSplitter", () => {
  it("emits whole JPEG frames even when they are split across chunks", () => {
    const frames: Buffer[] = [];
    const split = new JpegSplitter((f) => frames.push(f));
    const a = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const b = Buffer.from([0xff, 0xd8, 9, 0xff, 0xd9]);
    const all = Buffer.concat([Buffer.from([7, 7]), a, b]);
    split.push(all.subarray(0, 5));
    split.push(all.subarray(5, 11));
    split.push(all.subarray(11));
    expect(frames.map((f) => [...f])).toEqual([[...a], [...b]]);
  });
});

describe("RtspRelay", () => {
  it("labels a training video as replay, not live", () => {
    relay = new RtspRelay(createDefaultScope(CORE_DIR), new EvidenceLedger());
    relay.selectFile(DEMO, "RGB Partially Concealed Rescuee.mp4");
    expect(relay.state().source).toBe("replay");
    expect(relay.state().label).toMatch(/training video, not live/i);
  });

  it("runs ffmpeg only while someone is watching", async () => {
    relay = new RtspRelay(createDefaultScope(CORE_DIR), new EvidenceLedger(), { idleStopMs: 150 });
    relay.selectFile(DEMO, "RGB Partially Concealed Rescuee.mp4");
    expect(relay.isProcessRunning()).toBe(false);
    const v = viewer();
    relay.attachViewer(v);
    for (let i = 0; i < 60 && !relay.state().hasFrame; i++) await sleep(50);
    expect(relay.state().hasFrame).toBe(true);
    expect(v.bytes()).toBeGreaterThan(1000);
    v.closeNow();
    await sleep(400);
    expect(relay.isProcessRunning()).toBe(false);
  });

  it("falls back from TCP to UDP after two failed RTSP starts", async () => {
    const argsFile = path.join(os.tmpdir(), `ffargs-${process.pid}-${Date.now()}`);
    const bin = fakeFfmpeg(`echo "$@" >> ${argsFile}\nexit 1`);
    relay = new RtspRelay(createDefaultScope(CORE_DIR), new EvidenceLedger(), { ffmpegPath: bin, baseBackoffMs: 30, maxBackoffMs: 60 });
    relay.selectLive("rtsp://192.168.42.1/live");
    relay.attachViewer(viewer());
    for (let i = 0; i < 60 && !(existsSync(argsFile) && readFileSync(argsFile, "utf8").trim().split("\n").length >= 3); i++) await sleep(25);
    const lines = readFileSync(argsFile, "utf8").trim().split("\n");
    rmSync(argsFile, { force: true });
    expect(lines[0]).toMatch(/-rtsp_transport tcp/);
    expect(lines[1]).toMatch(/-rtsp_transport tcp/);
    expect(lines[2]).toMatch(/-rtsp_transport udp/);
  });

  it("restarts a stream that stops delivering frames", async () => {
    const countFile = path.join(os.tmpdir(), `ffcount-${process.pid}-${Date.now()}`);
    const bin = fakeFfmpeg(`echo x >> ${countFile}\nsleep 30`);
    relay = new RtspRelay(createDefaultScope(CORE_DIR), new EvidenceLedger(), { ffmpegPath: bin, stallMs: 150, baseBackoffMs: 20, maxBackoffMs: 40 });
    relay.selectLive("rtsp://192.168.42.1/live");
    relay.attachViewer(viewer());
    await sleep(900);
    const starts = readFileSync(countFile, "utf8").trim().split("\n").length;
    rmSync(countFile, { force: true });
    expect(starts).toBeGreaterThanOrEqual(2);
  });

  it("refuses an RTSP host outside the authorised scope", () => {
    relay = new RtspRelay(createDefaultScope(CORE_DIR), new EvidenceLedger());
    expect(() => relay!.selectLive("rtsp://203.0.113.9/live")).toThrow(/scope/i);
  });
});
