import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CommandQueue } from "../bridge/core/commandQueue";
import { RuntimeReader } from "../bridge/core/runtimeReader";
import { ensureSandbox, type CoreSandbox } from "../bridge/core/sandbox";
import { CoreSupervisor } from "../bridge/core/supervisor";
import { CORE_DIR } from "./helpers/paths";

const CFG = { maximum_altitude: 2000 };
let tmp: string;
let sup: CoreSupervisor;
let sb: CoreSandbox;

function makeQueue(readyTimeoutMs = 10_000): CommandQueue {
  tmp = mkdtempSync(path.join(os.tmpdir(), "queue-"));
  sb = ensureSandbox(tmp, CORE_DIR);
  sup = new CoreSupervisor(sb);
  const reader = new RuntimeReader(sb.runtimeDir);
  return new CommandQueue({
    commandsFile: path.join(sb.runtimeDir, "commands.json"),
    readRuntime: () => reader.read().runtime,
    isReady: () => sup.isReady(),
    readyTimeoutMs,
  });
}

afterEach(async () => {
  await sup?.stop();
  rmSync(tmp, { recursive: true, force: true });
});

describe("CommandQueue against the real core", () => {
  it("runs two commands sent 10 ms apart in order, both applied", async () => {
    const queue = makeQueue();
    await sup.start();
    const lock = queue.submit({ command: "SET_SEARCH_LOCATIONS", arguments: { optimize: true, locations: [{ latitude: 25.2775, longitude: 55.2965 }] } }, CFG);
    await new Promise((r) => setTimeout(r, 10));
    const start = queue.submit({ command: "START_MISSION" }, CFG);
    const [a, b] = await Promise.all([lock, start]);
    expect(a.outcome).toBe("acked_applied");
    expect(b.outcome).toBe("acked_applied");
    expect(b.id!).toBeGreaterThan(a.id!);
  });

  it("rejects an invalid payload in the bridge so the core never sees it", async () => {
    const queue = makeQueue();
    await sup.start();
    const status = await queue.submit({ command: "CHANGE_MODE", arguments: { value: "Quick" } }, CFG);
    expect(status.outcome).toBe("rejected_invalid");
    expect(status.id).toBeNull();
    expect(readFileSync(path.join(sb.runtimeDir, "commands.json"), "utf8")).not.toContain("Quick");
    expect(sup.state.running).toBe(true);
  });

  it("rejects START_MISSION without a locked plan before writing it", async () => {
    const queue = makeQueue();
    await sup.start();
    const status = await queue.submit({ command: "START_MISSION" }, CFG);
    expect(status.outcome).toBe("rejected_precondition");
    expect(status.id).toBeNull();
  });

  it("replaces a client-supplied id with the bridge's own", async () => {
    const queue = makeQueue();
    await sup.start();
    const status = await queue.submit({ id: 999, command: "RTL" }, CFG);
    expect(status.id).toBe(1);
    expect(status.outcome).toBe("acked_applied");
  });

  it("holds a command until the core is ready instead of losing it to the startup reset", async () => {
    const queue = makeQueue();
    const pending = queue.submit({ command: "CHANGE_COMPONENT", arguments: { component: "fmcw_radar", enabled: true } }, CFG);
    await new Promise((r) => setTimeout(r, 300));
    await sup.start();
    const status = await pending;
    expect(status.outcome).toBe("acked_applied");
  });

  it("times out with a clear note when the core never becomes ready", async () => {
    const queue = makeQueue(400);
    const status = await queue.submit({ command: "RTL" }, CFG);
    expect(status.outcome).toBe("timeout");
    expect(status.note).toMatch(/not ready/i);
  });
});
