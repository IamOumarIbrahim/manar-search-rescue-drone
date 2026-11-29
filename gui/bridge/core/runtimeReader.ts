import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { ManarRuntimeState, ManarSearchPlan } from "../../shared/contracts.js";

export interface RuntimeSnapshot {
  runtime: ManarRuntimeState | null;
  searchPlan: ManarSearchPlan;
  /** mtime of the last runtime.json the core wrote (ms since epoch), or null if none yet. */
  runtimeMtimeMs: number | null;
}

const RATE_WINDOW = 12;

/**
 * Reads the JSON files the core rewrites in place (truncate + write), so any
 * read can be torn. A torn or incomplete file never replaces the last good one.
 */
export class RuntimeReader {
  private lastRuntime: ManarRuntimeState | null = null;
  private lastPlan: ManarSearchPlan = { locations: [] };
  private runtimeMtime: number | null = null;
  private planMtime: number | null = null;
  private readonly mtimes: number[] = [];

  constructor(private readonly runtimeDir: string) {}

  read(): RuntimeSnapshot {
    const runtimeFile = path.join(this.runtimeDir, "runtime.json");
    const mtime = mtimeOf(runtimeFile);
    if (mtime !== null && mtime !== this.runtimeMtime) {
      const parsed = parseJson(runtimeFile);
      if (isRuntime(parsed)) {
        this.lastRuntime = parsed;
        this.runtimeMtime = mtime;
        this.recordMtime(mtime);
      }
    }

    const planFile = path.join(this.runtimeDir, "search_locations.json");
    const planMtime = mtimeOf(planFile);
    if (planMtime !== null && planMtime !== this.planMtime) {
      const parsed = parseJson(planFile) as ManarSearchPlan | null;
      if (parsed && Array.isArray(parsed.locations)) {
        this.lastPlan = parsed;
        this.planMtime = planMtime;
      }
    }

    return { runtime: this.lastRuntime, searchPlan: this.lastPlan, runtimeMtimeMs: this.runtimeMtime };
  }

  /** Ticks per second estimated from distinct runtime.json writes; null until three writes were seen. */
  measuredTickHz(): number | null {
    if (this.mtimes.length < 3) return null;
    const first = this.mtimes[0]!;
    const last = this.mtimes[this.mtimes.length - 1]!;
    const spanSeconds = (last - first) / 1000;
    if (spanSeconds <= 0) return null;
    return (this.mtimes.length - 1) / spanSeconds;
  }

  /** Drops rate samples (call when the core restarts). */
  resetRate(): void {
    this.mtimes.length = 0;
  }

  private recordMtime(mtime: number): void {
    this.mtimes.push(mtime);
    if (this.mtimes.length > RATE_WINDOW) this.mtimes.shift();
  }
}

function mtimeOf(file: string): number | null {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

function parseJson(file: string): unknown {
  try {
    const raw = readFileSync(file, "utf8");
    if (!raw.trim()) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isRuntime(value: unknown): value is ManarRuntimeState {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return ["battery", "control", "drone", "flight", "mission", "search", "components", "destination"].every(
    (key) => typeof v[key] === "object" && v[key] !== null,
  );
}
