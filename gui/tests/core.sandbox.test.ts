import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureSandbox } from "../bridge/core/sandbox";
import { CORE_DIR } from "./helpers/paths";

let tmp: string;
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe("ensureSandbox", () => {
  it("links configs to the repo and gives the core a private runtime dir", () => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "gui-root-"));
    const sb = ensureSandbox(tmp, CORE_DIR);
    expect(sb.cwd).toBe(path.join(tmp, ".runtime", "core"));
    expect(lstatSync(path.join(sb.cwd, "configs")).isSymbolicLink()).toBe(true);
    expect(realpathSync(path.join(sb.cwd, "configs"))).toBe(realpathSync(path.join(CORE_DIR, "configs")));
    expect(readFileSync(path.join(sb.runtimeDir, "commands.json"), "utf8")).toBe("{}");
    expect(JSON.parse(readFileSync(path.join(sb.runtimeDir, "search_locations.json"), "utf8"))).toEqual({ locations: [] });
    expect(sb.binary).toBe(path.join(CORE_DIR, "build", process.platform === "win32" ? "control.exe" : "control"));
  });

  it("is idempotent and never overwrites runtime files that already exist", () => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "gui-root-"));
    const first = ensureSandbox(tmp, CORE_DIR);
    writeFileSync(path.join(first.runtimeDir, "commands.json"), '{"id":7}');
    const second = ensureSandbox(tmp, CORE_DIR);
    expect(readFileSync(path.join(second.runtimeDir, "commands.json"), "utf8")).toBe('{"id":7}');
    expect(existsSync(path.join(second.cwd, "configs", "activeconfig.json"))).toBe(true);
  });
});
