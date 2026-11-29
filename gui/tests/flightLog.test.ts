import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FlightLogPlayer } from "../bridge/flightlog/flightLogPlayer";
import { parseTelemetryCsv } from "../bridge/flightlog/parseTelemetryCsv";
import { generateSyntheticSampleCsv } from "../bridge/flightlog/syntheticSample";
import { GUI_ROOT } from "./helpers/paths";

// Hand-written rows on the header verified against a public Q500 log
// (empty first column name, timestamps like 20150713 14:01:15:313).
const CSV = readFileSync(path.join(GUI_ROOT, "tests", "fixtures", "flightlog", "Telemetry_handwritten.csv"), "utf8");
const T0 = Date.UTC(2026, 10, 29, 10, 0, 0, 0);

describe("parseTelemetryCsv", () => {
  it("parses the Yuneec header with its empty first column name", () => {
    const out = parseTelemetryCsv(CSV);
    expect(out.columns[0]).toBe("");
    expect(out.frames).toHaveLength(6);
    expect(out.frames[0]).toMatchObject({ timestamp: "20261129 10:00:00:000", timeMs: T0, voltageV: 11.8, fMode: 16, fModeLabel: "Ready to Start", gpsUsed: true, satellitesNum: 14, gpsAccH: 1.9 });
    expect(out.frames[5]!.fModeLabel).toBe("RTH Coming Home");
    expect(out.medianDtMs).toBe(400);
  });

  it("gives null for a column the log does not have and lists it as missing", () => {
    const lines = CSV.trim().split("\n").map((l) => l.split(",").filter((_, i) => i !== 1).join(","));
    const out = parseTelemetryCsv(lines.join("\n"));
    expect(out.missing).toContain("fsk_rssi");
    expect(out.frames[0]!.fskRssiDbm).toBeNull();
    expect(out.frames[0]!.voltageV).toBe(11.8);
  });

  it("handles CRLF line endings and drops a trailing partial line", () => {
    const crlf = CSV.trim().split("\n").join("\r\n") + "\r\n20261129 10:00:02:400,-50,11";
    expect(parseTelemetryCsv(crlf).frames).toHaveLength(6);
  });

  it("rejects a file that is not a Yuneec telemetry log", () => {
    expect(() => parseTelemetryCsv("a,b\n1,2\n")).toThrow(/Telemetry/);
  });
});

describe("FlightLogPlayer", () => {
  it("computes duration from timestamps, not from the row count", () => {
    const player = new FlightLogPlayer();
    const state = player.load("Telemetry_handwritten.csv", CSV);
    expect(state.stats).toMatchObject({ durationSec: 2, maxAltitudeM: 12.1, minVoltageV: 11.6, maxSpeedMs: 6, errorRows: 2, medianDtMs: 400 });
  });

  it("plays back in log time, and twice as fast at 2x", () => {
    const player = new FlightLogPlayer();
    player.load("Telemetry_handwritten.csv", CSV);
    player.control({ playing: true }, 0);
    player.tick(1999);
    expect(player.state().currentIndex).toBe(4);
    player.tick(2000);
    expect(player.state().currentIndex).toBe(5);

    const fast = new FlightLogPlayer();
    fast.load("Telemetry_handwritten.csv", CSV);
    fast.control({ playing: true, speedMultiplier: 2 }, 0);
    fast.tick(999);
    expect(fast.state().currentIndex).toBe(4);
    fast.tick(1000);
    expect(fast.state().currentIndex).toBe(5);
  });

  it("stops at the last row instead of looping", () => {
    const player = new FlightLogPlayer();
    player.load("Telemetry_handwritten.csv", CSV);
    player.control({ playing: true }, 0);
    player.tick(5000);
    player.tick(9000);
    expect(player.state()).toMatchObject({ currentIndex: 5, playing: false });
  });

  it("exposes no Q500 link until a log is loaded, then a replay link", () => {
    const player = new FlightLogPlayer();
    expect(player.link(0).source).toBe("none");
    player.load("Telemetry_handwritten.csv", CSV);
    expect(player.link(0)).toMatchObject({ source: "replay", connected: true });
    expect(player.link(0).detail).toMatch(/Telemetry_handwritten\.csv/);
  });

  it("labels the bundled sample as a synthetic replay, not a real flight", () => {
    const player = new FlightLogPlayer();
    player.load("Synthetic_Q500_sample.csv", generateSyntheticSampleCsv(), { synthetic: true });
    expect(player.state().synthetic).toBe(true);
    expect(player.link(0).detail).toMatch(/SYNTHETIC SAMPLE/);
  });
});
