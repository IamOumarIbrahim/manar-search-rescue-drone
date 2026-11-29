import { describe, expect, it } from "vitest";
import { deriveMissionStage, type MissionStage } from "../shared/missionStage";
import { runtimeFixture } from "./helpers/runtimeFixture";

const CFG = { launch_altitude: 10 };

describe("deriveMissionStage", () => {
  const rows: Array<[string, Parameters<typeof runtimeFixture>[0], number, MissionStage]> = [
    ["finished mission", { mission: { started: true, finished: true, isdestinationhome: true } }, 0, "COMPLETE"],
    ["near home but still flying", { mission: { started: true, finished: true, isdestinationhome: true }, flight: { launched: true, altitude: 10, mode: "Active" } }, 0, "RETURN_TO_HOME"],
    ["returning home", { mission: { started: true, isdestinationhome: true }, flight: { launched: true } }, 0, "RETURN_TO_HOME"],
    ["waiting for help after a confirmed rescuee", { mission: { started: true, waitingforhelp: true } }, 0, "MARK_OR_GUIDE"],
    ["rescuee flag set", { mission: { started: true, rescueefound: true } }, 0, "MARK_OR_GUIDE"],
    ["candidate pending while hovering", { mission: { started: true, enroute: true }, flight: { launched: true, mode: "Hover", altitude: 10 } }, 1, "HOVER_AND_VERIFY"],
    ["candidate pending while inspecting", { mission: { started: true, enroute: true }, flight: { launched: true, mode: "Inspect", altitude: 10 } }, 2, "APPROACH"],
    ["candidate pending while transiting", { mission: { started: true, enroute: true }, flight: { launched: true, mode: "Active", altitude: 10 } }, 1, "DETECT"],
    ["airborne and enroute", { mission: { started: true, enroute: true }, flight: { launched: true, mode: "Active", altitude: 10 } }, 0, "SEARCH"],
    ["airborne below launch altitude", { flight: { launched: true, mode: "Hover", altitude: 4 } }, 0, "CLIMB"],
    ["airborne with no mission", { flight: { launched: true, mode: "Hover", altitude: 10 } }, 0, "TAKEOFF"],
    ["mission started but not launched", { mission: { started: true, enroute: true } }, 0, "STANDBY"],
    ["idle on the ground", {}, 0, "STANDBY"],
  ];

  it.each(rows)("%s", (_label, patch, pending, expected) => {
    expect(deriveMissionStage(runtimeFixture(patch), CFG, pending)).toBe(expected);
  });
});
