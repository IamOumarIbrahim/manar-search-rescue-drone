import { describe, expect, it } from "vitest";
import type { LinkStatus, TelemetryEnvelope } from "../shared/contracts";
import { canLand, canReturnHome, linkState, missionPhase, pickAlert, startSteps } from "../client/src/logic/cockpit";

const link = (over: Partial<LinkStatus> = {}): LinkStatus => ({ source: "live", connected: true, lastUpdateMs: 1, stale: false, detail: "", ...over });

interface EnvOptions {
  launched?: boolean;
  started?: boolean;
  locked?: boolean;
  finished?: boolean;
  waiting?: boolean;
  battery?: string;
  pct?: number;
  pending?: number;
  coreDown?: boolean;
  coreStarting?: boolean;
  camera?: Partial<LinkStatus>;
  q500?: Partial<LinkStatus>;
}

function env(o: EnvOptions = {}): TelemetryEnvelope {
  const coreUp = !o.coreDown && !o.coreStarting;
  return {
    links: {
      core: link(),
      cgo3: link(o.camera),
      video: link({ source: "none", connected: false }),
      q500: link({ source: "none", connected: false, ...o.q500 }),
    },
    coreProcess: {
      running: !o.coreDown,
      ready: coreUp,
      lastExit: o.coreDown ? { code: null, signal: "SIGABRT", at: 1 } : null,
      error: null,
    },
    core: coreUp
      ? {
          runtime: {
            flight: { launched: o.launched ?? false, altitude: 0, mode: "Hover", speed: 0 },
            battery: { mode: o.battery ?? "normal", percentage: o.pct ?? 90 },
            mission: { started: o.started ?? false, finished: o.finished ?? false, waitingforhelp: o.waiting ?? false, isdestinationhome: false, enroute: false, rescueefound: false },
            search: { plan_locked: o.locked ?? false, current_location_id: 0, total_locations: 0 },
          },
        }
      : null,
    detections: Array.from({ length: o.pending ?? 0 }, (_, i) => ({ id: `c${i}`, status: "pending_review" })),
  } as unknown as TelemetryEnvelope;
}

describe("linkState", () => {
  it("reduces a link to one status dot", () => {
    expect(linkState(null)).toBe("off");
    expect(linkState(link({ source: "none", connected: false }))).toBe("off");
    expect(linkState(link({ connected: false }))).toBe("bad");
    expect(linkState(link({ stale: true }))).toBe("warn");
    expect(linkState(link({ source: "replay" }))).toBe("replay");
    expect(linkState(link())).toBe("ok");
  });
});

describe("pickAlert", () => {
  it("shows nothing when all is well", () => {
    expect(pickAlert(env(), "open")).toBeNull();
  });

  it("puts a lost bridge above everything", () => {
    expect(pickAlert(env({ pending: 2 }), "closed")).toMatchObject({ kind: "bridge", severity: "critical" });
  });

  it("reports a crashed mission computer", () => {
    expect(pickAlert(env({ coreDown: true }), "open")).toMatchObject({ kind: "core", severity: "critical" });
  });

  it("puts a battery emergency above a pending candidate and counts the rest", () => {
    expect(pickAlert(env({ battery: "emergencyLandTriggered", pct: 7.5, pending: 2 }), "open")).toMatchObject({ kind: "emergencyLand", detail: "8%", others: 1 });
  });

  it("asks for review of pending candidates", () => {
    expect(pickAlert(env({ pending: 2 }), "open")).toMatchObject({ kind: "candidate", severity: "critical", detail: "2" });
  });

  it("reports an unreachable camera only while flying", () => {
    expect(pickAlert(env({ camera: { connected: false } }), "open")).toBeNull();
    expect(pickAlert(env({ launched: true, camera: { connected: false } }), "open")).toMatchObject({ kind: "cameraLost", severity: "caution" });
  });

  it("reports stale live aircraft telemetry", () => {
    expect(pickAlert(env({ q500: { source: "live", connected: true, stale: true } }), "open")).toMatchObject({ kind: "telemetryLost" });
  });
});

describe("missionPhase", () => {
  it("follows the core's flags", () => {
    expect(missionPhase(null)).toBe("offline");
    expect(missionPhase(env({ coreStarting: true }))).toBe("offline");
    expect(missionPhase(env())).toBe("plan");
    expect(missionPhase(env({ locked: true }))).toBe("ready");
    expect(missionPhase(env({ locked: true, started: true }))).toBe("ready");
    expect(missionPhase(env({ locked: true, started: true, launched: true }))).toBe("flight");
    expect(missionPhase(env({ started: true, waiting: true }))).toBe("holding");
    expect(missionPhase(env({ finished: true }))).toBe("done");
    // The core sets "finished" inside the home radius, before the aircraft is down.
    expect(missionPhase(env({ finished: true, launched: true }))).toBe("flight");
  });
});

describe("startSteps", () => {
  const pts = [
    { latitude: 25.1, longitude: 55.1 },
    { latitude: 25.2, longitude: 55.2 },
  ];

  it("locks the plan, starts, takes off and starts moving in one go", () => {
    expect(startSteps(env(), pts, true)).toEqual([
      { command: "SET_SEARCH_LOCATIONS", arguments: { optimize: true, locations: pts } },
      { command: "START_MISSION" },
      { command: "LAUNCH_DRONE" },
      { command: "CHANGE_MODE", arguments: { value: 2 } },
    ]);
  });

  it("skips the steps the core has already done", () => {
    expect(startSteps(env({ locked: true }), [], true).map((c) => c.command)).toEqual(["START_MISSION", "LAUNCH_DRONE", "CHANGE_MODE"]);
    expect(startSteps(env({ locked: true, started: true }), [], true).map((c) => c.command)).toEqual(["LAUNCH_DRONE", "CHANGE_MODE"]);
    expect(startSteps(env({ locked: true, started: true, launched: true }), [], true)).toEqual([]);
  });

  it("needs search points before it can lock a plan", () => {
    expect(startSteps(env(), [], true)).toEqual([]);
  });
});

describe("flight actions", () => {
  it("allows return home in flight and from a confirmed person, land only in flight", () => {
    expect(canReturnHome(env())).toBe(false);
    expect(canReturnHome(env({ launched: true, started: true }))).toBe(true);
    expect(canReturnHome(env({ started: true, waiting: true }))).toBe(true);
    expect(canReturnHome(env({ finished: true }))).toBe(false);
    expect(canLand(env({ finished: true, launched: true }))).toBe(true);
    expect(canLand(env({ launched: true }))).toBe(true);
    expect(canLand(env({ waiting: true }))).toBe(false);
  });
});
