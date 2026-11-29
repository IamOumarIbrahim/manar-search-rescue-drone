import { loadHardwareProfile } from "./hardwareProfile";
import crypto from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import type http from "node:http";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { WebSocketServer, type WebSocket } from "ws";
import { ConfigValidationError } from "../shared/configSchema.js";
import type { CommandOutcome, TelemetryEnvelope } from "../shared/contracts.js";
import { Cgo3Guard, type WhiteBalanceCommand } from "./cgo3/cgo3Client.js";
import { buildHar } from "./cgo3/harExport.js";
import type { SlotNumber } from "./core/configStore.js";
import type { BridgeDeps } from "./deps.js";
import { operatorFlag } from "./detector/detectionStore.js";
import { buildEnvelope } from "./envelope.js";
import { aircraftPosition, currentQ500 } from "./feeds.js";
import { generateSyntheticSampleCsv } from "./flightlog/syntheticSample.js";
import { buildSampleZigBeeFrames, decodeYuneecHexPacket, type FrameOrigin } from "./sr24/sr24Decoder.js";

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Host header check: blocks DNS-rebinding pages that resolve to 127.0.0.1. */
export function isLocalHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  try {
    return LOCAL_HOSTNAMES.has(new URL(`http://${hostHeader}`).hostname);
  } catch {
    return false;
  }
}

export function isLocalOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (url.protocol === "http:" || url.protocol === "https:") && LOCAL_HOSTNAMES.has(url.hostname);
  } catch {
    return false;
  }
}

const OUTCOME_STATUS: Record<CommandOutcome, number> = {
  pending: 202,
  rejected_invalid: 422,
  rejected_precondition: 409,
  acked_applied: 200,
  acked_no_effect: 200,
  timeout: 504,
};

