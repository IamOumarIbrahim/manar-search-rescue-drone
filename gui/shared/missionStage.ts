import type { ManarConfigSlot, ManarRuntimeState } from "./contracts.js";

/** Stages of the brand board's mission flow, plus STANDBY and COMPLETE as non-chip states. */
export type MissionStage =
  | "STANDBY"
  | "TAKEOFF"
  | "CLIMB"
  | "SEARCH"
  | "DETECT"
  | "APPROACH"
  | "HOVER_AND_VERIFY"
  | "ALERT"
  | "MARK_OR_GUIDE"
  | "RETURN_TO_HOME"
  | "COMPLETE";

/** Chips shown in the mission-state bar, in order. ALERT carries the pending-candidate badge. */
export const STAGE_CHIPS: readonly MissionStage[] = [
  "TAKEOFF",
  "CLIMB",
  "SEARCH",
  "DETECT",
  "APPROACH",
  "HOVER_AND_VERIFY",
  "ALERT",
  "MARK_OR_GUIDE",
  "RETURN_TO_HOME",
] as const;

/**
 * Derives the active stage from the core's runtime flags and the number of
 * candidates awaiting operator review. The first matching rule wins.
 */
export function deriveMissionStage(
  rt: ManarRuntimeState,
  cfg: Pick<ManarConfigSlot, "launch_altitude">,
  pendingCandidates: number,
): MissionStage {
  const { mission, flight } = rt;
  // The core sets "finished" once inside the home radius, while the aircraft may still be flying.
  if (mission.finished && !flight.launched) return "COMPLETE";
  if (mission.isdestinationhome) return "RETURN_TO_HOME";
  if (mission.waitingforhelp || mission.rescueefound) return "MARK_OR_GUIDE";
  if (pendingCandidates > 0) {
    if (flight.mode === "Hover") return "HOVER_AND_VERIFY";
    if (flight.mode === "Inspect") return "APPROACH";
    return "DETECT";
  }
  if (flight.launched && mission.enroute) return "SEARCH";
  if (flight.launched && flight.altitude < cfg.launch_altitude) return "CLIMB";
  if (flight.launched) return "TAKEOFF";
  return "STANDBY";
}
