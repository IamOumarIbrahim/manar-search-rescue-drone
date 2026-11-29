import { EventEmitter } from "node:events";
import {
  CGO3_RVAL_CODES,
  Q500_HARDWARE_PROFILE,
  type Cgo3Status,
  type LinkStatus,
} from "../../shared/contracts.js";
import type { CgiCallPayload, EvidenceLedger } from "../evidence/evidenceLedger.js";
import { assertAuthorizedCgo3Host, type ScopeConfig } from "../scopeGuard.js";
import { CgiQueue } from "./cgiQueue.js";
import { Cgo3Simulator } from "./cgo3Simulator.js";
import { parseCgo3Response } from "./parseCgo3Response.js";

export interface Cgo3CommandResult {
  ok: boolean;
  simulated: boolean;
  cmd: string;
  url: string;
  httpStatus: number | null;
  latencyMs: number;
  rval: number | null;
  rvalName: string | null;
  raw: unknown;
  evidenceId: string;
  error: string | null;
}

export interface Cgo3ClientOptions {
  /** Per-request timeout (ms). */
  timeoutMs?: number;
  /** Heartbeat period in live mode (ms); 0 disables it. */
  heartbeatMs?: number;
  /** Heartbeat backoff ceiling after failures (ms). */
  maxHeartbeatMs?: number;
  /** Missed heartbeats before the camera is shown as disconnected. */
  failuresBeforeDisconnect?: number;
  whiteBalanceCommand?: WhiteBalanceCommand;
}

/** Thrown before any request is sent; status is the HTTP code the route should answer with. */
export class Cgo3Guard extends Error {
  constructor(
    message: string,
    readonly status: 400 | 409,
  ) {
    super(message);
    this.name = "Cgo3Guard";
  }
}

export type WhiteBalanceCommand = "SET_WHITEBALANCE_MODE" | "SET_WHITEBLANCE_MODE";

const COMMAND_NAME = /^[A-Z_]{3,40}$/;
const PARAM_KEY = /^[A-Za-z_]{1,32}$/;
const CONFIRMATIONS: Record<string, string> = { FORMAT_CARD: "FORMAT", RESET_DEFAULT: "RESET" };
const LIVE_STALE_MS = 6000;

export class Cgo3Client extends EventEmitter {
  private host: string = Q500_HARDWARE_PROFILE.cgo3DefaultIp;
  private simulated = true;
  private readonly st: Cgo3Status;
  private readonly queue: CgiQueue;
  private readonly sim = new Cgo3Simulator();
  private readonly opts: Required<Omit<Cgo3ClientOptions, "whiteBalanceCommand">>;
  private hbTimer: NodeJS.Timeout | null = null;
  private hbRunning = false;
  private hbFailures = 0;
  private hbInterval: number;
  private lastOkAt: number | null = null;
  private recordStartedAt: number | null = null;

  constructor(
    private readonly scope: ScopeConfig,
    private readonly ledger: EvidenceLedger,
    options: Cgo3ClientOptions = {},
  ) {
    super();
    this.opts = {
      timeoutMs: options.timeoutMs ?? 2500,
      heartbeatMs: options.heartbeatMs ?? 2000,
      maxHeartbeatMs: options.maxHeartbeatMs ?? 10_000,
      failuresBeforeDisconnect: options.failuresBeforeDisconnect ?? 3,
    };
    this.hbInterval = this.opts.heartbeatMs;
    this.queue = new CgiQueue(this.opts.timeoutMs);
    this.st = {
      connected: false,
      simulated: true,
      host: this.host,
      rtspUrl: `rtsp://${this.host}/live`,
      model: null,
      fwVersion: null,
      camMode: "unknown",
      rawCamMode: null,
      recording: false,
      recordTimeSec: null,
      videoMode: null,
      photoFormat: null,
      iqType: null,
      whiteBalance: null,
      exposureValue: null,
      isoValue: null,
      shutterTime: null,
      aeEnable: null,
      audioEnabled: null,
      sharpness: null,
      sdFree: null,
      sdTotal: null,
      lastRval: null,
      lastCommand: null,
      lastError: null,
      lastUpdatedAt: null,
      whiteBalanceCommand: options.whiteBalanceCommand ?? "SET_WHITEBALANCE_MODE",
    };
  }

