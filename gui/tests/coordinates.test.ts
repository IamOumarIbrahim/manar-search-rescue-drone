import { describe, expect, it } from "vitest";
import { buildLawnmowerPreview, parseCoordinatesInput } from "../client/src/utils/coordinates";

describe("parseCoordinatesInput", () => {
  it("reads decimal 'lat, lon' rounded to 6 places like terminal.cpp", () => {
    expect(parseCoordinatesInput("25.3364210426, 55.3444706018")).toEqual({ lat: 25.336421, lon: 55.344471 });
  });

  it("rejects a decimal input with a third value", () => {
    expect(parseCoordinatesInput("25.3, 55.3, 9")).toBeNull();
  });

  it("reads DMS with hemisphere letters", () => {
    expect(parseCoordinatesInput(`25°13'10.91"N 55°27'13.60"E`)).toEqual({ lat: 25.219697, lon: 55.453778 });
    expect(parseCoordinatesInput(`33°51'54"S 151°12'34"E`)).toEqual({ lat: -33.865, lon: 151.209444 });
  });

  it("rejects DMS with minutes or seconds of 60 or more, or a latitude beyond 90", () => {
    expect(parseCoordinatesInput(`25°61'10"N 55°27'13"E`)).toBeNull();
    expect(parseCoordinatesInput(`25°13'60"N 55°27'13"E`)).toBeNull();
    expect(parseCoordinatesInput(`95°13'10"N 55°27'13"E`)).toBeNull();
  });
});

describe("buildLawnmowerPreview", () => {
  it("draws the same 6 passes the core flies for a 100 m square at 20 m spacing", () => {
    expect(buildLawnmowerPreview(25.3, 55.3, 100, 100, 20)).toHaveLength(12);
  });
});
