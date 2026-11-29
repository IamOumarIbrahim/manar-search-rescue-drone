import { cpSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfigStore } from "../bridge/core/configStore";
import { ConfigValidationError } from "../shared/configSchema";
import { CORE_DIR } from "./helpers/paths";

let dir: string;
let store: ConfigStore;
const file = (...p: string[]) => path.join(dir, ...p);
const bytes = (...p: string[]) => readFileSync(file(...p), "utf8");

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "cfg-"));
  cpSync(path.join(CORE_DIR, "configs"), dir, { recursive: true });
  writeFileSync(file("activeconfig.json"), JSON.stringify({ slot: 1 }, null, 4));
  store = new ConfigStore(dir);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("ConfigStore", () => {
  it("reads the active slot's config and battery-save table", () => {
    const { slot, config, batterySave } = store.read(1);
    expect(slot).toBe(1);
    expect(config.home_base_latitude).toBe(25.276987);
    expect(batterySave.thermal_camera).toBe(1);
  });

  it("saving slot 2 touches neither slot 1 nor the active-slot pointer", () => {
    const slot1Before = bytes("slot1", "config.json");
    const activeBefore = bytes("activeconfig.json");
    const next = { ...store.read(2).config, search_width: 250, slot_name: "Wadi sweep" };
    store.write(2, next);
    expect(JSON.parse(bytes("slot2", "config.json")).search_width).toBe(250);
    expect(bytes("slot1", "config.json")).toBe(slot1Before);
    expect(bytes("activeconfig.json")).toBe(activeBefore);
  });

  it("rejects battery thresholds that are out of order and leaves the file alone", () => {
    const before = bytes("slot1", "config.json");
    const bad = { ...store.read(1).config, battery_emergency_land: 20, battery_emergency_rtl: 15 };
    expect(() => store.write(1, bad)).toThrow(ConfigValidationError);
    expect(() => store.write(1, bad)).toThrow(/battery/i);
    expect(bytes("slot1", "config.json")).toBe(before);
  });

  it("rejects a row spacing wider than the search area and mode speeds above the speed limit", () => {
    const base = store.read(1).config;
    expect(() => store.write(1, { ...base, row_spacing: 150, search_height: 100 })).toThrow(/row_spacing/);
    expect(() => store.write(1, { ...base, quick_speed: 20, maximum_speed: 15 })).toThrow(/quick_speed/);
    expect(() => store.write(1, { ...base, launch_altitude: 3000 })).toThrow(/launch_altitude/);
  });

  it("switches the active slot only when asked", () => {
    store.setActiveSlot(3);
    expect(JSON.parse(bytes("activeconfig.json"))).toEqual({ slot: 3 });
    expect(store.activeSlot()).toBe(3);
    expect(() => store.setActiveSlot(4 as 1)).toThrow(/1, 2 or 3/);
  });

  it("keeps serving the last good active config when the file is torn, and reports the error", () => {
    expect(store.active().config.maximum_altitude).toBe(2000);
    writeFileSync(file("slot1", "config.json"), '{"slot_name": "Con');
    const later = Date.now() / 1000 + 5;
    utimesSync(file("slot1", "config.json"), later, later);
    const result = store.active();
    expect(result.config.maximum_altitude).toBe(2000);
    expect(result.error).toMatch(/slot1/);
  });

  it("keeps keys on disk that the GUI does not know about", () => {
    const withExtra = { ...JSON.parse(bytes("slot1", "config.json")), future_field: 42 };
    writeFileSync(file("slot1", "config.json"), JSON.stringify(withExtra, null, 4));
    store.write(1, { ...store.read(1).config, search_width: 120 });
    expect(JSON.parse(bytes("slot1", "config.json"))).toMatchObject({ future_field: 42, search_width: 120 });
  });
});
