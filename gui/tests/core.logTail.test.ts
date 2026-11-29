import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LogTail, parseCoreLogLine } from "../bridge/core/logTail";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "log-"));
  file = path.join(dir, "logs.txt");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("parseCoreLogLine", () => {
  it("splits a logEvent line into time, subsystem, level and message", () => {
    expect(parseCoreLogLine("[14:02:03] [BATTERY] [WARN] Battery below 30% | battery-save mode triggered", 0)).toMatchObject({
      timestamp: "14:02:03",
      subsystem: "BATTERY",
      level: "WARN",
      message: "Battery below 30% | battery-save mode triggered",
    });
  });

  it("treats a raw COMMAND line as a CORE entry and a rejection as a warning", () => {
    expect(parseCoreLogLine("[14:02:04] COMMAND: RTL executed", 1)).toMatchObject({ subsystem: "CORE", level: "INFO", message: "COMMAND: RTL executed" });
    expect(parseCoreLogLine("[14:02:05] COMMAND: CHANGE_MODE rejected (type_error)", 2)).toMatchObject({ level: "WARN" });
  });
});

describe("LogTail", () => {
  it("returns only lines appended since the previous read", () => {
    writeFileSync(file, "[10:00:00] Control Launched\n");
    const tail = new LogTail(file);
    expect(tail.readNew().map((e) => e.message)).toEqual(["Control Launched"]);
    expect(tail.readNew()).toEqual([]);
    appendFileSync(file, "[10:00:01] [NAV] [INFO] Destination set\n");
    expect(tail.readNew().map((e) => e.subsystem)).toEqual(["NAV"]);
  });

  it("holds back a partial line until its newline arrives", () => {
    writeFileSync(file, "[10:00:00] [MISSION] [INFO] half");
    const tail = new LogTail(file);
    expect(tail.readNew()).toEqual([]);
    appendFileSync(file, " written\n");
    expect(tail.readNew().map((e) => e.message)).toEqual(["half written"]);
  });

  it("restarts from the top with fresh ids after the core truncates the file", () => {
    writeFileSync(file, "[10:00:00] Control Launched\n[10:00:01] [NAV] [INFO] a\n");
    const tail = new LogTail(file);
    const before = tail.readNew();
    writeFileSync(file, "[11:00:00] Control Launched\n");
    const after = tail.readNew();
    expect(after.map((e) => e.timestamp)).toEqual(["11:00:00"]);
    expect(before.map((e) => e.id)).not.toContain(after[0]!.id);
  });
});

describe("log ids across bridge restarts", () => {
  it("never reuses an id for a line read by a new bridge session", async () => {
    writeFileSync(file, "[10:00:00] Control Launched\n");
    const first = new LogTail(file).readNew();
    const second = new LogTail(file).readNew();
    expect(first[0]!.id).not.toBe(second[0]!.id);
    const { BridgeLog } = await import("../bridge/bridgeLog");
    expect(new BridgeLog().add("BRIDGE", "INFO", "a").id).not.toBe(new BridgeLog().add("BRIDGE", "INFO", "a").id);
  });
});
