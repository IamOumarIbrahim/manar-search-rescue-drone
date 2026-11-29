import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CoreSandbox } from "./sandbox.js";

export interface CoreExit {
  code: number | null;
  signal: string | null;
  at: number;
}

export interface CoreProcessState {
  running: boolean;
  ready: boolean;
  pid: number | null;
  startedAt: number | null;
  lastExit: CoreExit | null;
  error: string | null;
  /** Last lines the process printed (stdout and stderr), for diagnostics. */
  output: string[];
}

export interface SupervisorOptions {
  readyTimeoutMs?: number;
  stopTimeoutMs?: number;
}

/**
 * Owns the MANAR control process. Restarts only on request: after a crash the
 * operator sees CORE DOWN and chooses to restart.
 */
export class CoreSupervisor extends EventEmitter {
  private child: ChildProcess | null = null;
  private readonly st: CoreProcessState = {
    running: false,
    ready: false,
    pid: null,
    startedAt: null,
    lastExit: null,
    error: null,
    output: [],
  };
  private readonly readyTimeoutMs: number;
  private readonly stopTimeoutMs: number;

  constructor(
    private readonly sandbox: CoreSandbox,
    opts: SupervisorOptions = {},
  ) {
    super();
    this.readyTimeoutMs = opts.readyTimeoutMs ?? 5000;
    this.stopTimeoutMs = opts.stopTimeoutMs ?? 3000;
  }

  get state(): CoreProcessState {
    return { ...this.st, output: [...this.st.output] };
  }

  isReady(): boolean {
    return this.st.running && this.st.ready;
  }

  async start(): Promise<void> {
    if (this.st.running) return;
    if (!existsSync(this.sandbox.binary)) {
      this.st.error = `MANAR control binary not found at ${this.sandbox.binary}. Run npm run core:build.`;
      throw new Error(this.st.error);
    }

    await this.stopOrphan();
    const spawnedAt = Date.now();
    const child = spawn(this.sandbox.binary, [], { cwd: this.sandbox.cwd, stdio: ["ignore", "pipe", "pipe"] });
    this.child = child;
    if (child.pid) writeFileSync(this.pidFile, String(child.pid));
    Object.assign(this.st, { running: true, ready: false, pid: child.pid ?? null, startedAt: spawnedAt, error: null });

    const capture = (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (!line.trim()) continue;
        this.st.output.push(line.trim());
        if (this.st.output.length > 50) this.st.output.shift();
      }
    };
    child.stdout?.on("data", capture);
    child.stderr?.on("data", capture);
    child.on("error", (err) => {
      this.st.error = err.message;
    });
    child.on("exit", (code, signal) => {
      if (child.pid && this.readPidFile() === child.pid) rmSync(this.pidFile, { force: true });
      if (this.child !== child) return;
      this.child = null;
      Object.assign(this.st, { running: false, ready: false, pid: null, lastExit: { code, signal, at: Date.now() } });
      this.emit("exit", this.st.lastExit);
    });

    const runtimeFile = path.join(this.sandbox.runtimeDir, "runtime.json");
    const deadline = spawnedAt + this.readyTimeoutMs;
    while (Date.now() < deadline) {
      if (this.child !== child) {
        const exit = this.st.lastExit;
        throw new Error(`MANAR control exited during startup (code ${exit?.code ?? "?"}, signal ${exit?.signal ?? "none"})`);
      }
      if (writtenSince(runtimeFile, spawnedAt)) {
        this.st.ready = true;
        this.emit("ready");
        return;
      }
      await sleep(25);
    }
    await this.stop();
    this.st.error = `MANAR control did not become ready within ${this.readyTimeoutMs} ms`;
    throw new Error(this.st.error);
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), this.stopTimeoutMs);
    await exited;
    clearTimeout(timer);
  }

  async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }

  private get pidFile(): string {
    return path.join(this.sandbox.cwd, "control.pid");
  }

  private readPidFile(): number | null {
    try {
      const pid = Number(readFileSync(this.pidFile, "utf8").trim());
      return Number.isInteger(pid) && pid > 0 ? pid : null;
    } catch {
      return null;
    }
  }

  /**
   * A bridge that was killed hard (SIGKILL, crash) leaves its control process
   * running in the sandbox. Two cores would both process commands.json, so
   * stop that orphan first. Only a process running our control binary is touched.
   */
  private async stopOrphan(): Promise<void> {
    const pid = this.readPidFile();
    if (pid === null || pid === this.child?.pid) return;
    const procCmdline = `/proc/${pid}/cmdline`;
    let isOurCore = false;
    try {
      isOurCore = existsSync(procCmdline) ? readFileSync(procCmdline, "utf8").includes(this.sandbox.binary) : false;
    } catch {
      isOurCore = false;
    }
    if (isOurCore) {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // already gone
      }
      for (let i = 0; i < 40 && isAlive(pid); i++) await sleep(50);
      if (isAlive(pid)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // already gone
        }
      }
      this.st.output.push(`Stopped an orphaned MANAR core (pid ${pid}) left by a previous bridge.`);
    }
    rmSync(this.pidFile, { force: true });
  }

  /** Synchronous kill for process-exit handlers. */
  killNow(): void {
    this.child?.kill("SIGTERM");
  }
}

function writtenSince(file: string, sinceMs: number): boolean {
  try {
    return statSync(file).mtimeMs >= sinceMs;
  } catch {
    return false;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
