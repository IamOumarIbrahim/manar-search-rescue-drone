import { randomUUID } from "node:crypto";
import { closeSync, openSync, readSync, statSync } from "node:fs";
import type { LogEntry } from "../../shared/contracts.js";

const EVENT_LINE = /^\[([^\]]+)\]\s+\[([^\]]+)\]\s+\[([^\]]+)\]\s+(.*)$/;
const PLAIN_LINE = /^\[([^\]]+)\]\s+(.*)$/;
const LEVELS = new Set(["INFO", "WARN", "CRITICAL"]);

/** Parses one line of the core's runtime/logs.txt. */
export function parseCoreLogLine(line: string, seq: number, epoch = 0, session = ""): LogEntry {
  const id = `core-${session}${session ? "-" : ""}${epoch}-${seq}`;
  const event = EVENT_LINE.exec(line);
  if (event) {
    const level = (event[3] ?? "INFO").toUpperCase();
    return {
      id,
      timestamp: event[1] ?? "",
      subsystem: (event[2] ?? "CORE").toUpperCase(),
      level: (LEVELS.has(level) ? level : "INFO") as LogEntry["level"],
      message: event[4] ?? "",
    };
  }
  const plain = PLAIN_LINE.exec(line);
  const message = plain?.[2] ?? line;
  return {
    id,
    timestamp: plain?.[1] ?? "",
    subsystem: "CORE",
    level: /\brejected\b/i.test(message) ? "WARN" : "INFO",
    message,
  };
}

/** Incremental reader for a log file the core may truncate on restart. */
export class LogTail {
  private offset = 0;
  private partial = "";
  private seq = 0;
  private epoch = 0;
  /** Distinguishes this bridge session's ids from a previous session's (the client de-duplicates by id). */
  private readonly session = randomUUID().slice(0, 8);

  constructor(private readonly file: string) {}

  readNew(): LogEntry[] {
    let size: number;
    try {
      size = statSync(this.file).size;
    } catch {
      return [];
    }
    if (size < this.offset) {
      this.offset = 0;
      this.partial = "";
      this.epoch += 1;
      this.seq = 0;
    }
    if (size === this.offset) return [];

    const length = size - this.offset;
    const buffer = Buffer.alloc(length);
    const fd = openSync(this.file, "r");
    try {
      readSync(fd, buffer, 0, length, this.offset);
    } finally {
      closeSync(fd);
    }
    this.offset = size;

    const text = this.partial + buffer.toString("utf8");
    const lines = text.split(/\r?\n/);
    this.partial = lines.pop() ?? "";
    return lines
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .map((l) => parseCoreLogLine(l, this.seq++, this.epoch, this.session));
  }
}
