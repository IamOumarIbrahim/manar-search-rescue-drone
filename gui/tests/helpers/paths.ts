import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveRepoRoot } from "../../bridge/repoRoot";

export const GUI_ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const REPO_ROOT = resolveRepoRoot(GUI_ROOT);
export const CORE_DIR = path.join(REPO_ROOT, "core");
export const CONTROL_BIN = path.join(CORE_DIR, "build", process.platform === "win32" ? "control.exe" : "control");
export const ASSETS_DIR = path.join(REPO_ROOT, "assets");
