import { afterEach, describe, expect, it } from "vitest";
import { startCore, type CoreHarness } from "./helpers/coreHarness";

const HOME = { latitude: 25.276987, longitude: 55.296249 };
const METERS_PER_DEG_LAT = 111320;
const north = (meters: number) => ({ latitude: HOME.latitude + meters / METERS_PER_DEG_LAT, longitude: HOME.longitude });
const metersFromHome = (p: { latitude: number; longitude: number }) => {
  const dLat = (p.latitude - HOME.latitude) * METERS_PER_DEG_LAT;
  const dLon = (p.longitude - HOME.longitude) * METERS_PER_DEG_LAT * Math.cos((HOME.latitude * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
};

let core: CoreHarness | null = null;
afterEach(async () => {
  await core?.stop();
  core = null;
});

describe("MANAR core motion model (feat/core-motion-model)", () => {
  it("starts the aircraft at the configured home base, not at 0,0", async () => {
    core = await startCore();
    const rt = core.runtime();
    expect(rt.drone.latitude).toBeCloseTo(HOME.latitude, 6);
    expect(rt.drone.longitude).toBeCloseTo(HOME.longitude, 6);
  });

  it("plans the route from the aircraft position, so the transit distance is local", async () => {
    core = await startCore();
    const rt = await core.send({
      command: "SET_SEARCH_LOCATIONS",
      arguments: { optimize: true, locations: [north(300)] },
    });
    // 300 m out + 300 m back, not ~6,560 km from Null Island.
    expect(rt.search.planned_route_distance_m).toBeGreaterThan(590);
    expect(rt.search.planned_route_distance_m).toBeLessThan(610);
  });

  it("moves toward the destination at the mode speed without overshooting", async () => {
    core = await startCore();
    const target = north(200);
    await core.send({ command: "SET_SEARCH_LOCATIONS", arguments: { optimize: false, locations: [target] } });
    await core.send({ command: "START_MISSION" });
    await core.send({ command: "LAUNCH_DRONE" });
    await core.send({ command: "CHANGE_MODE", arguments: { value: 2 } });
    const moved = await core.waitFor((rt) => metersFromHome(rt.drone) >= 12, 5000);
    expect(moved.drone.longitude).toBeCloseTo(HOME.longitude, 6);
    expect(moved.drone.latitude).toBeLessThan(target.latitude);
    // Active speed is 8 m/s and the tick is 0.5 s: never more than 4 m per tick.
    const first = metersFromHome(moved.drone);
    const later = await core.waitFor((rt) => metersFromHome(rt.drone) > first, 2000);
    expect(metersFromHome(later.drone) - first).toBeLessThanOrEqual(4.01);
  });

  it("finishes the lawnmower sweep, returns home and marks the mission finished", async () => {
    core = await startCore({ search_width: 10, search_height: 10, row_spacing: 10 });
    await core.send({ command: "SET_SEARCH_LOCATIONS", arguments: { optimize: false, locations: [north(30)] } });
    await core.send({ command: "START_MISSION" });
    await core.send({ command: "LAUNCH_DRONE" });
    await core.send({ command: "CHANGE_MODE", arguments: { value: 2 } });
    const searched = await core.waitFor((rt) => rt.mission.isdestinationhome === true, 20_000);
    expect(searched.search.current_location_id).toBe(1);
    const done = await core.waitFor((rt) => rt.mission.finished === true, 10_000);
    expect(done.mission.finished).toBe(true);
  });

  it("rejects a command with a wrong argument type without killing the daemon", async () => {
    core = await startCore();
    const rt = await core.send({ command: "CHANGE_MODE", arguments: { value: "Quick" } });
    expect(core.alive()).toBe(true);
    expect(rt.flight.mode).toBe("Stall");
    expect(core.logs()).toMatch(/rejected/i);
  });

  it("rejects a search location without a longitude without aborting", async () => {
    core = await startCore();
    await core.send({ command: "SET_SEARCH_LOCATIONS", arguments: { optimize: true, locations: [{ latitude: 25.3 }] } });
    expect(core.alive()).toBe(true);
    expect(core.runtime().search.plan_locked).toBe(false);
  });
});
