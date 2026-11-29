// Rebuilds the MANAR control binary when any core source is newer than it,
// so integration tests never run against a stale build.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { CONTROL_BIN, CORE_DIR, GUI_ROOT } from "./helpers/paths";

function newestSourceMtime(dir: string): number {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) newest = Math.max(newest, newestSourceMtime(full));
    else if (/\.(cpp|hpp)$/.test(entry.name)) newest = Math.max(newest, statSync(full).mtimeMs);
  }
  return newest;
}

export default function setup(): void {
  const sourcesMtime = Math.max(newestSourceMtime(path.join(CORE_DIR, "apps")), newestSourceMtime(path.join(CORE_DIR, "system")));
  if (existsSync(CONTROL_BIN) && statSync(CONTROL_BIN).mtimeMs >= sourcesMtime) return;
  const result = spawnSync(process.execPath, [path.join(GUI_ROOT, "scripts", "core-build.mjs")], { stdio: "inherit" });
  if (result.status !== 0) throw new Error("core build failed; integration tests cannot run");
}
