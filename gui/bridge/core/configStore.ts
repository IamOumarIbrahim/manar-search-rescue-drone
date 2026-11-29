import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseConfigSlot } from "../../shared/configSchema.js";
import type { ManarComponentName, ManarConfigSlot } from "../../shared/contracts.js";

export type SlotNumber = 1 | 2 | 3;

export interface SlotContents {
  slot: SlotNumber;
  config: ManarConfigSlot;
  batterySave: Record<ManarComponentName, number>;
}

/**
 * Reads and writes core/configs (the same files setup.exe edits). The core
 * only loads them at startup, so changes need a core restart.
 */
export class ConfigStore {
  private cachedActive: { slot: SlotNumber; config: ManarConfigSlot; stamp: string } | null = null;
  private lastErrorMessage: string | null = null;

  constructor(private readonly configsDir: string) {}

  activeSlot(): SlotNumber {
    const raw = this.readJson("activeconfig.json") as { slot?: unknown };
    return asSlot(raw.slot);
  }

  read(slot: SlotNumber): SlotContents {
    const dir = `slot${asSlot(slot)}`;
    return {
      slot,
      config: this.readJson(path.join(dir, "config.json")) as ManarConfigSlot,
      batterySave: this.readJson(path.join(dir, "batterysavemodeconfig.json")) as Record<ManarComponentName, number>,
    };
  }

  private readJson(relative: string): unknown {
    try {
      return JSON.parse(readFileSync(path.join(this.configsDir, relative), "utf8"));
    } catch (err) {
      throw new Error(`${relative}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Active slot config for the broadcast loop. Never throws: falls back to the last good copy. */
  active(): { slot: SlotNumber; config: ManarConfigSlot; error: string | null } {
    try {
      const slot = this.activeSlot();
      const file = path.join(this.configsDir, `slot${slot}`, "config.json");
      const stamp = `${slot}:${statSync(file).mtimeMs}:${statSync(path.join(this.configsDir, "activeconfig.json")).mtimeMs}`;
      if (!this.cachedActive || this.cachedActive.stamp !== stamp) {
        this.cachedActive = { slot, config: this.read(slot).config, stamp };
      }
      this.lastErrorMessage = null;
    } catch (err) {
      this.lastErrorMessage = `Could not read the active config (${describe(err)}); showing the last good copy.`;
      if (!this.cachedActive) throw err;
    }
    return { slot: this.cachedActive.slot, config: this.cachedActive.config, error: this.lastErrorMessage };
  }

  /** Validates and atomically writes one slot. Keys on disk that the GUI does not know are kept. */
  write(slot: SlotNumber, body: unknown): ManarConfigSlot {
    const validated = parseConfigSlot(body);
    const file = path.join(this.configsDir, `slot${asSlot(slot)}`, "config.json");
    const current = this.readJson(path.join(`slot${slot}`, "config.json")) as Record<string, unknown>;
    writeAtomic(file, { ...current, ...validated });
    return validated;
  }

  setActiveSlot(slot: SlotNumber): void {
    writeAtomic(path.join(this.configsDir, "activeconfig.json"), { slot: asSlot(slot) });
  }
}

function asSlot(value: unknown): SlotNumber {
  if (value === 1 || value === 2 || value === 3) return value;
  throw new Error(`Config slot must be 1, 2 or 3 (got ${JSON.stringify(value)}).`);
}

function writeAtomic(file: string, value: unknown): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 4));
  renameSync(tmp, file);
}

function describe(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.length > 160 ? `${message.slice(0, 160)}…` : message;
}
