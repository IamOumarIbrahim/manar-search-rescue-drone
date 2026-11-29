import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveRepoRoot } from "../bridge/repoRoot";

let tmp: string;
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

function fakeRepo(root: string): void {
  mkdirSync(path.join(root, "core", "apps"), { recursive: true });
  writeFileSync(path.join(root, "core", "apps", "control.cpp"), "");
}

describe("resolveRepoRoot", () => {
  it("uses the parent folder when gui/ lives inside the MANAR repo", () => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "repo-"));
    fakeRepo(tmp);
    expect(resolveRepoRoot(path.join(tmp, "gui"), {})).toBe(tmp);
  });

  it("falls back to a sibling manar-search-rescue-drone checkout", () => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "repo-"));
    fakeRepo(path.join(tmp, "manar-search-rescue-drone"));
    expect(resolveRepoRoot(path.join(tmp, "gui"), {})).toBe(path.join(tmp, "manar-search-rescue-drone"));
  });

  it("prefers MANAR_REPO when it is set", () => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "repo-"));
    fakeRepo(tmp);
    expect(resolveRepoRoot("/elsewhere/gui", { MANAR_REPO: tmp })).toBe(tmp);
  });
});
