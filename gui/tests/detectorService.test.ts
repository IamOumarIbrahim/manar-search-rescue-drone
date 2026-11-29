import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DetectionStore } from "../bridge/detector/detectionStore";
import { DetectorService } from "../bridge/detector/detectorService";
import { EvidenceLedger } from "../bridge/evidence/evidenceLedger";
import { createDefaultScope } from "../bridge/scopeGuard";
import { RtspRelay } from "../bridge/video/rtspRelay";
import { ASSETS_DIR, CORE_DIR, REPO_ROOT } from "./helpers/paths";

const MODEL = path.join(REPO_ROOT, "perception", "vision", "models", "yolo11n.onnx");
const DEMO = path.join(ASSETS_DIR, "Videos", "Training videos", "First round", "RGB No Target.mp4");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let tmp: string;
let detector: DetectorService | null = null;
afterEach(async () => {
  await detector?.stop();
  detector = null;
  rmSync(tmp, { recursive: true, force: true });
});

function script(name: string, body: string): string {
  const file = path.join(tmp, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

function makeDetector(ffprobe: string, ffmpeg: string): DetectorService {
  const ledger = new EvidenceLedger();
  const video = new RtspRelay(createDefaultScope(CORE_DIR), ledger);
  video.selectFile(DEMO, "RGB No Target.mp4");
  return new DetectorService({ video, detections: new DetectionStore(), ledger, position: () => null, log: () => undefined }, { modelPath: MODEL, ffprobePath: ffprobe, ffmpegPath: ffmpeg });
}

describe("DetectorService", () => {
  it("probes the video size without blocking the bridge event loop", () => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "det-"));
    detector = makeDetector(script("ffprobe", "sleep 1\necho 854,480"), script("ffmpeg", "sleep 30"));
    const t0 = Date.now();
    detector.sync();
    expect(Date.now() - t0).toBeLessThan(200);
  });

  it("backs off instead of restarting a failing ffmpeg on every tick", async () => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "det-"));
    const starts = path.join(tmp, "starts");
    detector = makeDetector(script("ffprobe", "echo 854,480"), script("ffmpeg", `echo x >> ${starts}\nexit 1`));
    for (let i = 0; i < 24; i++) {
      detector.sync();
      await sleep(50);
    }
    const count = existsSync(starts) ? readFileSync(starts, "utf8").trim().split("\n").length : 0;
    expect(count).toBeGreaterThanOrEqual(1);
    expect(count).toBeLessThanOrEqual(3);
  });
});
