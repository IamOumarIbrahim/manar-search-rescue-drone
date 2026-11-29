import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import os from "node:os";
import { Worker } from "node:worker_threads";
import type { CandidateDetection, DetectorState } from "../../shared/contracts.js";
import type { EvidenceLedger } from "../evidence/evidenceLedger.js";
import type { RtspRelay, VideoInput } from "../video/rtspRelay.js";
import { newCandidateId, type AircraftPosition, type DetectionStore } from "./detectionStore.js";
import { letterboxSnapshot } from "./png.js";
import { iou, letterboxFilter, letterboxFor, type Box, type Letterbox } from "./yoloPost.js";

export interface DetectorOptions {
  modelPath: string;
  enabled?: boolean;
  ffmpegPath?: string;
  ffprobePath?: string;
  fps?: number;
  threads?: number;
  dedupeWindowMs?: number;
  dedupeIou?: number;
  maxPending?: number;
}

export interface DetectorDeps {
  video: RtspRelay;
  detections: DetectionStore;
  ledger: EvidenceLedger;
  position: () => AircraftPosition | null;
  log: (level: "INFO" | "WARN" | "CRITICAL", message: string) => void;
}

const SIZE = 640;
const FRAME_BYTES = SIZE * SIZE * 3;

/**
 * Runs YOLO11n on the active video source (live CGO3 or a training video) and
 * raises candidates for operator review. It never confirms anything itself.
 */
export class DetectorService extends EventEmitter {
  private enabled: boolean;
  private worker: Worker | null = null;
  private modelReady = false;
  private ffmpeg: ChildProcess | null = null;
  private inputKey: string | null = null;
  private input: VideoInput | null = null;
  private letterbox: Letterbox | null = null;
  private pending = Buffer.alloc(0);
  /** Copy of the frame the worker is scoring (single-flight), kept for the candidate snapshot. */
  private inFlight: Buffer | null = null;
  private busy = false;
  private jobId = 0;
  private framesProcessed = 0;
  private framesDropped = 0;
  private lastInferenceMs: number | null = null;
  private error: string | null = null;
  private starting = false;
  private failures = 0;
  private nextAttemptAt = 0;
  private readonly opts: Required<Omit<DetectorOptions, "enabled">>;

  constructor(
    private readonly deps: DetectorDeps,
    options: DetectorOptions,
  ) {
    super();
    this.enabled = options.enabled ?? true;
    this.opts = {
      modelPath: options.modelPath,
      ffmpegPath: options.ffmpegPath ?? "ffmpeg",
      ffprobePath: options.ffprobePath ?? "ffprobe",
      fps: options.fps ?? 2,
      threads: options.threads ?? Math.max(1, Math.min(4, os.cpus().length - 1)),
      dedupeWindowMs: options.dedupeWindowMs ?? 10_000,
      dedupeIou: options.dedupeIou ?? 0.3,
      maxPending: options.maxPending ?? 5,
    };
  }

