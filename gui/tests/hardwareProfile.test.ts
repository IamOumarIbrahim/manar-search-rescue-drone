import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadHardwareProfile } from "../bridge/hardwareProfile";

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "hw-"));
  mkdirSync(path.join(root, "config"));
  writeFileSync(path.join(root, "config", "hardware.example.json"), JSON.stringify({ model: "TYPHOON Q500 4K", airframeSerial: "<airframe serial>", st10Serial: "<ST10+ serial>", cgo3Mac: "<CGO3 MAC>" }));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("loadHardwareProfile", () => {
  it("uses the git-ignored local file when it exists", () => {
    writeFileSync(path.join(root, "config", "hardware.local.json"), JSON.stringify({ model: "TYPHOON Q500 4K", airframeSerial: "ABC123", st10Serial: "XYZ9", cgo3Mac: "00:11:22:33:44:55" }));
    expect(loadHardwareProfile(root)).toMatchObject({ source: "local", airframeSerial: "ABC123" });
  });

  it("falls back to the committed placeholder example", () => {
    expect(loadHardwareProfile(root)).toMatchObject({ source: "example", airframeSerial: null });
  });

  it("reports a broken local file and keeps the example", () => {
    writeFileSync(path.join(root, "config", "hardware.local.json"), "{ broken");
    const profile = loadHardwareProfile(root);
    expect(profile.source).toBe("example");
    expect(profile.error).toMatch(/hardware\.local\.json/);
  });
});