  setMode(opts: { simulated: boolean; host?: string }): Cgo3Status {
    if (opts.host !== undefined) {
      const cleaned = assertAuthorizedCgo3Host(opts.host, this.scope);
      this.host = cleaned;
      this.st.host = cleaned;
      this.st.rtspUrl = `rtsp://${cleaned.split(":")[0]}/live`;
    }
    this.stopHeartbeat();
    this.simulated = opts.simulated;
    this.st.simulated = opts.simulated;
    this.st.connected = false;
    this.st.lastError = null;
    this.lastOkAt = null;
    this.hbFailures = 0;
    if (!opts.simulated && this.opts.heartbeatMs > 0) this.startHeartbeat();
    this.emit("change");
    return this.status();
  }

  status(): Cgo3Status {
    const status = { ...this.st };
    if (status.recording && this.recordStartedAt !== null && status.recordTimeSec === null) {
      status.recordTimeSec = Math.floor((Date.now() - this.recordStartedAt) / 1000);
    }
    return status;
  }

  link(now: number): LinkStatus {
    if (this.simulated) {
      return { source: "sim", connected: true, lastUpdateMs: null, stale: false, detail: "CGO3 SIMULATOR, not the camera" };
    }
    const stale = this.lastOkAt === null || now - this.lastOkAt > LIVE_STALE_MS;
    return {
      source: "live",
      connected: this.st.connected,
      lastUpdateMs: this.lastOkAt,
      stale,
      detail: this.st.connected ? `CGO3 LIVE ${this.host}` : `CGO3 unreachable at ${this.host}`,
    };
  }

  setWhiteBalanceCommand(name: WhiteBalanceCommand): void {
    if (name !== "SET_WHITEBALANCE_MODE" && name !== "SET_WHITEBLANCE_MODE") {
      throw new Cgo3Guard(`Unknown white balance command ${String(name)}`, 400);
    }
    this.st.whiteBalanceCommand = name;
    this.emit("change");
  }

  setWhiteBalance(mode: number): Promise<Cgo3CommandResult> {
    return this.execute(this.st.whiteBalanceCommand, { mode });
  }

  async execute(
    cmdInput: string,
    params: Record<string, string | number | boolean> = {},
    opts: { confirm?: string } = {},
  ): Promise<Cgo3CommandResult> {
    const cmd = cmdInput.trim();
    if (!COMMAND_NAME.test(cmd)) throw new Cgo3Guard(`'${cmdInput.slice(0, 60)}' is not a CGI command name (A-Z and _ only).`, 400);
    const required = CONFIRMATIONS[cmd];
    if (required && opts.confirm !== required) {
      throw new Cgo3Guard(`${cmd} is destructive. Type ${required} to confirm.`, 409);
    }
    const query: Record<string, string> = {};
    for (const [rawKey, rawValue] of Object.entries(params)) {
      if (!PARAM_KEY.test(rawKey)) throw new Cgo3Guard(`Parameter name '${rawKey.slice(0, 40)}' is not allowed.`, 400);
      const value = String(rawValue);
      if (value.length > 64) throw new Cgo3Guard(`Parameter '${rawKey}' is too long.`, 400);
      // The firmware really expects the misspelled key (racerxdl/CGO Docs/commands.md).
      query[cmd === "SET_VIDEO_MODE" && rawKey === "video_mode" ? "vidoe_mode" : rawKey] = value;
    }
    const search = new URLSearchParams({ CMD: cmd, ...query });
    const url = `http://${assertAuthorizedCgo3Host(this.host, this.scope)}/cgi-bin/cgi?${search.toString()}`;
    return this.simulated ? this.runSimulated(cmd, query, url) : this.runLive(cmd, query, url);
  }