  state(): DetectorState {
    return {
      enabled: this.enabled,
      running: this.ffmpeg !== null,
      modelReady: this.modelReady,
      framesProcessed: this.framesProcessed,
      framesDropped: this.framesDropped,
      lastInferenceMs: this.lastInferenceMs === null ? null : Math.round(this.lastInferenceMs),
      error: this.error,
      input: this.inputKey,
    };
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) {
      this.stopPipeline();
      this.inputKey = null;
      this.input = null;
    }
    this.sync();
  }

  /** Follows the video relay's active input; call on every bridge tick. Never blocks. */
  sync(): void {
    const input = this.enabled ? this.deps.video.getActiveInput() : null;
    const key = input ? (input.kind === "rtsp" ? input.url : input.path) : null;
    if (key !== this.inputKey) {
      this.stopPipeline();
      this.inputKey = key;
      this.input = input;
      this.failures = 0;
      this.nextAttemptAt = 0;
      this.error = null;
    }
    if (!input || !key || this.ffmpeg || this.starting || Date.now() < this.nextAttemptAt) return;
    if (!existsSync(this.opts.modelPath)) {
      this.error = `YOLO11n model not found at ${this.opts.modelPath}`;
      this.nextAttemptAt = Date.now() + 30_000;
      return;
    }
    this.ensureWorker();
    void this.startPipeline(input, key);
  }

  /** Stops ffmpeg and releases the model before ending the worker thread. */
  async stop(): Promise<void> {
    this.stopPipeline();
    this.inputKey = null;
    this.input = null;
    const worker = this.worker;
    this.worker = null;
    this.modelReady = false;
    if (!worker) return;
    const exited = new Promise<void>((resolve) => worker.once("exit", () => resolve()));
    worker.postMessage({ type: "dispose" });
    const timeout = new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), 3000));
    if ((await Promise.race([exited, timeout])) === "timeout") await worker.terminate();
  }

  /** Synchronous part of shutdown for process 'exit' handlers: only kills ffmpeg. */
  killNow(): void {
    this.stopPipeline();
  }

  private ensureWorker(): void {
    if (this.worker) return;
    const worker = new Worker(new URL("./yoloWorker.ts", import.meta.url), {
      workerData: { modelPath: this.opts.modelPath, threads: this.opts.threads },
      execArgv: ["--import", "tsx"],
    });
    worker.on("message", (msg: { type: string; boxes?: Box[]; ms?: number; error?: string }) => {
      if (msg.type === "ready") {
        this.modelReady = true;
        this.error = null;
      } else if (msg.type === "result") {
        this.busy = false;
        this.framesProcessed += 1;
        this.lastInferenceMs = msg.ms ?? null;
        this.onBoxes(msg.boxes ?? []);
      } else if (msg.type === "error" || msg.type === "fatal") {
        this.busy = false;
        this.error = `YOLO11n: ${msg.error}`;
      }
    });
    worker.on("error", (err) => {
      this.error = `YOLO11n worker failed: ${err.message}`;
      this.worker = null;
      this.modelReady = false;
      this.busy = false;
    });
    this.worker = worker;
  }

  private async startPipeline(input: VideoInput, key: string): Promise<void> {
    this.starting = true;
    try {
      const target = input.kind === "rtsp" ? input.url : input.path;
      const dims = await this.probe(input, target);
      if (this.inputKey !== key || !this.enabled) return; // the source changed while probing
      if (!dims) {
        this.fail(`Could not read the video size of ${target}`);
        return;
      }
      this.letterbox = letterboxFor(dims.width, dims.height, SIZE);
      const filter = `fps=${this.opts.fps},${letterboxFilter(SIZE)}`;
      const args =
        input.kind === "file"
          ? ["-hide_banner", "-loglevel", "error", "-re", "-stream_loop", "-1", "-i", target, "-an", "-vf", filter, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]
          : ["-hide_banner", "-loglevel", "error", "-rtsp_transport", "tcp", "-i", target, "-an", "-vf", filter, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"];
      const child = spawn(this.opts.ffmpegPath, args, { stdio: ["ignore", "pipe", "ignore"] });
      this.ffmpeg = child;
      this.pending = Buffer.alloc(0);
      child.stdout?.on("data", (chunk: Buffer) => this.onRaw(chunk));
      child.on("error", (err) => {
        if (this.ffmpeg !== child) return;
        this.ffmpeg = null;
        this.fail(`Detector ffmpeg failed: ${err.message}`);
      });
      child.on("exit", () => {
        if (this.ffmpeg !== child) return;
        this.ffmpeg = null;
        this.fail("Detector video stopped; retrying");
      });
    } finally {
      this.starting = false;
    }
  }

  /** Exponential backoff (1 s up to 15 s) after a failed start or a stopped stream. */
  private fail(message: string): void {
    this.error = message;
    this.failures += 1;
    this.nextAttemptAt = Date.now() + Math.min(1000 * 2 ** (this.failures - 1), 15_000);
  }

  private probe(input: VideoInput, target: string): Promise<{ width: number; height: number } | null> {
    const args = [...(input.kind === "rtsp" ? ["-rtsp_transport", "tcp"] : []), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", target];
    return new Promise((resolve) => {
      let out = "";
      const child = spawn(this.opts.ffprobePath, args, { stdio: ["ignore", "pipe", "ignore"] });
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve(null);
      }, 8000);
      child.stdout?.on("data", (c: Buffer) => (out += c.toString()));
      child.on("error", () => {
        clearTimeout(timer);
        resolve(null);
      });
      child.on("exit", () => {
        clearTimeout(timer);
        const m = /^(\d+),(\d+)/.exec(out.trim());
        resolve(m ? { width: Number(m[1]), height: Number(m[2]) } : null);
      });
    });
  }

  private onRaw(chunk: Buffer): void {
    if (this.failures > 0) {
      this.failures = 0;
      this.error = null;
    }
    this.pending = Buffer.concat([this.pending, chunk]);
    while (this.pending.length >= FRAME_BYTES) {
      const frame = this.pending.subarray(0, FRAME_BYTES);
      this.pending = this.pending.subarray(FRAME_BYTES);
      if (!this.worker || !this.modelReady || this.busy || !this.letterbox) {
        this.framesDropped += 1;
        continue;
      }
      this.busy = true;
      this.inFlight = Buffer.from(frame);
      const copy = new Uint8Array(frame); // own buffer, transferable
      this.worker.postMessage({ id: ++this.jobId, frame: copy, letterbox: this.letterbox }, [copy.buffer]);
    }
  }

  private onBoxes(boxes: Box[]): void {
    const input = this.input;
    if (!input || boxes.length === 0) return;
    const now = Date.now();
    const label = this.deps.video.state().label;
    // The exact frame the model scored, so the box lines up with what the operator reviews.
    let snapshot: Buffer | null | undefined;
    for (const box of boxes) {
      const pending = this.deps.detections.pending();
      if (pending.length >= this.opts.maxPending) return;
      const duplicate = pending.some(
        (c) => c.detector === "YOLO11N" && c.bbox && c.sourceLabel === label && now - Date.parse(c.createdAt) < this.opts.dedupeWindowMs && iou(c.bbox, box) > this.opts.dedupeIou,
      );
      if (duplicate) continue;
      const position = this.deps.position();
      const candidate: CandidateDetection = {
        id: newCandidateId(),
        createdAt: new Date(now).toISOString(),
        detector: "YOLO11N",
        confidence: Math.round(box.score * 1000) / 1000,
        bbox: { x: box.x, y: box.y, w: box.w, h: box.h },
        frameSource: input.kind === "rtsp" ? "live" : "replay",
        sourceLabel: label,
        position: position ? { latitude: position.latitude, longitude: position.longitude, basis: "aircraft_position_at_detection", source: position.source } : null,
        sensorSupport: { rgb: null, thermal: null, fmcw: null, acoustic: null, passiveRf: null },
        status: "pending_review",
        reviewedAt: null,
        snapshotUrl: null,
      };
      if (snapshot === undefined) snapshot = this.inFlight && this.letterbox ? letterboxSnapshot(this.inFlight, this.letterbox) : null;
      this.deps.detections.add(candidate, snapshot ?? this.deps.video.snapshot());
      this.deps.ledger.record({
        source_type: "detector",
        epistemic_class: "inference",
        summary: `YOLO11n person ${Math.round(box.score * 100)}% on ${label}`,
        raw_payload: { candidateId: candidate.id, box, inferenceMs: this.lastInferenceMs },
        limitations: [
          input.kind === "rtsp" ? "Model output on the live CGO3 stream; the operator must confirm." : "Model output on a training video, not this flight.",
          "The position is the aircraft's when the frame was processed, not the person's.",
        ],
      });
      this.deps.log("WARN", `YOLO11n raised candidate ${candidate.id} (${Math.round(box.score * 100)}%) on ${label}`);
    }
  }

  private stopPipeline(): void {
    const child = this.ffmpeg;
    this.ffmpeg = null;
    child?.kill("SIGTERM");
    this.pending = Buffer.alloc(0);
    this.busy = false;
  }
}
