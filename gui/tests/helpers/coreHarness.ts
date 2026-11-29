// Test-only harness: runs the real MANAR control binary in a throwaway
// sandbox (configs copied, runtime/ private) and talks to it through the
// same JSON files the operator terminal uses.
import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONTROL_BIN, CORE_DIR } from "./paths";

export interface CoreHarness {
  dir: string;
  proc: ChildProcess;
  alive(): boolean;
  runtime(): any;
  logs(): string;
  write(command: Record<string, unknown>): number;
  send(command: Record<string, unknown>): Promise<any>;
  waitFor(predicate: (rt: any) => boolean, timeoutMs?: number): Promise<any>;
  stop(): Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function startCore(configOverrides: Record<string, unknown> = {}): Promise<CoreHarness> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "manar-core-test-"));
  cpSync(path.join(CORE_DIR, "configs"), path.join(dir, "configs"), { recursive: true });
  mkdirSync(path.join(dir, "runtime"));
  const slotFile = path.join(dir, "configs", "slot1", "config.json");
  const slot = JSON.parse(readFileSync(slotFile, "utf8"));
  writeFileSync(slotFile, JSON.stringify({ ...slot, ...configOverrides }, null, 4));
  writeFileSync(path.join(dir, "configs", "activeconfig.json"), JSON.stringify({ slot: 1 }));

  const proc = spawn(CONTROL_BIN, [], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
  proc.stdout?.resume();
  proc.stderr?.resume();
  let nextId = 0;

  const runtimeFile = path.join(dir, "runtime", "runtime.json");
  const harness: CoreHarness = {
    dir,
    proc,
    alive: () => proc.exitCode === null && proc.signalCode === null,
    runtime() {
      for (let i = 0; i < 20; i++) {
        try {
          return JSON.parse(readFileSync(runtimeFile, "utf8"));
        } catch {
          // control truncates then rewrites the file; retry a torn read
        }
      }
      return null;
    },
    logs: () => (existsSync(path.join(dir, "runtime", "logs.txt")) ? readFileSync(path.join(dir, "runtime", "logs.txt"), "utf8") : ""),
    write(command) {
      nextId += 1;
      const file = path.join(dir, "runtime", "commands.json");
      writeFileSync(`${file}.tmp`, JSON.stringify({ id: nextId, ...command }));
      renameSync(`${file}.tmp`, file);
      return nextId;
    },
    async send(command) {
      const id = harness.write(command);
      return harness.waitFor((rt) => (rt?.control?.last_processed_command ?? 0) >= id, 4000);
    },
    async waitFor(predicate, timeoutMs = 10_000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (!harness.alive()) throw new Error(`control exited (code ${proc.exitCode}, signal ${proc.signalCode})`);
        const rt = harness.runtime();
        if (rt && predicate(rt)) return rt;
        await sleep(100);
      }
      throw new Error(`timed out after ${timeoutMs} ms; last runtime: ${JSON.stringify(harness.runtime())}`);
    },
    async stop() {
      if (harness.alive()) {
        proc.kill("SIGTERM");
        await new Promise((r) => proc.once("exit", r));
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };

  await harness.waitFor((rt) => rt?.control !== undefined, 5000);
  return harness;
}
