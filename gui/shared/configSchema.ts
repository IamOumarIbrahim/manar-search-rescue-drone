import { z } from "zod";
import type { ManarConfigSlot } from "./contracts.js";

export class ConfigValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid config slot: ${issues.join("; ")}`);
    this.name = "ConfigValidationError";
  }
}

const positive = z.number().finite().positive();
const nonNegative = z.number().finite().min(0);
const percent = z.number().finite().min(0).max(100);

/** The fields of configs/slotN/config.json and the rules the core silently relies on. */
export const configSlotSchema = z
  .object({
    slot_name: z.string().trim().min(1).max(48),
    home_base_name: z.string().trim().min(1).max(48),
    home_base_latitude: z.number().finite().min(-90).max(90),
    home_base_longitude: z.number().finite().min(-180).max(180),
    maximum_altitude: positive,
    maximum_speed: positive,
    launch_altitude: nonNegative,
    quick_speed: nonNegative,
    active_speed: nonNegative,
    inspect_speed: nonNegative,
    hover_speed: nonNegative,
    home_arrival_radius: positive,
    battery_warning: percent,
    battery_rtl_warning: percent,
    battery_emergency_rtl: percent,
    battery_emergency_land: percent,
    starting_battery_percent: z.number().finite().min(1).max(100),
    reached_radius: positive,
    search_width: positive,
    search_height: positive,
    row_spacing: positive,
  })
  .superRefine((c, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (!(c.battery_emergency_land > 0 && c.battery_emergency_land < c.battery_emergency_rtl && c.battery_emergency_rtl < c.battery_rtl_warning && c.battery_rtl_warning < c.battery_warning)) {
      issue("battery_emergency_land", "battery thresholds must satisfy 0 < emergency land < emergency RTL < RTL warning < battery-save warning <= 100");
    }
    for (const key of ["quick_speed", "active_speed", "inspect_speed", "hover_speed"] as const) {
      if (c[key] > c.maximum_speed) issue(key, `${key} (${c[key]} m/s) exceeds maximum_speed (${c.maximum_speed} m/s); the core would ignore it`);
    }
    if (c.launch_altitude > c.maximum_altitude) issue("launch_altitude", "launch_altitude exceeds maximum_altitude");
    if (c.row_spacing > c.search_height) issue("row_spacing", "row_spacing must not exceed search_height");
  });

export function parseConfigSlot(body: unknown): ManarConfigSlot {
  const result = configSlotSchema.safeParse(body);
  if (!result.success) {
    throw new ConfigValidationError(result.error.issues.map((i) => `${i.path.join(".") || "config"}: ${i.message}`));
  }
  return result.data;
}
