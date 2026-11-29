import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import { createWriteStream, mkdirSync, readFileSync, type WriteStream } from "node:fs";
import path from "node:path";
import { YUNEEC_FMODE_TABLE, type LinkStatus, type Q500Frame, type SnifferState, type YuneecRcChannels } from "../../shared/contracts.js";
import type { Q500Feed } from "../deps.js";
import type { EvidenceLedger } from "../evidence/evidenceLedger.js";
import { PcapStreamParser } from "./pcapStream.js";
import { extractYuneecBitValue, PROTOCOL_GROUPS } from "./sr24Decoder.js";

const FCF = 0x8841;
const PAN = 0x2ca6;

/**
 * Matches an 802.15.4 MAC frame (no FCS) to a group in yuneec_protocol.csv.
 * The CSV offsets count a leading length byte equal to the buffer length,
 * so that byte is rebuilt here. This alignment must be confirmed on real captures.
 */
export function matchYuneecGroup(mac: Buffer): { group: string; fields: Record<string, number> } | null {
  if (mac.length < 9 || mac.readUInt16LE(0) !== FCF || mac.readUInt16LE(3) !== PAN) return null;
  const src = mac.readUInt16LE(7);
  const bytes = new Uint8Array(mac.length + 1);
  bytes[0] = mac.length + 1;
  bytes.set(mac, 1);
  const group = PROTOCOL_GROUPS.find((g) => g.src === src && g.len === bytes.length);
  if (!group) return null;
  const fields: Record<string, number> = {};
  for (const spec of group.fields) {
    if (Math.ceil((spec.startBit + spec.bitLength) / 8) > bytes.length) continue;
    fields[spec.name] = extractYuneecBitValue(bytes, spec).value;
  }
  return { group: group.name, fields };
}

export interface Sr24IngestOptions {
  whsniffPath?: string;
  captureDir: string;
  /** No matched frame for this long marks the link stale. */
  staleMs?: number;
  scanDwellMs?: number;
}

/** Live Q500 telemetry from a CC2531 sniffer on the ST10+ to Q500 link. */
export class Sr24Ingest implements Q500Feed {
  private child: ChildProcess | null = null;
  private parser = new PcapStreamParser();
  private capture: WriteStream | null = null;
  private capturePath: string | null = null;
  private channel: number | null = null;
  private available: boolean | null = null;
  private error: string | null = null;
  private framesTotal = 0;
  private framesMatched = 0;
  private lastMatchedAt: number | null = null;
  private groupCounts = new Map<string, number>();
  private telemetry: Record<string, number> = {};
  private gps: Record<string, number> = {};
  private rc: YuneecRcChannels | null = null;
  private scan: SnifferState["scan"] = null;
  private readonly opts: Required<Sr24IngestOptions>;

  constructor(
    private readonly ledger: EvidenceLedger,
    options: Sr24IngestOptions,
  ) {
    this.opts = {
      whsniffPath: options.whsniffPath ?? "whsniff",
      captureDir: options.captureDir,
      staleMs: options.staleMs ?? 2000,
      scanDwellMs: options.scanDwellMs ?? 3000,
    };
  }

  state(): SnifferState {
    return {
      available: this.available,
      running: this.child !== null,
      channel: this.channel,
      framesTotal: this.framesTotal,
      framesMatched: this.framesMatched,
      lastFrameAt: this.lastMatchedAt,
      capturePath: this.capturePath,
      error: this.error,
      scan: this.scan ? { running: this.scan.running, results: [...this.scan.results] } : null,
    };
  }

  async start(channel: number): Promise<void> {
    if (!Number.isInteger(channel) || channel < 11 || channel > 26) throw new Error("802.15.4 channel must be 11 to 26.");
    await this.stop();
    this.reset(channel);
    mkdirSync(this.opts.captureDir, { recursive: true });
    this.capturePath = path.join(this.opts.captureDir, `sr24-${new Date().toISOString().replace(/[:.]/g, "-")}-ch${channel}.pcap`);
    const child = spawn(this.opts.whsniffPath, ["-c", String(channel)], { stdio: ["ignore", "pipe", "pipe"] });
    try {
      await new Promise<void>((resolve, reject) => {
        child.once("spawn", () => resolve());
        child.once("error", (err) => reject(err));
      });
    } catch (err) {
      this.available = false;
      this.error = `Could not start whsniff (${this.opts.whsniffPath}): ${err instanceof Error ? err.message : String(err)}`;
      this.capturePath = null;
      throw new Error(this.error);
    }
    this.available = true;
    this.child = child;
    this.capture = createWriteStream(this.capturePath);
    let stderr = "";
    child.stderr?.on("data", (c: Buffer) => (stderr = (stderr + c.toString()).slice(-300)));
    child.stdout?.on("data", (chunk: Buffer) => {
      this.capture?.write(chunk);
      try {
        for (const frame of this.parser.push(chunk)) this.onFrame(frame.data);
      } catch (err) {
        this.error = err instanceof Error ? err.message : String(err);
        child.kill("SIGTERM");
      }
    });
    child.on("exit", (code) => {
      if (this.child !== child) return;
      this.child = null;
      if (code && !this.error) this.error = `whsniff exited with code ${code}${stderr ? `: ${stderr.trim()}` : ""}`;
    });
  }

  async stop(): Promise<void> {
    const child = this.child;
    this.child = null;
    if (child) {
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill("SIGTERM");
      await Promise.race([exited, new Promise((r) => setTimeout(r, 1000))]);
    }
    const capture = this.capture;
    this.capture = null;
    if (capture) {
      await new Promise<void>((resolve) => capture.end(() => resolve()));
      this.recordCapture();
    }
  }

