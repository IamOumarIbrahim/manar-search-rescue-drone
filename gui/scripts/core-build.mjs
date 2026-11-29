// Builds the MANAR C++ control daemon with the command from core/README.md.
// Output: ../manar-search-rescue-drone/core/build/control (control.exe on Windows).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// gui/ inside the MANAR repo, or a sibling manar-search-rescue-drone checkout (same rule as bridge/repoRoot.ts).
const guiRoot = path.join(here, "..");
const repoRoot = process.env.MANAR_REPO
  ? path.resolve(process.env.MANAR_REPO)
  : existsSync(path.join(guiRoot, "..", "core", "apps", "control.cpp"))
    ? path.resolve(guiRoot, "..")
    : path.resolve(guiRoot, "..", "manar-search-rescue-drone");
const coreDir = path.resolve(process.env.MANAR_CORE_DIR ?? path.join(repoRoot, "core"));
const output = path.join("build", process.platform === "win32" ? "control.exe" : "control");

if (!existsSync(path.join(coreDir, "apps", "control.cpp"))) {
  console.error(`[core:build] MANAR core not found at ${coreDir}`);
  process.exit(1);
}

mkdirSync(path.join(coreDir, "build"), { recursive: true });

const sources = [
  "apps/control.cpp",
  "system/shared.cpp",
  "system/flight.cpp",
  "system/components.cpp",
  "system/drone.cpp",
  "system/mission.cpp",
  "system/route_optimizer.cpp",
];
const compiler = process.env.CXX ?? "g++";
const args = ["-std=c++17", ...sources, "-I.", "-Ithird_party", "-o", output];

console.log(`[core:build] ${compiler} ${args.join(" ")}  (cwd ${coreDir})`);
const result = spawnSync(compiler, args, { cwd: coreDir, stdio: "inherit" });

if (result.error) {
  console.error(`[core:build] could not run ${compiler}: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error(`[core:build] compiler exited with ${result.status ?? result.signal}`);
  process.exit(result.status ?? 1);
}

const built = path.join(coreDir, output);
console.log(`[core:build] built ${built} (${statSync(built).size} bytes)`);
