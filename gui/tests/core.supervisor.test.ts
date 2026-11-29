import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RuntimeReader } from "../bridge/core/runtimeReader";
import { ensureSandbox, type CoreSandbox } from "../bridge/core/sandbox";
import { CoreSupervisor } from "../bridge/core/supervisor";
import { CORE_DIR } from "./helpers/paths";

let tmp: string;
let sup: CoreSupervisor | null = null;
afterEach(async () => {
  await sup?.stop();
  sup = null;
  rmSync(tmp, { recursive: true, force: true });
});

function sandboxWithScript(script: string): CoreSandbox {
  tmp = mkdtempSync(path.join(os.tmpdir(), "sup-"));
  const sb = ensureSandbox(tmp, CORE_DIR);
  const bin = path.join(tmp, "fake-control.sh");
  writeFileSync(bin, `#!/bin/sh\n${script}\n`);
  chmodSync(bin, 0o755);
  return { ...sb, binary: bin };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("CoreSupervisor", () => {
  it("reports a death by signal (SIGABRT) instead of losing it", async () => {
    const sb = sandboxWithScript(`echo '{}' > runtime/runtime.json\nsleep 0.3\nkill -ABRT $$`);
    sup = new CoreSupervisor(sb);
    const exited = new Promise((r) => sup!.once("exit", r));
    await sup.start();
    await exited;
    expect(sup.state.running).toBe(false);
    expect(sup.state.lastExit?.signal).toBe("SIGABRT");
  });

  it("rejects start when the control binary is missing", async () => {
    const sb = sandboxWithScript("true");
    sup = new CoreSupervisor({ ...sb, binary: path.join(tmp, "nope") });
    await expect(sup.start()).rejects.toThrow(/not found/i);
    expect(sup.state.error).toMatch(/not found/i);
  });

  it("gives up and kills a process that never writes runtime.json", async () => {
    const sb = sandboxWithScript("sleep 10");
    sup = new CoreSupervisor(sb, { readyTimeoutMs: 600 });
    await expect(sup.start()).rejects.toThrow(/did not become ready/i);
    await sleep(100);
    expect(sup.state.running).toBe(false);
  });

  it("runs the real control binary and the reader measures about 2 Hz", async () => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "sup-"));
    const sb = ensureSandbox(tmp, CORE_DIR);
    sup = new CoreSupervisor(sb);
    await sup.start();
    expect(sup.isReady()).toBe(true);
    const reader = new RuntimeReader(sb.runtimeDir);
    for (let i = 0; i < 30; i++) {
      reader.read();
      await sleep(100);
    }
    expect(reader.read().runtime?.control.last_processed_command).toBe(0);
    const hz = reader.measuredTickHz();
    expect(hz).not.toBeNull();
    expect(hz!).toBeGreaterThan(1.6);
    expect(hz!).toBeLessThan(2.4);
    await sup.stop();
    expect(sup.state.running).toBe(false);
  });
});

describe("CoreSupervisor orphan handling", () => {
  it("stops a core left running in the sandbox by a bridge that died, before starting its own", async () => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "sup-"));
    const sb = ensureSandbox(tmp, CORE_DIR);
    const first = new CoreSupervisor(sb);
    await first.start();
    const orphanPid = first.state.pid!;
    sup = new CoreSupervisor(sb); // a new bridge; the first never called stop()
    await sup.start();
    const alive = (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    await sleep(100);
    expect(alive(orphanPid)).toBe(false);
    expect(sup.state.running).toBe(true);
  });
});
