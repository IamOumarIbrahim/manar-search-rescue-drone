import path from "node:path";
import type { LinkStatus, Q500Frame } from "../shared/contracts.js";
import { BridgeLog } from "./bridgeLog.js";
import { Cgo3Client, type Cgo3ClientOptions } from "./cgo3/cgo3Client.js";
import { createCoreService, type CoreService } from "./core/coreService.js";
import { DetectionStore } from "./detector/detectionStore.js";
import { DetectorService } from "./detector/detectorService.js";
import { EvidenceLedger } from "./evidence/evidenceLedger.js";
import { aircraftPosition } from "./feeds.js";
import { FlightLogPlayer } from "./flightlog/flightLogPlayer.js";
import { createDefaultScope, type ScopeConfig } from "./scopeGuard.js";
import { Sr24Ingest } from "./sr24/sr24Ingest.js";
import { RtspRelay, type RelayOptions } from "./video/rtspRelay.js";

/** A source of live Q500 telemetry (the SR24 sniffer). */
export interface Q500Feed {
  frame(): Q500Frame | null;
  link(now: number): LinkStatus;
  dispose?(): void;
}

export interface BridgeDeps {
  guiRoot: string;
  core: CoreService;
  cgo3: Cgo3Client;
  video: RtspRelay;
  flightLog: FlightLogPlayer;
  ledger: EvidenceLedger;
  detections: DetectionStore;
  log: BridgeLog;
  scope: ScopeConfig;
  assetsDir: string;
  clientDist: string;
  sniffer: Sr24Ingest | null;
  detector: DetectorService | null;
  /** Development only: CGO3 simulator, training videos, synthetic FlightLog and sample frames. */
  devSimulators: boolean;
  dispose(): Promise<void>;
  /** Synchronous kill of child processes, for process 'exit' handlers. */
  killNow(): void;
}

export interface BridgeDepsOptions {
  guiRoot: string;
  coreDir: string;
  configsDir?: string;
  assetsDir: string;
  clientDist: string;
  cgo3?: Cgo3ClientOptions;
  relay?: RelayOptions;
  commandReadyTimeoutMs?: number;
  /** Enables the development simulators and demo data (default false: real hardware only). */
  devSimulators?: boolean;
  /** whsniff binary for the SR24 sniffer (default: whsniff on PATH). */
  whsniffPath?: string;
  /** YOLO11n model; null disables the detector (tests). */
  modelPath?: string | null;
  detectorEnabled?: boolean;
}

export function createBridgeDeps(opts: BridgeDepsOptions): BridgeDeps {
  const scope = createDefaultScope(opts.coreDir);
  const ledger = new EvidenceLedger();
  const core = createCoreService({
    guiRoot: opts.guiRoot,
    coreDir: opts.coreDir,
    configsDir: opts.configsDir,
    commandReadyTimeoutMs: opts.commandReadyTimeoutMs,
  });
  const cgo3 = new Cgo3Client(scope, ledger, opts.cgo3);
  const video = new RtspRelay(scope, ledger, opts.relay);
  const deps: BridgeDeps = {
    guiRoot: path.resolve(opts.guiRoot),
    core,
    cgo3,
    video,
    flightLog: new FlightLogPlayer(),
    ledger,
    detections: new DetectionStore(),
    log: new BridgeLog(),
    scope,
    assetsDir: path.resolve(opts.assetsDir),
    clientDist: path.resolve(opts.clientDist),
    sniffer: new Sr24Ingest(ledger, { whsniffPath: opts.whsniffPath, captureDir: path.join(opts.guiRoot, ".runtime", "captures") }),
    detector: null,
    devSimulators: opts.devSimulators ?? false,
    async dispose() {
      await deps.detector?.stop();
      cgo3.dispose();
      video.stop();
      await deps.sniffer?.stop();
      await core.supervisor.stop();
    },
    killNow() {
      deps.detector?.killNow();
      core.supervisor.killNow();
      video.stop();
      deps.sniffer?.dispose();
    },
  };
  // The deployed system talks to the real camera; the simulator is for development only.
  if (!deps.devSimulators) cgo3.setMode({ simulated: false });
  if (opts.modelPath) {
    const log = deps.log;
    deps.detector = new DetectorService(
      { video, detections: deps.detections, ledger, position: () => aircraftPosition(deps), log: (level, message) => log.add("DETECT", level, message) },
      { modelPath: opts.modelPath, enabled: opts.detectorEnabled ?? true },
    );
  }
  return deps;
}
