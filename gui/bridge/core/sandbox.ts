import { existsSync, lstatSync, mkdirSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * The MANAR control binary resolves configs/ and runtime/ relative to its
 * working directory. Running it from this sandbox keeps the git-tracked
 * core/runtime/*.json files in the MANAR repo untouched, while configs/ stays
 * the same source of truth that setup.exe edits (it is a symlink).
 */
export interface CoreSandbox {
  cwd: string;
  runtimeDir: string;
  configsDir: string;
  binary: string;
}

export function ensureSandbox(guiRoot: string, coreDir: string): CoreSandbox {
  const cwd = path.join(guiRoot, ".runtime", "core");
  const runtimeDir = path.join(cwd, "runtime");
  const configsLink = path.join(cwd, "configs");
  const configsTarget = path.join(coreDir, "configs");
  mkdirSync(runtimeDir, { recursive: true });

  const linkExists = existsSync(configsLink) || isDanglingLink(configsLink);
  if (linkExists && lstatSync(configsLink).isSymbolicLink()) {
    const current = path.resolve(cwd, readlinkSync(configsLink));
    if (current !== path.resolve(configsTarget)) {
      unlinkSync(configsLink);
      createDirLink(configsTarget, configsLink);
    }
  } else if (!linkExists) {
    createDirLink(configsTarget, configsLink);
  }

  seed(path.join(runtimeDir, "commands.json"), "{}");
  seed(path.join(runtimeDir, "search_locations.json"), JSON.stringify({ locations: [] }, null, 4));

  return {
    cwd,
    runtimeDir,
    configsDir: configsLink,
    binary: path.join(coreDir, "build", process.platform === "win32" ? "control.exe" : "control"),
  };
}

function seed(file: string, content: string): void {
  if (!existsSync(file)) writeFileSync(file, content);
}

function isDanglingLink(p: string): boolean {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function createDirLink(target: string, link: string): void {
  if (process.platform === "win32") {
    symlinkSync(path.resolve(target), link, "junction");
  } else {
    symlinkSync(path.relative(path.dirname(link), target), link, "dir");
  }
}
