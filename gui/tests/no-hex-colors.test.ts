import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GUI_ROOT } from "./helpers/paths";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.(tsx?|jsx?)$/.test(name) ? [full] : [];
  });
}

describe("client components", () => {
  it("use design tokens, never hard-coded hex colours (light mode depends on it)", () => {
    const offenders = files(path.join(GUI_ROOT, "client", "src", "components")).flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .map((line, i) => ({ file: path.relative(GUI_ROOT, file), line: i + 1, text: line.trim() }))
        .filter((l) => /#[0-9a-fA-F]{3,8}\b/.test(l.text)),
    );
    expect(offenders).toEqual([]);
  });
});
