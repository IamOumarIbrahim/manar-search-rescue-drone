import { describe, expect, it } from "vitest";
import { ar } from "../client/src/i18n/ar";
import { en } from "../client/src/i18n/en";
import { format } from "../client/src/i18n/format";

describe("translations", () => {
  it("Arabic has exactly the English keys", () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
  });

  it("every Arabic string keeps the English placeholders", () => {
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      const want = (en[key].match(/\{\w+\}/g) ?? []).sort();
      const got = (ar[key].match(/\{\w+\}/g) ?? []).sort();
      expect({ key, got }).toEqual({ key, got: want });
    }
  });

  it("no string is empty", () => {
    for (const table of [en, ar]) for (const v of Object.values(table)) expect(v.trim().length).toBeGreaterThan(0);
  });

  it("fills placeholders and leaves unknown ones visible", () => {
    expect(format("Point {cur} of {total}", { cur: 2, total: 5 })).toBe("Point 2 of 5");
    expect(format("Hello {who}", {})).toBe("Hello {who}");
  });
});
