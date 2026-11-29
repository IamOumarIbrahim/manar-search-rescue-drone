import path from "node:path";
import type { ManarConfigSlot } from "../../shared/contracts.js";
import { CommandQueue } from "./commandQueue.js";
import { ConfigStore, type SlotNumber } from "./configStore.js";
import { LogTail } from "./logTail.js";
import { RuntimeReader, type RuntimeSnapshot } from "./runtimeReader.js";
import { ensureSandbox, type CoreSandbox } from "./sandbox.js";
import { CoreSupervisor, type SupervisorOptions } from "./supervisor.js";

export interface CoreService {
  sandbox: CoreSandbox;
  supervisor: CoreSupervisor;
  reader: RuntimeReader;
  logs: LogTail;
  config: ConfigStore;
  queue: CommandQueue;
  snapshot(): RuntimeSnapshot;
  /** Active slot config, or null if the configs cannot be read at all. */
  activeConfig(): { slot: SlotNumber; config: ManarConfigSlot; error: string | null } | null;
}

export function createCoreService(opts: {
  guiRoot: string;
  coreDir: string;
  /** Defaults to the sandbox's configs link (the MANAR repo's core/configs). */
  configsDir?: string;
  supervisor?: SupervisorOptions;
  commandReadyTimeoutMs?: number;
}): CoreService {
  const sandbox = ensureSandbox(opts.guiRoot, opts.coreDir);
  const supervisor = new CoreSupervisor(sandbox, opts.supervisor);
  const reader = new RuntimeReader(sandbox.runtimeDir);
  const config = new ConfigStore(opts.configsDir ?? sandbox.configsDir);
  const queue = new CommandQueue({
    commandsFile: path.join(sandbox.runtimeDir, "commands.json"),
    readRuntime: () => reader.read().runtime,
    isReady: () => supervisor.isReady(),
    readyTimeoutMs: opts.commandReadyTimeoutMs,
  });
  supervisor.on("ready", () => reader.resetRate());
  return {
    sandbox,
    supervisor,
    reader,
    logs: new LogTail(path.join(sandbox.runtimeDir, "logs.txt")),
    config,
    queue,
    snapshot: () => reader.read(),
    activeConfig: () => {
      try {
        return config.active();
      } catch {
        return null;
      }
    },
  };
}
