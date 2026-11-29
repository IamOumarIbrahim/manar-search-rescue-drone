// Starts the real bridge app (no core process) on an ephemeral port.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createApp } from "../../bridge/app";
import { createBridgeDeps, type BridgeDeps } from "../../bridge/deps";
import { CORE_DIR, GUI_ROOT } from "./paths";

export interface BridgeHarness {
  base: string;
  port: number;
  deps: BridgeDeps;
  broadcast(): void;
  configsDir: string;
  close(): Promise<void>;
}

/** devSimulators: true enables the CGO3 simulator, training videos and the synthetic FlightLog (development only). */
export async function startBridge(opts: { devSimulators?: boolean } = {}): Promise<BridgeHarness> {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "bridge-"));
  const configsDir = path.join(tmp, "configs-copy");
  cpSync(path.join(CORE_DIR, "configs"), configsDir, { recursive: true });
  const deps = createBridgeDeps({ guiRoot: tmp, coreDir: CORE_DIR, configsDir, assetsDir: path.join(path.dirname(CORE_DIR), "assets"), clientDist: path.join(GUI_ROOT, "client", "dist-missing"), modelPath: path.join(path.dirname(CORE_DIR), "perception", "vision", "models", "yolo11n.onnx"), detectorEnabled: false, whsniffPath: "/nonexistent/whsniff", devSimulators: opts.devSimulators ?? false, cgo3: { heartbeatMs: 0, timeoutMs: 300 } });
  const { app, attachWs, broadcast, close: closeApp } = createApp(deps);
  const server = http.createServer(app);
  attachWs(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    port,
    deps,
    broadcast,
    configsDir,
    async close() {
      closeApp();
      await deps.dispose();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(tmp, { recursive: true, force: true });
    },
  };
}

export function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
}