  /** Steps through channels 11 to 26 and counts Yuneec frames on each. */
  async scanChannels(): Promise<void> {
    if (this.scan?.running) return;
    this.scan = { running: true, results: [] };
    try {
      for (let channel = 11; channel <= 26; channel++) {
        await this.start(channel);
        await new Promise((r) => setTimeout(r, this.opts.scanDwellMs));
        this.scan.results.push({ channel, frames: this.framesTotal, matched: this.framesMatched });
        await this.stop();
      }
    } finally {
      if (this.scan) this.scan.running = false;
    }
  }

  frame(): Q500Frame | null {
    if (Object.keys(this.telemetry).length === 0 && Object.keys(this.gps).length === 0) return null;
    const t = this.telemetry;
    const g = this.gps;
    const num = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? null : v);
    const fMode = num(t.f_mode);
    return {
      timestamp: new Date(this.lastMatchedAt ?? Date.now()).toISOString(),
      timeMs: this.lastMatchedAt,
      source: "sr24_sniffer",
      fskRssiDbm: num(t.fsk_rssi),
      voltageV: num(t.Voltage),
      currentA: null,
      altitudeM: num(g.Altitude),
      latitude: num(g.Latitude),
      longitude: num(g.Longitude),
      groundSpeedMs: null,
      gpsUsed: null,
      fixType: null,
      satellitesNum: null,
      gpsAccH: null,
      rollDeg: num(t.roll),
      pitchDeg: num(t.pitch),
      yawDeg: num(t.heading),
      motorStatus: num(t.motor_status),
      imuStatus: num(t.imu_status),
      gpsStatus: null,
      pressCompassStatus: num(t.press_compass_status),
      fMode,
      fModeLabel: fMode === null ? null : (YUNEEC_FMODE_TABLE[fMode]?.label ?? `Unmapped f_mode ${fMode}`),
      vehicleType: num(t.vehicle_type),
      errorFlags1: null,
      decodedFlags: [],
      rc: this.rc,
    };
  }

  link(now: number): LinkStatus {
    if (!this.child && this.lastMatchedAt === null) {
      return { source: "none", connected: false, lastUpdateMs: null, stale: false, detail: this.error ?? "SR24 sniffer stopped" };
    }
    const fresh = this.lastMatchedAt !== null && now - this.lastMatchedAt <= this.opts.staleMs;
    return {
      source: "live",
      connected: fresh,
      lastUpdateMs: this.lastMatchedAt,
      stale: !fresh,
      detail: this.child
        ? `SR24 sniffer ch ${this.channel}: ${this.framesMatched} Yuneec frames${fresh ? "" : " (none recently)"}`
        : `SR24 sniffer stopped (ch ${this.channel})`,
    };
  }

  dispose(): void {
    this.child?.kill("SIGTERM");
    this.child = null;
    this.capture?.end();
    this.capture = null;
  }

  private reset(channel: number): void {
    this.parser = new PcapStreamParser();
    this.channel = channel;
    this.error = null;
    this.framesTotal = 0;
    this.framesMatched = 0;
    this.lastMatchedAt = null;
    this.groupCounts = new Map();
    this.telemetry = {};
    this.gps = {};
    this.rc = null;
  }

  private onFrame(mac: Buffer): void {
    this.framesTotal += 1;
    const match = matchYuneecGroup(mac);
    if (!match) return;
    this.framesMatched += 1;
    this.lastMatchedAt = Date.now();
    const seen = this.groupCounts.get(match.group) ?? 0;
    this.groupCounts.set(match.group, seen + 1);
    if (seen === 0) {
      this.ledger.record({
        source_type: "sr24_frame",
        epistemic_class: "observation",
        summary: `First ${match.group} frame captured on channel ${this.channel}`,
        raw_payload: { channel: this.channel, hex: mac.toString("hex"), fields: match.fields },
        limitations: ["Byte alignment follows yuneec_protocol.csv; confirm field meanings against the ST10+ screen."],
      });
    }
    const f = match.fields;
    if ("Voltage" in f) this.telemetry = f;
    else if ("Latitude" in f && !("CH0 Throttle / Start" in f)) this.gps = f;
    if ("CH0 Throttle / Start" in f) {
      this.rc = {
        ch0ThrottleStartStop: f["CH0 Throttle / Start"]!,
        ch1Roll: f["CH1 Roll"]!,
        ch2Pitch: f["CH2 Pitch"]!,
        ch3Yaw: f["CH3 Yaw"]!,
        ch4FlightSwitch: f["CH4 Smart/Angle/Home"]!,
        ch5HomeSwitch: f["CH5 Home Aux"]!,
        ch6CameraTilt: f["CH6 Camera Tilt"]!,
        ch7Sensitivity: f["CH7 Sensitivity Slider"]!,
      };
    }
  }

  private recordCapture(): void {
    if (!this.capturePath) return;
    let sha256: string | null = null;
    try {
      sha256 = crypto.createHash("sha256").update(readFileSync(this.capturePath)).digest("hex");
    } catch {
      sha256 = null;
    }
    this.ledger.record({
      source_type: "sr24_frame",
      epistemic_class: this.framesMatched > 0 ? "observation" : "unknown",
      summary: `SR24 capture on channel ${this.channel}: ${this.framesTotal} frames, ${this.framesMatched} Yuneec`,
      raw_payload: { channel: this.channel, capturePath: this.capturePath, sha256, groups: Object.fromEntries(this.groupCounts) },
      limitations: this.framesMatched > 0 ? [] : ["No Yuneec frames on this channel during the capture."],
    });
  }
}
