// Pure cockpit logic: no React, so tests can import it directly.
import type { LinkStatus, ManarCommandPayload, SearchWaypoint, TelemetryEnvelope } from "@shared/contracts";

export type WsState = "connecting" | "open" | "closed";

/** One status dot per link. */
export type DotState = "ok" | "warn" | "bad" | "off" | "replay";

export function linkState(link: LinkStatus | null | undefined): DotState {
  if (!link || link.source === "none") return "off";
  if (!link.connected) return "bad";
  if (link.stale) return "warn";
  return link.source === "replay" ? "replay" : "ok";
}

export type AlertKind = "bridge" | "core" | "emergencyLand" | "emergencyRtl" | "candidate" | "rtlWarning" | "batterySave" | "telemetryLost" | "cameraLost";
export interface Alert {
  kind: AlertKind;
  severity: "critical" | "caution";
  detail?: string;
  /** How many lower-priority alerts are active too. */
  others: number;
}

const BATTERY: Record<string, Pick<Alert, "kind" | "severity">> = {
  emergencyLandTriggered: { kind: "emergencyLand", severity: "critical" },
  emergencyRTL: { kind: "emergencyRtl", severity: "critical" },
  rtlWarningTriggered: { kind: "rtlWarning", severity: "caution" },
  batterySaveTriggered: { kind: "batterySave", severity: "caution" },
};
const PRIORITY: AlertKind[] = ["bridge", "core", "emergencyLand", "emergencyRtl", "candidate", "rtlWarning", "batterySave", "telemetryLost", "cameraLost"];

/** The single most urgent alert, or null. The operator sees one line, not a stack. */
export function pickAlert(env: TelemetryEnvelope | null, ws: WsState): Alert | null {
  if (ws === "closed") return { kind: "bridge", severity: "critical", others: 0 };
  if (!env) return null;
  const found: Array<Omit<Alert, "others">> = [];
  if (!env.coreProcess.running && (env.coreProcess.lastExit || env.coreProcess.error)) found.push({ kind: "core", severity: "critical" });
  const battery = env.core?.runtime.battery;
  const level = battery ? BATTERY[battery.mode] : undefined;
  if (battery && level) found.push({ ...level, detail: `${Math.round(battery.percentage)}%` });
  const pending = env.detections.filter((d) => d.status === "pending_review").length;
  if (pending > 0) found.push({ kind: "candidate", severity: "critical", detail: String(pending) });
  const q500 = env.links.q500;
  if (q500.source === "live" && (!q500.connected || q500.stale)) found.push({ kind: "telemetryLost", severity: "caution" });
  // An unreachable camera on the ground is normal (Wi-Fi not joined yet); in flight it is an alert.
  const flying = env.core?.runtime.flight.launched ?? false;
  if (flying && env.links.cgo3.source === "live" && !env.links.cgo3.connected) found.push({ kind: "cameraLost", severity: "caution" });
  if (found.length === 0) return null;
  found.sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind));
  return { ...found[0], others: found.length - 1 };
}

export type MissionPhase = "offline" | "plan" | "ready" | "flight" | "holding" | "done";

export function missionPhase(env: TelemetryEnvelope | null): MissionPhase {
  if (!env?.coreProcess.ready || !env.core) return "offline";
  const { mission, flight, search } = env.core.runtime;
  // Airborne wins: the core marks a mission "finished" inside the home radius, before landing.
  if (flight.launched) return "flight";
  if (mission.finished) return "done";
  if (mission.waitingforhelp) return "holding";
  if (search.plan_locked || mission.started) return "ready";
  return "plan";
}

/** The core accepts at most this many search points. */
export const MAX_POINTS = 500;

/** Search mode used when a mission starts (2 = Active). */
export const SEARCH_MODE = 2 as const;

/**
 * The commands that take the core from where it is to "searching": lock the
 * plan, start, take off, start moving. Steps already done are skipped.
 */
export function startSteps(env: TelemetryEnvelope | null, draft: SearchWaypoint[], optimize: boolean): ManarCommandPayload[] {
  const rt = env?.coreProcess.ready ? env.core?.runtime : undefined;
  if (!rt) return [];
  const steps: ManarCommandPayload[] = [];
  if (!rt.search.plan_locked) {
    if (draft.length === 0) return [];
    steps.push({ command: "SET_SEARCH_LOCATIONS", arguments: { optimize, locations: draft.map((p) => ({ latitude: p.latitude, longitude: p.longitude })) } });
  }
  if (!rt.mission.started) steps.push({ command: "START_MISSION" });
  if (rt.flight.launched) return steps;
  steps.push({ command: "LAUNCH_DRONE" });
  steps.push({ command: "CHANGE_MODE", arguments: { value: SEARCH_MODE } });
  return steps;
}

/** RTL also works after a confirmed person: the core takes off again and flies home. */
export function canReturnHome(env: TelemetryEnvelope | null): boolean {
  const rt = env?.coreProcess.ready ? env.core?.runtime : undefined;
  return !!rt && !rt.mission.finished && (rt.flight.launched || rt.mission.waitingforhelp);
}

export function canLand(env: TelemetryEnvelope | null): boolean {
  const rt = env?.coreProcess.ready ? env.core?.runtime : undefined;
  return !!rt && rt.flight.launched;
}

export interface AircraftView {
  source: "q500" | "core";
  latitude: number | null;
  longitude: number | null;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  mode: string | null;
  batteryPct: number | null;
  voltage: number | null;
}

/** Best available aircraft state: live Q500 telemetry first, then the mission computer. */
export function aircraftView(env: TelemetryEnvelope | null): AircraftView | null {
  const rt = env?.coreProcess.ready ? env.core?.runtime : undefined;
  const q = env?.links.q500.source === "live" ? env.q500 : null;
  if (q) {
    return { source: "q500", latitude: q.latitude, longitude: q.longitude, altitude: q.altitudeM, speed: q.groundSpeedMs, heading: q.yawDeg, mode: rt?.flight.mode ?? null, batteryPct: null, voltage: q.voltageV };
  }
  if (rt) {
    return { source: "core", latitude: rt.drone.latitude, longitude: rt.drone.longitude, altitude: rt.flight.altitude, speed: rt.flight.speed, heading: rt.drone.heading ?? null, mode: rt.flight.mode, batteryPct: rt.battery.percentage, voltage: null };
  }
  return null;
}

/** Great-circle distance in metres. */
export function distanceM(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
