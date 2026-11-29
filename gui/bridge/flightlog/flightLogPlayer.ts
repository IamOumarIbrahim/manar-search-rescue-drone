import type { FlightLogPlaybackState, LinkStatus, Q500Frame } from "../../shared/contracts.js";
import { parseTelemetryCsv } from "./parseTelemetryCsv.js";

const FALLBACK_STEP_MS = 200;

/** Replays an ST10+ Telemetry_*.csv in log time (timestamps x speed); stops at the end. */
export class FlightLogPlayer {
  private frames: Q500Frame[] = [];
  private logTimes: number[] = [];
  private filename: string | null = null;
  private synthetic = false;
  private index = 0;
  private playing = false;
  private speed = 1;
  private stats: FlightLogPlaybackState["stats"] = null;
  private anchorWall = 0;
  private anchorLog = 0;

  load(filename: string, text: string, opts: { synthetic?: boolean } = {}): FlightLogPlaybackState {
    const parsed = parseTelemetryCsv(text);
    this.frames = parsed.frames;
    this.filename = filename;
    this.synthetic = opts.synthetic ?? false;
    this.index = 0;
    this.playing = false;
    this.logTimes = buildLogTimes(parsed.frames, parsed.medianDtMs ?? FALLBACK_STEP_MS);

    const values = (pick: (f: Q500Frame) => number | null) => parsed.frames.map(pick).filter((v): v is number => v !== null);
    const maxOf = (xs: number[]) => (xs.length ? Math.max(...xs) : null);
    const voltages = values((f) => f.voltageV).filter((v) => v > 0);
    this.stats = {
      durationSec: (this.logTimes[this.logTimes.length - 1]! - this.logTimes[0]!) / 1000,
      maxAltitudeM: maxOf(values((f) => f.altitudeM)),
      minVoltageV: voltages.length ? Math.min(...voltages) : null,
      maxSpeedMs: maxOf(values((f) => f.groundSpeedMs)),
      errorRows: parsed.frames.filter((f) => f.errorFlags1 !== null && f.errorFlags1 !== 0).length,
      medianDtMs: parsed.medianDtMs,
      missingColumns: parsed.missing,
    };
    return this.state();
  }

  unload(): void {
    this.frames = [];
    this.logTimes = [];
    this.filename = null;
    this.synthetic = false;
    this.stats = null;
    this.playing = false;
    this.index = 0;
  }

  state(): FlightLogPlaybackState {
    return {
      loaded: this.frames.length > 0,
      filename: this.filename,
      synthetic: this.synthetic,
      totalRows: this.frames.length,
      currentIndex: this.index,
      playing: this.playing,
      speedMultiplier: this.speed,
      stats: this.stats,
    };
  }

  current(): Q500Frame | null {
    return this.frames[this.index] ?? null;
  }

  /** Track up to the current row, skipping rows without a GPS position. */
  trail(limit = 500): Array<{ latitude: number; longitude: number }> {
    const upto = this.frames.slice(0, this.index + 1);
    const step = Math.max(1, Math.ceil(upto.length / limit));
    const out: Array<{ latitude: number; longitude: number }> = [];
    for (let i = 0; i < upto.length; i += step) {
      const f = upto[i]!;
      if (f.latitude !== null && f.longitude !== null && !(f.latitude === 0 && f.longitude === 0)) {
        out.push({ latitude: f.latitude, longitude: f.longitude });
      }
    }
    return out;
  }

  control(action: { playing?: boolean; index?: number; speedMultiplier?: number }, nowMs = Date.now()): FlightLogPlaybackState {
    if (typeof action.speedMultiplier === "number" && Number.isFinite(action.speedMultiplier) && action.speedMultiplier > 0) {
      this.speed = Math.min(10, Math.max(0.25, action.speedMultiplier));
    }
    if (typeof action.index === "number" && Number.isFinite(action.index) && this.frames.length > 0) {
      this.index = Math.max(0, Math.min(this.frames.length - 1, Math.floor(action.index)));
    }
    if (typeof action.playing === "boolean") {
      const atEnd = this.index >= this.frames.length - 1;
      if (action.playing && atEnd) this.index = 0;
      this.playing = action.playing && this.frames.length > 0;
    }
    this.anchorWall = nowMs;
    this.anchorLog = this.logTimes[this.index] ?? 0;
    return this.state();
  }

  tick(nowMs = Date.now()): void {
    if (!this.playing) return;
    const logNow = this.anchorLog + (nowMs - this.anchorWall) * this.speed;
    const last = this.frames.length - 1;
    while (this.index < last && this.logTimes[this.index + 1]! <= logNow) this.index += 1;
    if (this.index >= last) this.playing = false;
  }

  link(nowMs: number): LinkStatus {
    if (this.frames.length === 0) {
      return { source: "none", connected: false, lastUpdateMs: null, stale: false, detail: "No Q500 link: load a FlightLog or connect a sniffer" };
    }
    return {
      source: "replay",
      connected: true,
      lastUpdateMs: nowMs,
      stale: false,
      detail: this.synthetic ? "SYNTHETIC SAMPLE · not a real flight" : `FlightLog replay · ${this.filename}`,
    };
  }
}

function buildLogTimes(frames: Q500Frame[], stepMs: number): number[] {
  const times: number[] = [];
  let previous: number | null = null;
  for (const f of frames) {
    const t: number = f.timeMs ?? (previous === null ? 0 : previous + stepMs);
    const monotonic: number = previous === null ? t : Math.max(previous, t);
    times.push(monotonic);
    previous = monotonic;
  }
  return times;
}
