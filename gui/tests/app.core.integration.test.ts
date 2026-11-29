import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postJson, startBridge, type BridgeHarness } from "./helpers/bridgeHarness";

let b: BridgeHarness;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const state = async () => (await fetch(`${b.base}/api/state`)).json();
const HOME = { latitude: 25.276987, longitude: 55.296249 };
const metersFromHome = (p: { latitude: number; longitude: number }) =>
  Math.hypot((p.latitude - HOME.latitude) * 111320, (p.longitude - HOME.longitude) * 111320 * Math.cos((HOME.latitude * Math.PI) / 180));

beforeAll(async () => {
  b = await startBridge();
  await b.deps.core.supervisor.start();
});
afterAll(async () => {
  await b.close();
});

describe("bridge with the real MANAR core", () => {
  it("measures the core tick rate even when no browser is connected", async () => {
    for (let i = 0; i < 14; i++) {
      b.broadcast();
      await sleep(100);
    }
    const env = await state();
    expect(env.core.measuredTickHz).toBeGreaterThan(1.5);
    expect(env.core.measuredTickHz).toBeLessThan(2.5);
    expect(env.links.core.detail).toMatch(/Hz/);
  });

  it("runs Lock, Start, Launch and Active sent back to back, and the aircraft moves", async () => {
    const sends = [
      { command: "SET_SEARCH_LOCATIONS", arguments: { optimize: true, locations: [{ latitude: HOME.latitude + 300 / 111320, longitude: HOME.longitude }] } },
      { command: "START_MISSION" },
      { command: "LAUNCH_DRONE" },
      { command: "CHANGE_MODE", arguments: { value: 2 } },
    ].map((cmd) => postJson(`${b.base}/api/core/command`, cmd).then((r) => r.json()));
    const statuses = await Promise.all(sends);
    expect(statuses.map((s) => s.outcome)).toEqual(["acked_applied", "acked_applied", "acked_applied", "acked_applied"]);
    let env = await state();
    for (let i = 0; i < 30 && metersFromHome(env.core.runtime.drone) < 8; i++) {
      await sleep(100);
      env = await state();
    }
    expect(metersFromHome(env.core.runtime.drone)).toBeGreaterThanOrEqual(8);
    expect(env.core.runtime.drone.heading).toBeCloseTo(0, 0);
  });

  it("confirms an operator-flagged candidate once the mission runs", async () => {
    const cand = await (await postJson(`${b.base}/api/detections/flag`, {})).json();
    expect(cand.position.source).toBe("live");
    const res = await postJson(`${b.base}/api/detections/${cand.id}/review`, { decision: "approved" });
    expect(res.status).toBe(200);
    const env = await state();
    expect(env.core.runtime.mission.waitingforhelp).toBe(true);
    expect(env.detections.find((d: { id: string }) => d.id === cand.id).status).toBe("approved");
  });
});
