import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import type { LinkStatus, VideoState } from "../../shared/contracts.js";
import type { EvidenceLedger } from "../evidence/evidenceLedger.js";
import { assertAuthorizedRtspUrl, type ScopeConfig } from "../scopeGuard.js";

/** What an Express Response offers for a multipart MJPEG stream. */
export interface ViewerSink {
  writeHead(status: number, headers: Record<string, string>): unknown;
  write(chunk: string | Buffer): unknown;
  on(event: "close", listener: () => void): unknown;
  writableNeedDrain?: boolean;
}

export type VideoInput = { kind: "rtsp"; url: string } | { kind: "file"; path: string; label: string };

export interface RelayOptions {
  ffmpegPath?: string;
  /** Stop ffmpeg this long after the last viewer leaves. */
  idleStopMs?: number;
  /** Restart ffmpeg when no frame arrived for this long. */
  stallMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
}

const BOUNDARY = "manarframe";
const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);

/** Cuts a stream of concatenated JPEG images (ffmpeg image2pipe) into frames. */
export class JpegSplitter {
  private buffer = Buffer.alloc(0);

  constructor(private readonly onFrame: (frame: Buffer) => void) {}

  push(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.buffer.length > 8 * 1024 * 1024) this.buffer = this.buffer.subarray(this.buffer.length - 1024 * 1024);
    while (true) {
      const start = this.buffer.indexOf(SOI);
      if (start === -1) {
        this.buffer = Buffer.alloc(0);
        return;
      }
      const end = this.buffer.indexOf(EOI, start + 2);
      if (end === -1) {
        if (start > 0) this.buffer = this.buffer.subarray(start);
        return;
      }
      this.onFrame(Buffer.from(this.buffer.subarray(start, end + 2)));
      this.buffer = this.buffer.subarray(end + 2);
    }
  }
}

/**
 * Relays the CGO3 RTSP stream (or a training video) to browsers as MJPEG.
 * ffmpeg runs only while someone watches, restarts with backoff, and falls
 * back from TCP to UDP for RTSP.
 */
export class RtspRelay extends EventEmitter {
  private input: VideoInput | null = null;
  private proc: ChildProcess | null = null;
  private readonly viewers = new Set<ViewerSink>();
  private transport: "tcp" | "udp" = "tcp";
  private failures = 0;
  private spawnedAt = 0;
  private lastFrame: Buffer | null = null;
  private lastFrameAt: number | null = null;
  private frameTimes: number[] = [];
  private error: string | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  private watchdog: NodeJS.Timeout | null = null;
  private liveEvidenceRecorded = false;
  private readonly opts: Required<RelayOptions>;

  constructor(
    private readonly scope: ScopeConfig,
    private readonly ledger: EvidenceLedger,
    options: RelayOptions = {},
  ) {
    super();
    this.opts = {
      ffmpegPath: options.ffmpegPath ?? "ffmpeg",
      idleStopMs: options.idleStopMs ?? 10_000,
      stallMs: options.stallMs ?? 5000,
      baseBackoffMs: options.baseBackoffMs ?? 1000,
      maxBackoffMs: options.maxBackoffMs ?? 10_000,
    };
  }

  selectLive(url: string): void {
    const safe = assertAuthorizedRtspUrl(url, this.scope);
    this.switchInput({ kind: "rtsp", url: safe });
  }

  selectFile(path: string, label: string): void {
    this.switchInput({ kind: "file", path, label });
    if (!existsSync(path)) this.error = `Training video not found: ${label}`;
  }

  selectNone(): void {
    this.switchInput(null);
  }

  getActiveInput(): VideoInput | null {
    return this.input;
  }

  isProcessRunning(): boolean {
    return this.proc !== null;
  }

  snapshot(): Buffer | null {
    return this.lastFrame;
  }

  attachViewer(sink: ViewerSink): void {
    sink.writeHead(200, {
      "Content-Type": `multipart/x-mixed-replace; boundary=${BOUNDARY}`,
      "Cache-Control": "no-store, no-cache, must-revalidate",
      Connection: "close",
    });
    this.viewers.add(sink);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    if (this.lastFrame) this.writeFrame(sink, this.lastFrame);
    sink.on("close", () => {
      this.viewers.delete(sink);
      if (this.viewers.size === 0) {
        this.idleTimer = setTimeout(() => this.stopProcess(), this.opts.idleStopMs);
      }
    });
    this.ensureRunning();
  }

  state(): VideoState {
    const input = this.input;
    return {
      source: input ? (input.kind === "rtsp" ? "live" : "replay") : "none",
      kind: input ? input.kind : "none",
      label: !input ? "No video source" : input.kind === "rtsp" ? `CGO3 live RTSP (${input.url})` : `${input.label} (training video, not live)`,
      fpsEstimate: this.fps(),
      hasFrame: this.lastFrame !== null,
      viewers: this.viewers.size,
      lastFrameAt: this.lastFrameAt,
      error: this.error,
    };
  }

