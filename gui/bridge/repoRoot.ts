import { existsSync } from "node:fs";
import path from "node:path";

/**
 * The MANAR repository root: MANAR_REPO if set, else the parent of gui/
 * (gui/ inside the repo), else a sibling manar-search-rescue-drone checkout.
 */
export function resolveRepoRoot(guiRoot: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env.MANAR_REPO) return path.resolve(env.MANAR_REPO);
  const parent = path.resolve(guiRoot, "..");
  if (existsSync(path.join(parent, "core", "apps", "control.cpp"))) return parent;
  return path.join(parent, "manar-search-rescue-drone");
}