  startHeartbeat(): void {
    if (this.simulated || this.opts.heartbeatMs <= 0) return;
    this.stopHeartbeat();
    this.hbRunning = true;
    this.hbInterval = this.opts.heartbeatMs;
    this.scheduleBeat(0);
  }

  stopHeartbeat(): void {
    this.hbRunning = false;
    if (this.hbTimer) clearTimeout(this.hbTimer);
    this.hbTimer = null;
  }

  dispose(): void {
    this.stopHeartbeat();
    this.removeAllListeners();
  }

  private scheduleBeat(delay: number): void {
    if (!this.hbRunning) return;
    this.hbTimer = setTimeout(() => void this.beat(), delay);
  }

  private async beat(): Promise<void> {
    const url = `http://${this.host}/cgi-bin/cgi?CMD=GET_STATUS`;
    try {
      const { text } = await this.queue.run((signal) => this.fetchText(url, signal));
      const parsed = parseJsonObject(text);
      if (parsed) Object.assign(this.st, parseCgo3Response("GET_STATUS", parsed));
      this.hbFailures = 0;
      this.hbInterval = this.opts.heartbeatMs;
      this.markReachable();
    } catch (err) {
      this.hbFailures += 1;
      this.hbInterval = Math.min(this.hbInterval * 2, this.opts.maxHeartbeatMs);
      if (this.hbFailures >= this.opts.failuresBeforeDisconnect && this.st.connected) {
        this.st.connected = false;
        this.st.lastError = `CGO3 heartbeat lost at ${this.host}: ${errorMessage(err)}`;
        this.ledger.record({
          source_type: "cgo3_http",
          epistemic_class: "unknown",
          summary: `CGO3 heartbeat lost after ${this.hbFailures} missed GET_STATUS calls`,
          raw_payload: { host: this.host, error: errorMessage(err) },
          limitations: ["The camera may be off, out of Wi-Fi range, or the laptop left the CGO3 network."],
        });
        this.emit("change");
      }
    } finally {
      this.scheduleBeat(this.hbInterval);
    }
  }

  private markReachable(): void {
    this.lastOkAt = Date.now();
    if (!this.st.connected) {
      this.st.connected = true;
      this.st.lastError = null;
      this.emit("change");
    }
  }

  private async fetchText(url: string, signal: AbortSignal): Promise<{ status: number; text: string }> {
    const res = await fetch(url, { signal });
    return { status: res.status, text: await res.text() };
  }

  private async runLive(cmd: string, params: Record<string, string>, url: string): Promise<Cgo3CommandResult> {
    const startedAt = new Date().toISOString();
    const t0 = performance.now();
    try {
      const { status, text } = await this.queue.run((signal) => this.fetchText(url, signal));
      const latencyMs = round1(performance.now() - t0);
      this.markReachable();
      const parsed = parseJsonObject(text);
      const rval = parsed && typeof parsed.rval === "number" ? parsed.rval : null;
      if (parsed) this.applyResponse(cmd, params, parsed);
      const error = !parsed
        ? "Response was not JSON"
        : status >= 400
          ? `HTTP ${status}`
          : rval !== 0
            ? describeRval(rval)
            : null;
      this.note(cmd, error);
      const payload: CgiCallPayload = { url, cmd, params, method: "GET", httpStatus: status, latencyMs, startedAt, responseText: text.slice(0, 4000), rval, simulated: false };
      const ev = this.ledger.record({
        source_type: "cgo3_http",
        epistemic_class: "observation",
        summary: `Live CGO3 ${cmd} -> HTTP ${status}${rval === null ? "" : `, rval ${rval}`}`,
        raw_payload: payload,
        limitations: rval !== null && rval !== 0 ? ["rval names are Ambarella-style guesses, not documented for the CGO3."] : [],
        repro_command: `curl -sS "${url}"`,
      });
      return { ok: error === null, simulated: false, cmd, url, httpStatus: status, latencyMs, rval, rvalName: rvalName(rval), raw: parsed ?? text, evidenceId: ev.evidence_id, error };
    } catch (err) {
      const latencyMs = round1(performance.now() - t0);
      const message = `No response from CGO3 at ${this.host}: ${errorMessage(err)}`;
      this.st.connected = false;
      this.note(cmd, message);
      const payload: CgiCallPayload = { url, cmd, params, method: "GET", httpStatus: null, latencyMs, startedAt, responseText: null, rval: null, error: errorMessage(err), simulated: false };
      const ev = this.ledger.record({
        source_type: "cgo3_http",
        epistemic_class: "unknown",
        summary: `Live CGO3 ${cmd} got no response`,
        raw_payload: payload,
        limitations: [`Could not reach ${this.host}. Join the laptop to the CGO3 5.8 GHz Wi-Fi.`],
        repro_command: `curl -v --max-time 3 "${url}"`,
      });
      this.emit("change");
      return { ok: false, simulated: false, cmd, url, httpStatus: null, latencyMs, rval: null, rvalName: null, raw: null, evidenceId: ev.evidence_id, error: message };
    }
  }

