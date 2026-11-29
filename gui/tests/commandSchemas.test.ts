import { describe, expect, it } from "vitest";
import { checkPreconditions, CommandValidationError, effectApplied, parseCommand } from "../shared/commandSchemas";
import { runtimeFixture } from "./helpers/runtimeFixture";

const CFG = { maximum_altitude: 2000 };

describe("parseCommand", () => {
  it("strips a client-supplied id so only the bridge assigns command ids", () => {
    expect(parseCommand({ id: 999, command: "RTL" }, CFG)).toEqual({ command: "RTL" });
  });

  it("rejects CHANGE_MODE with a mode name instead of the 1-4 integer the core expects", () => {
    expect(() => parseCommand({ command: "CHANGE_MODE", arguments: { value: "Quick" } }, CFG)).toThrow(CommandValidationError);
    expect(parseCommand({ command: "CHANGE_MODE", arguments: { value: 3 } }, CFG)).toEqual({ command: "CHANGE_MODE", arguments: { value: 3 } });
  });

  it("bounds CHANGE_ALTITUDE by the active slot's maximum altitude", () => {
    expect(() => parseCommand({ command: "CHANGE_ALTITUDE", arguments: { value: 2400 } }, CFG)).toThrow(/2000/);
    expect(() => parseCommand({ command: "CHANGE_ALTITUDE", arguments: { value: -1 } }, CFG)).toThrow(CommandValidationError);
    expect(parseCommand({ command: "CHANGE_ALTITUDE", arguments: { value: 120 } }, CFG)).toEqual({ command: "CHANGE_ALTITUDE", arguments: { value: 120 } });
  });

  it("requires 1 to 500 search locations with valid coordinates", () => {
    const loc = { latitude: 25.3, longitude: 55.3 };
    expect(() => parseCommand({ command: "SET_SEARCH_LOCATIONS", arguments: { optimize: true, locations: [] } }, CFG)).toThrow(CommandValidationError);
    expect(() => parseCommand({ command: "SET_SEARCH_LOCATIONS", arguments: { optimize: true, locations: Array(501).fill(loc) } }, CFG)).toThrow(CommandValidationError);
    expect(() => parseCommand({ command: "SET_SEARCH_LOCATIONS", arguments: { optimize: true, locations: [{ latitude: 91, longitude: 55 }] } }, CFG)).toThrow(CommandValidationError);
    expect(() => parseCommand({ command: "SET_SEARCH_LOCATIONS", arguments: { optimize: true, locations: [{ latitude: 25.3 }] } }, CFG)).toThrow(CommandValidationError);
  });

  it("only accepts the 11 known payload components", () => {
    expect(() => parseCommand({ command: "CHANGE_COMPONENT", arguments: { component: "laser", enabled: true } }, CFG)).toThrow(CommandValidationError);
    expect(() => parseCommand({ command: "CHANGE_COMPONENTS", arguments: { components: [], enabled: true } }, CFG)).toThrow(CommandValidationError);
  });

  it("rejects unknown commands", () => {
    expect(() => parseCommand({ command: "SELF_DESTRUCT" }, CFG)).toThrow(CommandValidationError);
    expect(() => parseCommand(null, CFG)).toThrow(CommandValidationError);
  });
});

describe("checkPreconditions", () => {
  it("blocks START_MISSION until a search plan is locked", () => {
    expect(checkPreconditions({ command: "START_MISSION" }, runtimeFixture())).toMatch(/lock a search plan/i);
    expect(checkPreconditions({ command: "START_MISSION" }, runtimeFixture({ search: { plan_locked: true } }))).toBeNull();
  });

  it("blocks editing a locked plan and confirming a rescuee before the mission starts", () => {
    const loc = { latitude: 1, longitude: 1 };
    expect(checkPreconditions({ command: "SET_SEARCH_LOCATIONS", arguments: { optimize: true, locations: [loc] } }, runtimeFixture({ search: { plan_locked: true } }))).toMatch(/locked/i);
    expect(checkPreconditions({ command: "RESCUEE_FOUND" }, runtimeFixture())).toMatch(/start the mission/i);
  });

  it("blocks launching twice and stopping an aircraft that is not airborne", () => {
    expect(checkPreconditions({ command: "LAUNCH_DRONE" }, runtimeFixture({ flight: { launched: true } }))).toMatch(/airborne/i);
    expect(checkPreconditions({ command: "STOP_FLIGHT" }, runtimeFixture())).toMatch(/not airborne/i);
  });

  it("refuses everything until the core has reported state", () => {
    expect(checkPreconditions({ command: "RTL" }, null)).toMatch(/not reported/i);
  });
});

describe("effectApplied", () => {
  it("checks CHANGE_MODE against the mode name the core reports", () => {
    expect(effectApplied({ command: "CHANGE_MODE", arguments: { value: 2 } }, runtimeFixture({ flight: { mode: "Active" } }))).toBe(true);
    expect(effectApplied({ command: "CHANGE_MODE", arguments: { value: 2 } }, runtimeFixture({ flight: { mode: "Hover" } }))).toBe(false);
  });

  it("checks SET_SEARCH_LOCATIONS by lock state and location count", () => {
    const cmd = { command: "SET_SEARCH_LOCATIONS" as const, arguments: { optimize: true, locations: [{ latitude: 1, longitude: 1 }, { latitude: 2, longitude: 2 }] } };
    expect(effectApplied(cmd, runtimeFixture({ search: { plan_locked: true, total_locations: 2 } }))).toBe(true);
    expect(effectApplied(cmd, runtimeFixture({ search: { plan_locked: false, total_locations: 0 } }))).toBe(false);
  });

  it("checks TRANSMIT_INFO by the saved position matching the aircraft", () => {
    const rt = runtimeFixture({ drone: { latitude: 25.1, longitude: 55.1 }, mission: { last_saved_latitude: 25.1, last_saved_longitude: 55.1 } });
    expect(effectApplied({ command: "TRANSMIT_INFO" }, rt)).toBe(true);
    expect(effectApplied({ command: "TRANSMIT_INFO" }, runtimeFixture({ drone: { latitude: 25.1, longitude: 55.1 } }))).toBe(false);
  });
});
