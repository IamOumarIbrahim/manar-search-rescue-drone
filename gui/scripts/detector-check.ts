// Runs the real detector on one training video for N seconds and prints the candidates it raised.
// Usage: npx tsx scripts/detector-check.ts "<relative video path>" <seconds>
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DetectionStore } from "../bridge/detector/detectionStore.js";
import { DetectorService } from "../bridge/detector/detectorService.js";
import { EvidenceLedger } from "../bridge/evidence/evidenceLedger.js";
import { createDefaultScope } from "../bridge/scopeGuard.js";
import { resolveRepoRoot } from "../bridge/repoRoot.js";
import { RtspRelay } from "../bridge/video/rtspRelay.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = resolveRepoRoot(path.resolve(here, ".."));
const [videoRel = "First round/RGB Partially Concealed Rescuee.mp4", seconds = "20"] = process.argv.slice(2);
const ledger = new EvidenceLedger();
const video = new RtspRelay(createDefaultScope(path.join(repo, "core")), ledger);
video.selectFile(path.join(repo, "assets", "Videos", "Training videos", videoRel), path.basename(videoRel));
const detections = new DetectionStore();
const detector = new DetectorService(
  { video, detections, ledger, position: () => null, log: (_l, m) => console.log(m) },
  { modelPath: path.join(repo, "perception", "vision", "models", "yolo11n.onnx"), maxPending: 50, dedupeWindowMs: 0 },
);
const timer = setInterval(() => detector.sync(), 250);
setTimeout(async () => {
  clearInterval(timer);
  const s = detector.state();
  console.log(JSON.stringify({ video: videoRel, frames: s.framesProcessed, dropped: s.framesDropped, lastInferenceMs: s.lastInferenceMs, error: s.error, candidates: detections.all().length, maxScore: Math.max(0, ...detections.all().map((c) => c.confidence ?? 0)) }));
  await detector.stop();
  video.stop();
  process.exit(0);
}, Number(seconds) * 1000);
