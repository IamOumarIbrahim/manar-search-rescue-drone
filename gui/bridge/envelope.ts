import type {
  CandidateDetection,
  DetectorState,
  SnifferState,
  Cgo3Status,
  CommandStatus,
  FlightLogPlaybackState,
  LinkStatus,
  ManarConfigSlot,
  Q500Frame,
  TelemetryEnvelope,
  VideoState,
} from "../shared/contracts.js";
import type { RuntimeSnapshot } from "./core/runtimeReader.js";
import type { CoreProcessState } from "./core/supervisor.js";

export const CORE_STALE_MS = 2000;

export interface CoreInputs {
  process: CoreProcessState;
  snapshot: RuntimeSnapshot;
  measuredTickHz: number | null;
  config: { slot: number; config: ManarConfigSlot; error: string | null } | null;
}

export interface EnvelopeInputs {
  devSimulators?: boolean;
  now: number;
  core: CoreInputs;
  cgo3: { status: Cgo3Status; link: LinkStatus } | null;
  video: { state: VideoState; link: LinkStatus } | null;
  q500: { frame: Q500Frame | null; link: LinkStatus };
  flightLog: FlightLogPlaybackState;
  detections: CandidateDetection[];
  detector?: DetectorState | null;
  sniffer?: SnifferState | null;
  commands: CommandStatus[];
}

export function noneLink(detail: string): LinkStatus {
  return { source: "none", connected: false, lastUpdateMs: null, stale: false, detail };
}

/** The MANAR core is the system's mission computer. */
export function coreLink(core: CoreInputs, now: number): LinkStatus {
  const { process, snapshot, measuredTickHz } = core;
  const lastUpdateMs = snapshot.runtimeMtimeMs;
  if (!process.running) {
    const exit = process.lastExit;
    const why = process.error
      ? process.error
      : exit
        ? exit.signal
          ? `CORE DOWN (killed by ${exit.signal})`
          : `CORE DOWN (exit code ${exit.code})`
        : "CORE STOPPED";
    return { source: "live", connected: false, lastUpdateMs, stale: true, detail: why };
  }
  if (!process.ready) {
    return { source: "live", connected: false, lastUpdateMs, stale: true, detail: "Starting MANAR core…" };
  }
  const stale = lastUpdateMs === null || now - lastUpdateMs > CORE_STALE_MS;
  const rate = measuredTickHz === null ? "rate n/a" : `${measuredTickHz.toFixed(1)} Hz`;
  return { source: "live", connected: true, lastUpdateMs, stale, detail: stale ? `MANAR Core · no update for ${staleSeconds(now, lastUpdateMs)}` : `MANAR Core · ${rate}` };
}

function staleSeconds(now: number, last: number | null): string {
  return last === null ? "ever" : `${((now - last) / 1000).toFixed(1)} s`;
}

export function buildEnvelope(i: EnvelopeInputs): TelemetryEnvelope {
  const { runtime, searchPlan } = i.core.snapshot;
  return {
    serverTime: new Date(i.now).toISOString(),
    devSimulators: i.devSimulators ?? false,
    links: {
      core: coreLink(i.core, i.now),
      cgo3: i.cgo3?.link ?? noneLink("CGO3 client not started"),
      video: i.video?.link ?? noneLink("No video source"),
      q500: i.q500.link,
    },
    core: runtime
      ? {
          runtime,
          searchPlan,
          activeSlot: i.core.config?.slot ?? null,
          config: i.core.config?.config ?? null,
          configError: i.core.config?.error ?? null,
          measuredTickHz: i.core.measuredTickHz,
        }
      : null,
    coreProcess: {
      running: i.core.process.running,
      ready: i.core.process.ready,
      lastExit: i.core.process.lastExit,
      error: i.core.process.error,
    },
    cgo3: i.cgo3?.status ?? null,
    video: i.video?.state ?? null,
    q500: i.q500.frame,
    flightLog: i.flightLog,
    detections: i.detections,
    detector: i.detector ?? null,
    sniffer: i.sniffer ?? null,
    commands: i.commands,
  };
}