export function createApp(deps: BridgeDeps) {
  const app = express();
  app.disable("x-powered-by");

  // Localhost only, same-origin only, JSON only for anything that changes state. No CORS.
  app.use((req, res, next) => {
    if (!isLocalHost(req.headers.host)) {
      res.status(403).json({ error: "This bridge only answers requests addressed to localhost." });
      return;
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    if (MUTATING.has(req.method)) {
      const origin = req.headers.origin;
      if ((origin !== undefined && !isLocalOrigin(origin)) || req.headers["sec-fetch-site"] === "cross-site") {
        res.status(403).json({ error: "Cross-origin requests are not allowed." });
        return;
      }
      if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) {
        res.status(415).json({ error: "Send JSON (Content-Type: application/json)." });
        return;
      }
    }
    next();
  });
  app.use(express.json({ limit: "12mb" }));

  const now = () => Date.now();

  function envelope(): TelemetryEnvelope {
    const t = now();
    return buildEnvelope({
      now: t,
      devSimulators: deps.devSimulators,
      core: {
        process: deps.core.supervisor.state,
        snapshot: deps.core.snapshot(),
        measuredTickHz: deps.core.reader.measuredTickHz(),
        config: deps.core.activeConfig(),
      },
      cgo3: { status: deps.cgo3.status(), link: deps.cgo3.link(t) },
      video: { state: deps.video.state(), link: deps.video.link(t) },
      q500: currentQ500(deps, t),
      flightLog: deps.flightLog.state(),
      detections: deps.detections.all(),
      detector: deps.detector?.state() ?? null,
      sniffer: deps.sniffer?.state() ?? null,
      commands: deps.core.queue.recent(20),
    });
  }

  // ---- State ---------------------------------------------------------------
  app.get("/api/state", (_req, res) => {
    res.json(envelope());
  });

  // ---- This unit's identity (serials live in the git-ignored config/hardware.local.json) ----
  app.get("/api/hardware", (_req, res) => {
    res.json(loadHardwareProfile(deps.guiRoot));
  });

  // ---- MANAR core ----------------------------------------------------------
  app.post("/api/core/command", async (req, res) => {
    const cfg = deps.core.activeConfig();
    if (!cfg) throw new HttpError(503, "The MANAR config slots cannot be read.");
    const status = await deps.core.queue.submit(req.body, cfg.config);
    deps.log.add("BRIDGE", status.outcome === "acked_applied" ? "INFO" : "WARN", `Command ${status.command}: ${status.outcome}${status.note ? ` (${status.note})` : ""}`);
    res.status(OUTCOME_STATUS[status.outcome]).json(status);
  });

  app.post("/api/core/process", async (req, res) => {
    const action = req.body?.action;
    if (action !== "start" && action !== "stop" && action !== "restart") throw new HttpError(400, "action must be start, stop or restart.");
    try {
      if (action === "stop") await deps.core.supervisor.stop();
      else if (action === "restart") await deps.core.supervisor.restart();
      else await deps.core.supervisor.start();
    } catch (err) {
      deps.log.add("CORE", "CRITICAL", `MANAR core ${action} failed: ${message(err)}`);
      res.status(500).json({ error: message(err), state: deps.core.supervisor.state });
      return;
    }
    deps.log.add("CORE", action === "stop" ? "WARN" : "INFO", `MANAR core ${action === "stop" ? "stopped" : "started"} by the operator`);
    res.json(deps.core.supervisor.state);
  });

  app.get("/api/core/config/:slot", (req, res) => {
    const slot = parseSlot(req.params.slot);
    res.json({ ...deps.core.config.read(slot), activeSlot: deps.core.config.activeSlot() });
  });

  app.put("/api/core/config/:slot", (req, res) => {
    const slot = parseSlot(req.params.slot);
    try {
      const config = deps.core.config.write(slot, req.body);
      const active = deps.core.config.activeSlot();
      deps.log.add("CORE", "INFO", `Config slot ${slot} saved${active === slot ? "; restart the core to apply it" : ""}`);
      res.json({ slot, config, restartRequired: active === slot });
    } catch (err) {
      if (err instanceof ConfigValidationError) {
        res.status(400).json({ error: err.message, issues: err.issues });
        return;
      }
      throw err;
    }
  });

  app.post("/api/core/active-slot", (req, res) => {
    const slot = parseSlot(req.body?.slot);
    deps.core.config.setActiveSlot(slot);
    deps.log.add("CORE", "INFO", `Active config slot set to ${slot}; restart the core to load it`);
    res.json({ activeSlot: slot, restartRequired: true });
  });

  // ---- CGO3 camera ---------------------------------------------------------
  app.post("/api/cgo3/mode", (req, res) => {
    const simulated = req.body?.simulated;
    if (typeof simulated !== "boolean") throw new HttpError(400, "simulated must be true or false.");
    if (simulated && !deps.devSimulators) throw new HttpError(403, "The camera simulator is only available in development mode (MANAR_DEV_SIM=1).");
    const host = typeof req.body?.host === "string" ? req.body.host : undefined;
    let status;
    try {
      status = deps.cgo3.setMode({ simulated, host });
    } catch (err) {
      throw new HttpError(403, message(err));
    }
    deps.log.add("CGO3", "INFO", simulated ? "CGO3 simulator selected" : `CGO3 live mode at ${status.host}`);
    res.json(status);
  });

  app.post("/api/cgo3/cmd", async (req, res) => {
    const cmd = String(req.body?.cmd ?? "");
    const params = isPlainObject(req.body?.params) ? (req.body.params as Record<string, string | number | boolean>) : {};
    const confirm = typeof req.body?.confirm === "string" ? req.body.confirm : undefined;
    try {
      const result = await deps.cgo3.execute(cmd, params, { confirm });
      deps.log.add("CGO3", result.ok ? "INFO" : "WARN", `${result.simulated ? "SIM " : ""}${result.cmd}: ${result.ok ? "ok" : result.error}`);
      res.json(result);
    } catch (err) {
      if (err instanceof Cgo3Guard) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.post("/api/cgo3/white-balance-command", (req, res) => {
    try {
      deps.cgo3.setWhiteBalanceCommand(req.body?.name as WhiteBalanceCommand);
    } catch (err) {
      throw new HttpError(400, message(err));
    }
    res.json(deps.cgo3.status());
  });

  // ---- Video ---------------------------------------------------------------
  const trainingDir = path.join(deps.assetsDir, "Videos", "Training videos");

  app.get("/api/video/files", (_req, res) => {
    res.json({ files: deps.devSimulators ? listVideos(trainingDir) : [] });
  });

  app.post("/api/video/source", (req, res) => {
    const target = req.body?.target;
    try {
      if (target === "live") {
        deps.video.selectLive(typeof req.body?.url === "string" ? req.body.url : deps.cgo3.status().rtspUrl);
      } else if (target === "file") {
        if (!deps.devSimulators) throw new HttpError(400, "Training videos are only available in development mode (MANAR_DEV_SIM=1).");
        const name = String(req.body?.name ?? "");
        if (!listVideos(trainingDir).includes(name)) throw new HttpError(400, "Unknown training video.");
        deps.video.selectFile(path.join(trainingDir, name), path.basename(name));
      } else if (target === "none") {
        deps.video.selectNone();
      } else {
        throw new HttpError(400, "target must be live, file or none.");
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(403, message(err));
    }
    deps.log.add("VIDEO", "INFO", `Video source: ${deps.video.state().label}`);
    res.json(deps.video.state());
  });

  app.get("/api/video/stream", (_req, res) => {
    deps.video.attachViewer(res);
  });

  app.get("/api/video/snapshot", (_req, res) => {
    const frame = deps.video.snapshot();
    if (!frame) throw new HttpError(503, "No video frame yet.");
    res.type("image/jpeg").send(frame);
  });

  // ---- Candidates ----------------------------------------------------------
  app.post("/api/detections/flag", (_req, res) => {
    const candidate = deps.detections.add(operatorFlag(aircraftPosition(deps)), deps.video.snapshot());
    deps.ledger.record({
      source_type: "detector",
      epistemic_class: "inference",
      summary: `Operator flagged candidate ${candidate.id}`,
      raw_payload: candidate,
      limitations: ["Operator judgement; no sensor reading is attached.", "The position is the aircraft's, not the person's."],
    });
    deps.log.add("DETECT", "WARN", `Operator flagged candidate ${candidate.id}; awaiting review`);
    res.json(candidate);
  });

  app.get("/api/detections/:id/snapshot", (req, res) => {
    const frame = deps.detections.snapshot(String(req.params.id));
    if (!frame) throw new HttpError(404, "No frame was kept for this candidate.");
    // Detector frames are PNG (the exact frame scored); operator marks keep the camera's JPEG.
    res.type(frame[0] === 0x89 ? "image/png" : "image/jpeg").set("Cache-Control", "private, max-age=3600").send(frame);
  });

  app.post("/api/detections/:id/review", async (req, res) => {
    const decision = req.body?.decision;
    if (decision !== "approved" && decision !== "rejected") throw new HttpError(400, "decision must be approved or rejected.");
    const id = String(req.params.id);
    const candidate = deps.detections.get(id);
    if (!candidate) throw new HttpError(404, "Candidate not found.");
    if (candidate.status !== "pending_review") throw new HttpError(409, `Candidate was already ${candidate.status}.`);
    if (decision === "rejected") {
      const reviewed = deps.detections.review(id, "rejected");
      deps.log.add("DETECT", "INFO", `Candidate ${id} rejected by the operator`);
      res.json({ candidate: reviewed, command: null });
      return;
    }
    const rt = deps.core.snapshot().runtime;
    if (!rt || !deps.core.supervisor.isReady()) throw new HttpError(409, "The MANAR core is not running.");
    if (!rt.mission.started) throw new HttpError(409, "Start the mission before confirming a person.");
    const status = await deps.core.queue.enqueue({ command: "RESCUEE_FOUND" });
    if (status.outcome !== "acked_applied") {
      res.status(status.outcome === "timeout" ? 504 : 409).json({ error: status.note ?? status.outcome, command: status });
      return;
    }
    const reviewed = deps.detections.review(id, "approved");
    deps.log.add("DETECT", "CRITICAL", `Candidate ${id} confirmed as a person; the aircraft stops and lands (RESCUEE_FOUND)`);
    res.json({ candidate: reviewed, command: status });
  });

  app.post("/api/detector", (req, res) => {
    if (!deps.detector) throw new HttpError(503, "The detector is not available.");
    const enabled = req.body?.enabled;
    if (typeof enabled !== "boolean") throw new HttpError(400, "enabled must be true or false.");
    deps.detector.setEnabled(enabled);
    deps.log.add("DETECT", "INFO", `YOLO11n detector ${enabled ? "on" : "off"}`);
    res.json(deps.detector.state());
  });

  // ---- SR24 sniffer ----------------------------------------------------------
  app.get("/api/sniffer", (_req, res) => {
    if (!deps.sniffer) throw new HttpError(503, "The sniffer is not available.");
    res.json(deps.sniffer.state());
  });

  app.post("/api/sniffer/start", async (req, res) => {
    if (!deps.sniffer) throw new HttpError(503, "The sniffer is not available.");
    try {
      await deps.sniffer.start(Number(req.body?.channel));
    } catch (err) {
      throw new HttpError(409, message(err));
    }
    deps.log.add("SR24", "INFO", `SR24 sniffer started on channel ${req.body?.channel}`);
    res.json(deps.sniffer.state());
  });

  app.post("/api/sniffer/stop", async (_req, res) => {
    if (!deps.sniffer) throw new HttpError(503, "The sniffer is not available.");
    await deps.sniffer.stop();
    deps.log.add("SR24", "INFO", "SR24 sniffer stopped");
    res.json(deps.sniffer.state());
  });

  app.post("/api/sniffer/scan", (_req, res) => {
    if (!deps.sniffer) throw new HttpError(503, "The sniffer is not available.");
    const sniffer = deps.sniffer;
    void sniffer.scanChannels().catch((err) => deps.log.add("SR24", "WARN", `Channel scan stopped: ${message(err)}`));
    deps.log.add("SR24", "INFO", "Scanning 802.15.4 channels 11-26");
    res.status(202).json(sniffer.state());
  });

  // ---- FlightLog replay ----------------------------------------------------
  app.post("/api/flightlog/load-sample", (_req, res) => {
    if (!deps.devSimulators) throw new HttpError(404, "The synthetic sample is only available in development mode (MANAR_DEV_SIM=1).");
    const state = deps.flightLog.load("Synthetic_Q500_sample.csv", generateSyntheticSampleCsv(), { synthetic: true });
    deps.ledger.record({
      source_type: "flightlog_csv",
      epistemic_class: "synthetic",
      summary: `Loaded the synthetic Q500 sample (${state.totalRows} rows)`,
      raw_payload: { filename: state.filename, rows: state.totalRows },
      limitations: ["Made-up flight for trying the replay UI; not a recording."],
    });
    deps.log.add("REPLAY", "INFO", "Synthetic FlightLog sample loaded (not a real flight)");
    res.json(state);
  });

  app.post("/api/flightlog/upload", (req, res) => {
    const filename = safeName(String(req.body?.filename ?? "Telemetry.csv"));
    const csv = req.body?.csv;
    if (typeof csv !== "string" || csv.length === 0) throw new HttpError(400, "csv must be the file's text.");
    let state;
    try {
      state = deps.flightLog.load(filename, csv);
    } catch (err) {
      throw new HttpError(400, message(err));
    }
    deps.ledger.record({
      source_type: "flightlog_csv",
      epistemic_class: "observation",
      summary: `Loaded FlightLog ${filename} (${state.totalRows} rows, ${state.stats?.durationSec.toFixed(1)} s)`,
      raw_payload: { filename, rows: state.totalRows, sha256: crypto.createHash("sha256").update(csv).digest("hex"), missingColumns: state.stats?.missingColumns ?? [] },
      limitations: ["Recorded by the ST10+; times are the controller's local time."],
    });
    deps.log.add("REPLAY", "INFO", `FlightLog ${filename} loaded (${state.totalRows} rows)`);
    res.json(state);
  });

  app.post("/api/flightlog/control", (req, res) => {
    const body = isPlainObject(req.body) ? req.body : {};
    res.json(
      deps.flightLog.control({
        playing: typeof body.playing === "boolean" ? body.playing : undefined,
        index: typeof body.index === "number" ? body.index : undefined,
        speedMultiplier: typeof body.speedMultiplier === "number" ? body.speedMultiplier : undefined,
      }),
    );
  });

  app.post("/api/flightlog/unload", (_req, res) => {
    deps.flightLog.unload();
    res.json(deps.flightLog.state());
  });

  app.get("/api/flightlog/trail", (_req, res) => {
    res.json({ trail: deps.flightLog.trail() });
  });

  // ---- Reverse-engineering workbench --------------------------------------
  app.get("/api/re/samples", (_req, res) => {
    if (!deps.devSimulators) throw new HttpError(404, "Sample frames are only available in development mode (MANAR_DEV_SIM=1).");
    res.json(buildSampleZigBeeFrames());
  });

  app.post("/api/re/decode-frame", (req, res) => {
    const hex = String(req.body?.hex ?? "");
    const samples = Object.values(buildSampleZigBeeFrames()).map((s) => normalizeHex(s.hex));
    const origin: FrameOrigin = req.body?.origin === "sample" && samples.includes(normalizeHex(hex)) ? "sample" : "operator_paste";
    try {
      res.json(decodeYuneecHexPacket(hex, deps.ledger, origin));
    } catch (err) {
      throw new HttpError(400, message(err));
    }
  });

  app.get("/api/re/evidence", (req, res) => {
    const q = req.query;
    res.json(
      deps.ledger.query({
        sourceType: typeof q.sourceType === "string" ? q.sourceType : undefined,
        epistemicClass: typeof q.epistemicClass === "string" ? q.epistemicClass : undefined,
        offset: Number(q.offset ?? 0),
        limit: Number(q.limit ?? 50),
      }),
    );
  });

  app.get("/api/re/api-surface", (_req, res) => {
    res.json(deps.ledger.getApiSurface());
  });

  app.get("/api/re/export", (_req, res) => {
    res.setHeader("Content-Disposition", 'attachment; filename="manar-evidence-bundle.json"');
    res.json(deps.ledger.exportBundle());
  });

  app.get("/api/re/har", (_req, res) => {
    res.setHeader("Content-Disposition", 'attachment; filename="cgo3-live-calls.har"');
    res.json(buildHar(deps.ledger.all()));
  });

  app.post("/api/re/import-rea", (req, res) => {
    const label = safeName(String(req.body?.label ?? "rea-output.json"));
    try {
      res.json(deps.ledger.importRea(req.body?.json, label));
    } catch (err) {
      throw new HttpError(400, message(err));
    }
  });

  // ---- Offline map tiles: XYZ {z}/{x}/{y}.png under gui/tiles (the CGO3 Wi-Fi has no internet) ----
  const tilesDir = path.join(deps.guiRoot, "tiles");
  app.get("/api/map", (_req, res) => {
    res.json({ offlineTiles: existsSync(tilesDir) });
  });
  app.use("/tiles", express.static(tilesDir, { index: false, dotfiles: "deny", maxAge: "1d" }));
  app.use("/tiles", (_req, res) => {
    res.status(404).end();
  });

  // ---- Brand ---------------------------------------------------------------
  app.get("/api/brand/logo.png", (_req, res) => {
    const logo = path.join(deps.assetsDir, "Images", "Branding", "Logotransparent.png");
    if (!existsSync(logo)) throw new HttpError(404, "Logo not found.");
    res.sendFile(logo);
  });

  app.use("/api", (_req, _res) => {
    throw new HttpError(404, "Unknown API route.");
  });

  // ---- Built client --------------------------------------------------------
  if (existsSync(path.join(deps.clientDist, "index.html"))) {
    app.use(express.static(deps.clientDist));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/ws")) {
        next();
        return;
      }
      res.sendFile(path.join(deps.clientDist, "index.html"));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const type = (err as { type?: string } | null)?.type;
    if (type === "entity.parse.failed") {
      res.status(400).json({ error: "Malformed JSON body." });
      return;
    }
    if (type === "entity.too.large") {
      res.status(413).json({ error: "Request body too large." });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    deps.log.add("BRIDGE", "CRITICAL", `Unhandled error: ${message(err)}`);
    res.status(500).json({ error: message(err) });
  });

  // ---- WebSocket -----------------------------------------------------------
  let wss: WebSocketServer | null = null;

  function send(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
  }

  function attachWs(server: http.Server): void {
    wss = new WebSocketServer({
      server,
      path: "/ws",
      verifyClient: (info: { origin?: string; req: http.IncomingMessage }) =>
        isLocalHost(info.req.headers.host) && (!info.origin || isLocalOrigin(info.origin)),
    });
    wss.on("connection", (ws) => {
      send(ws, { type: "telemetry", data: envelope() });
      send(ws, { type: "log", entries: deps.log.recent() });
    });
  }

  /** One 250 ms tick: advance replay, collect logs, push state to every client. */
  function broadcast(): void {
    try {
      deps.core.snapshot(); // keep the tick-rate and staleness measurement current with no viewers
      deps.flightLog.tick();
      deps.detector?.sync();
      deps.log.ingest(deps.core.logs.readNew());
      const fresh = deps.log.drain();
      if (!wss || wss.clients.size === 0) return;
      const telemetry = JSON.stringify({ type: "telemetry", data: envelope() });
      const logs = fresh.length ? JSON.stringify({ type: "log", entries: fresh }) : null;
      for (const client of wss.clients) {
        if (client.readyState !== client.OPEN) continue;
        client.send(telemetry);
        if (logs) client.send(logs);
      }
    } catch (err) {
      console.error(`[bridge] broadcast failed: ${message(err)}`);
    }
  }

  function close(): void {
    for (const client of wss?.clients ?? []) client.terminate();
    wss?.close();
  }

  return { app, attachWs, broadcast, close, envelope };
}

function parseSlot(value: unknown): SlotNumber {
  const n = Number(value);
  if (n === 1 || n === 2 || n === 3) return n;
  throw new HttpError(400, "Config slot must be 1, 2 or 3.");
}

function listVideos(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string, prefix: string) => {
    if (!existsSync(current)) return;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(current, entry.name), rel);
      else if (/\.(mp4|mov|mkv)$/i.test(entry.name)) out.push(rel);
    }
  };
  walk(dir, "");
  return out.sort();
}

function normalizeHex(hex: string): string {
  return hex.replace(/0x/gi, "").replace(/[^0-9a-f]/gi, "").toLowerCase();
}

function safeName(name: string): string {
  return path.basename(name).replace(/[^\w.\- ]/g, "_").slice(0, 120) || "file";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
