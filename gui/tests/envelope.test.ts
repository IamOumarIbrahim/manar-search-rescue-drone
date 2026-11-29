import { describe, expect, it } from "vitest";
import { buildEnvelope, coreLink, type EnvelopeInputs } from "../bridge/envelope";
import { runtimeFixture } from "./helpers/runtimeFixture";

const NOW = 1_800_000_000_000;
const NONE = { source: "none" as const, connected: false, lastUpdateMs: null, stale: false, detail: "No Q500 link" };

function inputs(patch: Partial<EnvelopeInputs> = {}): EnvelopeInputs {
  return {
    now: NOW,
    core: {
      process: { running: true, ready: true, pid: 1, startedAt: NOW - 60_000, lastExit: null, error: null, output: [] },
      snapshot: { runtime: runtimeFixture(), searchPlan: { locations: [] }, runtimeMtimeMs: NOW - 300 },
      measuredTickHz: 2,
      config: null,
    },
    cgo3: null,
    video: null,
    q500: { frame: null, link: NONE },
    flightLog: { loaded: false, filename: null, synthetic: false, totalRows: 0, currentIndex: 0, playing: false, speedMultiplier: 1, stats: null },
    detections: [],
    detector: null,
    sniffer: null,
    commands: [],
    ...patch,
  };
}

describe("coreLink", () => {
  it("labels the core as a live system link with its measured rate", () => {
    const link = coreLink(inputs().core, NOW);
    expect(link).toMatchObject({ source: "live", connected: true, stale: false });
    expect(link.detail).toMatch(/2\.0 Hz/);
  });

  it("marks the core stale when runtime.json has not changed for over 2 s", () => {
    const core = inputs().core;
    const link = coreLink({ ...core, snapshot: { ...core.snapshot, runtimeMtimeMs: NOW - 2500 } }, NOW);
    expect(link.stale).toBe(true);
  });

  it("reports a crash with its signal when the core is down", () => {
    const core = inputs().core;
    const link = coreLink({ ...core, process: { ...core.process, running: false, ready: false, lastExit: { code: null, signal: "SIGABRT", at: NOW - 1000 } } }, NOW);
    expect(link).toMatchObject({ connected: false, source: "live" });
    expect(link.detail).toMatch(/SIGABRT/);
  });
});

describe("buildEnvelope", () => {
  it("carries no Q500 telemetry and a 'none' link when no FlightLog or sniffer feeds it", () => {
    const env = buildEnvelope(inputs());
    expect(env.q500).toBeNull();
    expect(env.links.q500.source).toBe("none");
  });

  it("never invents an aircraft position: the core's own position is passed through", () => {
    const env = buildEnvelope(inputs());
    expect(env.core?.runtime.drone).toEqual({ latitude: 25.276987, longitude: 55.296249 });
  });

  it("has a null core section until the core has written runtime.json", () => {
    const base = inputs();
    const env = buildEnvelope({ ...base, core: { ...base.core, snapshot: { runtime: null, searchPlan: { locations: [] }, runtimeMtimeMs: null } } });
    expect(env.core).toBeNull();
    expect(env.links.core.connected).toBe(true);
  });
});
