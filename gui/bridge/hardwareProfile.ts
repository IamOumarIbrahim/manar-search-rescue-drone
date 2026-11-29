import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** This unit's identity. Serials and MAC stay in the git-ignored config/hardware.local.json. */
export interface HardwareProfile {
  source: "local" | "example";
  model: string | null;
  airframeSerial: string | null;
  st10Serial: string | null;
  cgo3Mac: string | null;
  error: string | null;
}

const FIELDS = ["model", "airframeSerial", "st10Serial", "cgo3Mac"] as const;

export function loadHardwareProfile(guiRoot: string): HardwareProfile {
  const dir = path.join(guiRoot, "config");
  let error: string | null = null;
  const local = path.join(dir, "hardware.local.json");
  if (existsSync(local)) {
    try {
      return { source: "local", ...pick(JSON.parse(readFileSync(local, "utf8"))), error: null };
    } catch (err) {
      error = `config/hardware.local.json: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  let example: Record<string, unknown> = {};
  try {
    example = JSON.parse(readFileSync(path.join(dir, "hardware.example.json"), "utf8"));
  } catch {
    example = {};
  }
  return { source: "example", ...pick(example), error };
}

function pick(raw: unknown): Pick<HardwareProfile, (typeof FIELDS)[number]> {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const value = (key: string) => {
    const v = obj[key];
    // Placeholders in the example file look like "<airframe serial>".
    return typeof v === "string" && v.trim() !== "" && !v.startsWith("<") ? v.trim() : null;
  };
  return { model: value("model"), airframeSerial: value("airframeSerial"), st10Serial: value("st10Serial"), cgo3Mac: value("cgo3Mac") };
}