  private runSimulated(cmd: string, params: Record<string, string>, url: string): Cgo3CommandResult {
    const raw = this.sim.handle(cmd, params);
    const rval = typeof raw.rval === "number" ? raw.rval : null;
    this.applyResponse(cmd, params, raw);
    const error = rval === 0 ? null : describeRval(rval);
    this.note(cmd, error);
    const payload: CgiCallPayload = { url, cmd, params, method: "GET", httpStatus: 200, latencyMs: 0, startedAt: new Date().toISOString(), responseText: JSON.stringify(raw), rval, simulated: true };
    const ev = this.ledger.record({
      source_type: "cgo3_http",
      epistemic_class: "synthetic",
      summary: `Simulated CGO3 ${cmd} -> rval ${rval}`,
      raw_payload: payload,
      limitations: ["CGO3 simulator response; the camera was not contacted."],
    });
    this.emit("change");
    return { ok: error === null, simulated: true, cmd, url, httpStatus: 200, latencyMs: 0, rval, rvalName: rvalName(rval), raw, evidenceId: ev.evidence_id, error };
  }

  private applyResponse(cmd: string, params: Record<string, string>, raw: Record<string, unknown>): void {
    Object.assign(this.st, parseCgo3Response(cmd, raw));
    if (raw.rval !== 0) return;
    // State the camera confirmed by accepting the command.
    if (cmd === "START_RECORD") {
      this.st.recording = true;
      this.st.recordTimeSec = null;
      this.recordStartedAt = Date.now();
      this.st.camMode = "video";
    } else if (cmd === "STOP_RECORD") {
      this.st.recording = false;
      this.st.recordTimeSec = null;
      this.recordStartedAt = null;
    } else if (cmd === "SET_CAM_MODE" && (params.mode === "photo" || params.mode === "video")) {
      this.st.camMode = params.mode;
    } else if (cmd === "SET_VIDEO_MODE" && params.vidoe_mode) {
      this.st.videoMode = params.vidoe_mode;
    } else if (cmd === "SET_IQ_TYPE" && params.mode) {
      this.st.iqType = params.mode;
    } else if ((cmd === "SET_WHITEBALANCE_MODE" || cmd === "SET_WHITEBLANCE_MODE") && params.mode !== undefined) {
      this.st.whiteBalance = Number(params.mode);
    }
  }

  private note(cmd: string, error: string | null): void {
    this.st.lastCommand = cmd;
    this.st.lastError = error;
    this.st.lastUpdatedAt = new Date().toISOString();
  }
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function rvalName(rval: number | null): string | null {
  if (rval === null) return null;
  return CGO3_RVAL_CODES[rval]?.name ?? `RVAL_${rval}`;
}

function describeRval(rval: number | null): string {
  if (rval === null) return "Response had no rval";
  const known = CGO3_RVAL_CODES[rval];
  return known ? `${known.name}: ${known.description}` : `Camera returned rval ${rval}`;
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    const cause = (err as Error & { cause?: unknown }).cause;
    return cause instanceof Error ? `${err.message} (${cause.message})` : err.message;
  }
  return String(err);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
