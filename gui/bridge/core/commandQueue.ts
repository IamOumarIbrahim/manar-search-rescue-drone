import { EventEmitter } from "node:events";
import { renameSync, writeFileSync } from "node:fs";
import {
  CommandValidationError,
  checkPreconditions,
  effectApplied,
  parseCommand,
} from "../../shared/commandSchemas.js";
import type { CommandStatus, ManarCommandPayload, ManarConfigSlot, ManarRuntimeState } from "../../shared/contracts.js";

export interface CommandQueueOptions {
  commandsFile: string;
  /** Latest good runtime.json (RuntimeReader.read().runtime). */
  readRuntime: () => ManarRuntimeState | null;
  isReady: () => boolean;
  readyTimeoutMs?: number;
  ackTimeoutMs?: number;
  pollMs?: number;
}

const RECENT_LIMIT = 50;

/**
 * The core reads one commands.json per 500 ms tick, so a second write inside a
 * tick replaces the first. This queue writes one command at a time and waits
 * for runtime.control.last_processed_command before writing the next.
 */
export class CommandQueue extends EventEmitter {
  private chain: Promise<void> = Promise.resolve();
  private lastAssignedId = 0;
  private seq = 0;
  private readonly statuses: CommandStatus[] = [];
  private readonly readyTimeoutMs: number;
  private readonly ackTimeoutMs: number;
  private readonly pollMs: number;

  constructor(private readonly opts: CommandQueueOptions) {
    super();
    this.readyTimeoutMs = opts.readyTimeoutMs ?? 10_000;
    this.ackTimeoutMs = opts.ackTimeoutMs ?? 3000;
    this.pollMs = opts.pollMs ?? 50;
  }

  /** Validates an untrusted body, then queues it. Invalid input settles at once as rejected_invalid. */
  submit(body: unknown, cfg: Pick<ManarConfigSlot, "maximum_altitude">): Promise<CommandStatus> {
    let cmd: ManarCommandPayload;
    try {
      cmd = parseCommand(body, cfg);
    } catch (err) {
      const status = this.track(commandName(body));
      const note = err instanceof CommandValidationError ? err.issues.join("; ") : String(err);
      return Promise.resolve(this.settle(status, "rejected_invalid", note));
    }
    return this.enqueue(cmd);
  }

  enqueue(cmd: ManarCommandPayload): Promise<CommandStatus> {
    const status = this.track(cmd.command);
    return new Promise((resolve) => {
      this.chain = this.chain.then(async () => {
        try {
          resolve(await this.run(status, cmd));
        } catch (err) {
          resolve(this.settle(status, "timeout", err instanceof Error ? err.message : String(err)));
        }
      });
    });
  }

  recent(limit = 20): CommandStatus[] {
    return this.statuses.slice(0, limit).map((s) => ({ ...s }));
  }

  private async run(status: CommandStatus, cmd: ManarCommandPayload): Promise<CommandStatus> {
    if (!(await this.waitUntil(() => this.opts.isReady(), this.readyTimeoutMs))) {
      return this.settle(status, "timeout", `MANAR core not ready within ${this.readyTimeoutMs / 1000} s; command not sent.`);
    }

    const before = this.opts.readRuntime();
    const blocked = checkPreconditions(cmd, before);
    if (blocked) return this.settle(status, "rejected_precondition", blocked);

    const id = Math.max(this.lastAssignedId, before?.control.last_processed_command ?? 0) + 1;
    this.lastAssignedId = id;
    status.id = id;
    const tmp = `${this.opts.commandsFile}.tmp`;
    writeFileSync(tmp, JSON.stringify({ id, ...cmd }, null, 4));
    renameSync(tmp, this.opts.commandsFile);
    this.emit("update", { ...status });

    let acked: ManarRuntimeState | null = null;
    const ok = await this.waitUntil(() => {
      const rt = this.opts.readRuntime();
      if (rt && rt.control.last_processed_command >= id) acked = rt;
      return acked !== null;
    }, this.ackTimeoutMs);
    if (!ok || !acked) {
      return this.settle(status, "timeout", `No acknowledgement from the MANAR core within ${this.ackTimeoutMs / 1000} s.`);
    }
    return effectApplied(cmd, acked)
      ? this.settle(status, "acked_applied", null)
      : this.settle(status, "acked_no_effect", "The core acknowledged the command but its state did not change.");
  }

  private track(command: string): CommandStatus {
    const status: CommandStatus = {
      seq: ++this.seq,
      id: null,
      command,
      outcome: "pending",
      note: null,
      enqueuedAt: new Date().toISOString(),
      settledAt: null,
    };
    this.statuses.unshift(status);
    if (this.statuses.length > RECENT_LIMIT) this.statuses.length = RECENT_LIMIT;
    this.emit("update", { ...status });
    return status;
  }

  private settle(status: CommandStatus, outcome: CommandStatus["outcome"], note: string | null): CommandStatus {
    status.outcome = outcome;
    status.note = note;
    status.settledAt = new Date().toISOString();
    this.emit("update", { ...status });
    return { ...status };
  }

  private async waitUntil(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      if (predicate()) return true;
      if (Date.now() >= deadline) return false;
      await new Promise((r) => setTimeout(r, this.pollMs));
    }
  }
}

function commandName(body: unknown): string {
  if (body && typeof body === "object" && typeof (body as { command?: unknown }).command === "string") {
    return (body as { command: string }).command.slice(0, 40);
  }
  return "INVALID";
}
