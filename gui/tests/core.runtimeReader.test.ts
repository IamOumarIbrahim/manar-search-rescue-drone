import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RuntimeReader } from "../bridge/core/runtimeReader";

const VALID = {
  battery: { mode: "normal", percentage: 88.5 },
  components: {},
  control: { last_processed_command: 3 },
  destination: { latitude: 1, longitude: 2 },
  drone: { latitude: 25.1, longitude: 55.2 },
  flight: { altitude: 10, launched: true, mode: "Hover", speed: 0 },
  mission: { enroute: false, finished: false, isdestinationhome: false, last_saved_latitude: 0, last_saved_longitude: 0, rescueefound: false, started: false, waitingforhelp: false },
  search: { current_location_id: 0, destination_searched: false, optimization_enabled: false, plan_locked: false, planned_route_distance_m: 0, planning_mode: "none", total_locations: 0 },
};

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "rt-"));
  file = path.join(dir, "runtime.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("RuntimeReader", () => {
  it("returns null before the core has written anything", () => {
    expect(new RuntimeReader(dir).read().runtime).toBeNull();
  });

  it("keeps the last good snapshot when the core is mid-write (torn or empty file)", () => {
    const reader = new RuntimeReader(dir);
    writeFileSync(file, JSON.stringify(VALID));
    expect(reader.read().runtime?.battery.percentage).toBe(88.5);
    writeFileSync(file, '{"battery": {"mode": "nor');
    utimesSync(file, new Date(), new Date(Date.now() + 1000));
    expect(reader.read().runtime?.battery.percentage).toBe(88.5);
    writeFileSync(file, "");
    utimesSync(file, new Date(), new Date(Date.now() + 2000));
    expect(reader.read().runtime?.control.last_processed_command).toBe(3);
  });

  it("rejects a parseable file that is missing core sections", () => {
    const reader = new RuntimeReader(dir);
    writeFileSync(file, JSON.stringify({ control: { last_processed_command: 1 } }));
    expect(reader.read().runtime).toBeNull();
  });

  it("measures the core tick rate from distinct runtime.json modification times", () => {
    const reader = new RuntimeReader(dir);
    writeFileSync(file, JSON.stringify(VALID));
    const t0 = Date.now() / 1000;
    for (let i = 0; i < 5; i++) {
      utimesSync(file, t0 + i * 0.5, t0 + i * 0.5);
      reader.read();
    }
    expect(reader.measuredTickHz()).toBeCloseTo(2, 1);
  });
});

describe("RuntimeReader.resetRate", () => {
  it("forgets samples from before a core restart so the rate is not dragged down by the downtime", () => {
    const reader = new RuntimeReader(dir);
    writeFileSync(file, JSON.stringify(VALID));
    const t0 = Date.now() / 1000;
    for (let i = 0; i < 4; i++) {
      utimesSync(file, t0 + i * 0.5, t0 + i * 0.5);
      reader.read();
    }
    reader.resetRate();
    expect(reader.measuredTickHz()).toBeNull();
    for (let i = 0; i < 4; i++) {
      utimesSync(file, t0 + 30 + i * 0.5, t0 + 30 + i * 0.5);
      reader.read();
    }
    expect(reader.measuredTickHz()).toBeCloseTo(2, 1);
  });
});
