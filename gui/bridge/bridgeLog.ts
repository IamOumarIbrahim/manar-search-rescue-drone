import { randomUUID } from "node:crypto";
import type { LogEntry } from "../shared/contracts.js";

const RING = 300;

/** Merged operator log: bridge events plus the core's logs.txt lines. */
export class BridgeLog {
  private readonly ring: LogEntry[] = [];
  private pending: LogEntry[] = [];
  private seq = 0;
  private readonly session = randomUUID().slice(0, 8);

  add(subsystem: string, level: LogEntry["level"], message: string): LogEntry {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const entry: LogEntry = {
      id: `bridge-${this.session}-${++this.seq}`,
      timestamp: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
      subsystem,
      level,
      message,
    };
    this.push(entry);
    return entry;
  }

  ingest(entries: LogEntry[]): void {
    for (const e of entries) this.push(e);
  }

  /** Entries added since the last drain (for the WebSocket push). */
  drain(): LogEntry[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  recent(limit = RING): LogEntry[] {
    return this.ring.slice(-limit);
  }

  private push(entry: LogEntry): void {
    this.ring.push(entry);
    if (this.ring.length > RING) this.ring.shift();
    this.pending.push(entry);
    if (this.pending.length > RING) this.pending.shift();
  }
}
