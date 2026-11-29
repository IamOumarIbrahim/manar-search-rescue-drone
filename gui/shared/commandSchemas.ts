import { z } from "zod";
import {
  MANAR_COMPONENTS,
  type ManarCommandPayload,
  type ManarComponentName,
  type ManarConfigSlot,
  type ManarRuntimeState,
} from "./contracts.js";

/** Thrown when an operator command does not match what the MANAR core accepts. */
export class CommandValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid command: ${issues.join("; ")}`);
    this.name = "CommandValidationError";
  }
}

const latitude = z.number().finite().min(-90).max(90);
const longitude = z.number().finite().min(-180).max(180);
const component = z.enum(MANAR_COMPONENTS as unknown as [ManarComponentName, ...ManarComponentName[]]);
const noArgs = (name: string) => z.object({ command: z.literal(name) });

/** Zod schema for the 13 commands control.cpp understands, bounded by the active config slot. */
export function commandSchema(cfg: Pick<ManarConfigSlot, "maximum_altitude">) {
  return z.discriminatedUnion("command", [
    z.object({
      command: z.literal("SET_SEARCH_LOCATIONS"),
      arguments: z.object({
        optimize: z.boolean(),
        locations: z.array(z.object({ latitude, longitude })).min(1).max(500),
      }),
    }),
    noArgs("START_MISSION"),
    noArgs("LAUNCH_DRONE"),
    z.object({
      command: z.literal("CHANGE_MODE"),
      arguments: z.object({ value: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]) }),
    }),
    z.object({
      command: z.literal("CHANGE_ALTITUDE"),
      arguments: z.object({
        value: z
          .number()
          .finite()
          .min(0)
          .max(cfg.maximum_altitude, { message: `Altitude must be at most ${cfg.maximum_altitude} m (active slot limit)` }),
      }),
    }),
    z.object({ command: z.literal("CHANGE_DEST"), arguments: z.object({ latitude, longitude }) }),
    noArgs("STOP_FLIGHT"),
    z.object({ command: z.literal("CHANGE_COMPONENT"), arguments: z.object({ component, enabled: z.boolean() }) }),
    z.object({
      command: z.literal("CHANGE_COMPONENTS"),
      arguments: z.object({ components: z.array(component).min(1).max(MANAR_COMPONENTS.length), enabled: z.boolean() }),
    }),
    noArgs("RESCUEE_FOUND"),
    noArgs("TRANSMIT_INFO"),
    noArgs("RTL"),
    noArgs("RESET_MISSION"),
  ]);
}

/** Validates an untrusted command body. Unknown keys, including a client-supplied id, are dropped. */
export function parseCommand(body: unknown, cfg: Pick<ManarConfigSlot, "maximum_altitude">): ManarCommandPayload {
  const result = commandSchema(cfg).safeParse(body);
  if (!result.success) {
    throw new CommandValidationError(
      result.error.issues.map((issue) => `${issue.path.length ? issue.path.join(".") : "command"}: ${issue.message}`),
    );
  }
  return result.data as ManarCommandPayload;
}

/**
 * Mirrors the core's own rejections (which it acknowledges silently) so the
 * operator gets the reason immediately. Returns null when the command may run.
 */
export function checkPreconditions(cmd: ManarCommandPayload, rt: ManarRuntimeState | null): string | null {
  if (!rt) return "The MANAR core has not reported state yet.";
  switch (cmd.command) {
    case "SET_SEARCH_LOCATIONS":
      return rt.search.plan_locked ? "The search plan is locked. Reset the mission to edit it." : null;
    case "START_MISSION":
      if (!rt.search.plan_locked) return "Lock a search plan first.";
      return rt.mission.started ? "The mission has already started." : null;
    case "LAUNCH_DRONE":
      return rt.flight.launched ? "The simulated aircraft is already airborne." : null;
    case "STOP_FLIGHT":
      return rt.flight.launched ? null : "The simulated aircraft is not airborne.";
    case "RESCUEE_FOUND":
      return rt.mission.started ? null : "Start the mission before confirming a rescuee.";
    default:
      return null;
  }
}

const MODE_NAMES = ["Quick", "Active", "Inspect", "Hover"] as const;
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;

/** True when the runtime snapshot shows the command's intended effect. */
export function effectApplied(cmd: ManarCommandPayload, rt: ManarRuntimeState): boolean {
  switch (cmd.command) {
    case "SET_SEARCH_LOCATIONS":
      return rt.search.plan_locked && rt.search.total_locations === cmd.arguments.locations.length;
    case "START_MISSION":
      return rt.mission.started;
    case "LAUNCH_DRONE":
      return rt.flight.launched;
    case "CHANGE_MODE":
      return rt.flight.mode === MODE_NAMES[cmd.arguments.value - 1];
    case "CHANGE_ALTITUDE":
      return near(rt.flight.altitude, cmd.arguments.value, 1e-9);
    case "CHANGE_DEST":
      return near(rt.destination.latitude, cmd.arguments.latitude) && near(rt.destination.longitude, cmd.arguments.longitude);
    case "STOP_FLIGHT":
      return !rt.flight.launched;
    case "CHANGE_COMPONENT":
      return rt.components[cmd.arguments.component] === cmd.arguments.enabled;
    case "CHANGE_COMPONENTS":
      return cmd.arguments.components.every((c) => rt.components[c] === cmd.arguments.enabled);
    case "RESCUEE_FOUND":
      return rt.mission.waitingforhelp;
    case "TRANSMIT_INFO":
      return near(rt.mission.last_saved_latitude, rt.drone.latitude, 1e-9) && near(rt.mission.last_saved_longitude, rt.drone.longitude, 1e-9) && (rt.mission.last_saved_latitude !== 0 || rt.mission.last_saved_longitude !== 0);
    case "RTL":
      return rt.mission.isdestinationhome;
    case "RESET_MISSION":
      return !rt.mission.started && !rt.search.plan_locked;
  }
}