  link(now: number): LinkStatus {
    const s = this.state();
    if (s.source === "none") return { source: "none", connected: false, lastUpdateMs: null, stale: false, detail: "No video source" };
    const fresh = this.lastFrameAt !== null && now - this.lastFrameAt < 2000;
    return {
      source: s.source,
      connected: this.proc !== null && fresh,
      lastUpdateMs: this.lastFrameAt,
      stale: !fresh,
      detail: this.error ?? (s.viewers === 0 ? `${s.label} · idle (no viewers)` : `${s.label} · ${s.fpsEstimate} fps`),
    };
  }

  stop(): void {
    this.input = null;
    this.stopProcess();
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private switchInput(input: VideoInput | null): void {
    this.stopProcess();
    this.input = input;
    this.transport = "tcp";
    this.failures = 0;
    this.lastFrame = null;
    this.lastFrameAt = null;
    this.frameTimes = [];
    this.error = null;
    this.liveEvidenceRecorded = false;
    this.ensureRunning();
  }

  private ensureRunning(): void {
    if (this.proc || this.restartTimer || !this.input || this.viewers.size === 0) return;
    if (this.input.kind === "file" && !existsSync(this.input.path)) return;
    this.spawnFfmpeg(this.input);
  }

  private spawnFfmpeg(input: VideoInput): void {
    const args =
      input.kind === "file"
        ? ["-hide_banner", "-loglevel", "error", "-re", "-stream_loop", "-1", "-i", input.path, "-an", "-vf", "scale=854:-2", "-r", "12", "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "6", "pipe:1"]
        : ["-hide_banner", "-loglevel", "error", "-rtsp_transport", this.transport, "-fflags", "nobuffer", "-flags", "low_delay", "-i", input.url, "-an", "-r", "15", "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "5", "pipe:1"];
    let child: ChildProcess;
    try {
      child = spawn(this.opts.ffmpegPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      this.error = `Could not start ffmpeg: ${err instanceof Error ? err.message : String(err)}`;
      return;
    }
    this.proc = child;
    this.spawnedAt = Date.now();
    let stderrTail = "";
    const splitter = new JpegSplitter((frame) => this.onFrame(frame));
    child.stdout?.on("data", (chunk: Buffer) => splitter.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-400);
    });
    child.on("error", (err) => {
      this.error = `ffmpeg error: ${err.message}`;
    });
    child.on("exit", (code, signal) => {
      if (this.proc !== child) return;
      this.proc = null;
      this.clearWatchdog();
      this.failures += 1;
      const why = stderrTail.trim().split("\n").pop() || `exit ${code ?? signal}`;
      this.error = input.kind === "rtsp" ? `RTSP stream stopped (${why})` : `Video stopped (${why})`;
      if (input.kind === "rtsp" && this.transport === "tcp" && this.failures >= 2) this.transport = "udp";
      this.scheduleRestart();
    });
    this.startWatchdog(child);
  }

  private scheduleRestart(): void {
    if (this.restartTimer || this.viewers.size === 0 || !this.input) return;
    const delay = Math.min(this.opts.baseBackoffMs * 2 ** Math.max(0, this.failures - 1), this.opts.maxBackoffMs);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.ensureRunning();
    }, delay);
  }

  private startWatchdog(child: ChildProcess): void {
    this.clearWatchdog();
    this.watchdog = setInterval(() => {
      if (this.proc !== child) return;
      const since = Math.max(this.lastFrameAt ?? 0, this.spawnedAt);
      if (Date.now() - since > this.opts.stallMs) {
        this.error = `No video frame for ${this.opts.stallMs / 1000} s; restarting ffmpeg`;
        child.kill("SIGKILL");
      }
    }, Math.max(20, Math.floor(this.opts.stallMs / 3)));
  }

  private clearWatchdog(): void {
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
  }

  private onFrame(frame: Buffer): void {
    const now = Date.now();
    this.lastFrame = frame;
    this.lastFrameAt = now;
    this.failures = 0;
    this.error = null;
    this.frameTimes.push(now);
    if (this.frameTimes.length > 30) this.frameTimes.shift();
    if (this.input?.kind === "rtsp" && !this.liveEvidenceRecorded) {
      this.liveEvidenceRecorded = true;
      this.ledger.record({
        source_type: "cgo3_rtsp",
        epistemic_class: "observation",
        summary: `Receiving video frames from ${this.input.url} over ${this.transport.toUpperCase()}`,
        raw_payload: { url: this.input.url, transport: this.transport, firstFrameBytes: frame.length },
        limitations: [],
        repro_command: `ffplay -rtsp_transport ${this.transport} "${this.input.url}"`,
      });
    }
    for (const viewer of this.viewers) this.writeFrame(viewer, frame);
    this.emit("frame", frame);
  }

  private writeFrame(viewer: ViewerSink, frame: Buffer): void {
    if (viewer.writableNeedDrain) return; // slow client: drop frames instead of buffering
    try {
      viewer.write(`--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`);
      viewer.write(frame);
      viewer.write("\r\n");
    } catch {
      this.viewers.delete(viewer);
    }
  }

  private fps(): number {
    if (this.frameTimes.length < 2) return 0;
    const span = (this.frameTimes[this.frameTimes.length - 1]! - this.frameTimes[0]!) / 1000;
    return span > 0 ? Math.round((this.frameTimes.length - 1) / span) : 0;
  }

  private stopProcess(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.clearWatchdog();
    const child = this.proc;
    this.proc = null;
    child?.kill("SIGTERM");
  }
}
