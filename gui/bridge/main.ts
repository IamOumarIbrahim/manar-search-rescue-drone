// Entry point: the only bridge module with side effects (listening, child processes).
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { createBridgeDeps } from "./deps.js";
import { resolveRepoRoot } from "./repoRoot.js";

const GUI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolveRepoRoot(GUI_ROOT);
const PORT = Number(process.env.MANAR_BRIDGE_PORT ?? 4310);
const HOST = "127.0.0.1";

const deps = createBridgeDeps({
  guiRoot: GUI_ROOT,
  coreDir: path.join(REPO_ROOT, "core"),
  assetsDir: path.join(REPO_ROOT, "assets"),
  clientDist: path.join(GUI_ROOT, "client", "dist"),
  modelPath: path.join(REPO_ROOT, "perception", "vision", "models", "yolo11n.onnx"),
  devSimulators: process.env.MANAR_DEV_SIM === "1",
});
const { app, attachWs, broadcast, close } = createApp(deps);
const server = http.createServer(app);
attachWs(server);

let timer: NodeJS.Timeout | null = null;

server.on("error", (err) => {
  console.error(`[bridge] cannot listen on ${HOST}:${PORT}: ${err.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, async () => {
  console.log(`[bridge] listening on http://${HOST}:${PORT} (localhost only)`);
  deps.log.add("BRIDGE", "INFO", `Bridge listening on ${HOST}:${PORT}`);
  timer = setInterval(broadcast, 250);
  try {
    await deps.core.supervisor.start();
    deps.log.add("CORE", "INFO", "MANAR core started (simulation, 500 ms tick)");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[bridge] MANAR core not started: ${msg}`);
    deps.log.add("CORE", "CRITICAL", `MANAR core not started: ${msg}`);
  }
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[bridge] ${signal}: shutting down`);
  if (timer) clearInterval(timer);
  close();
  server.closeAllConnections();
  await deps.dispose();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("exit", () => deps.killNow());
