/**
 * Mirrors MANAR core/apps/terminal.cpp parseCoordinates (Decimal & DMS)
 * plus lawnmower grid polygon generation matching core/system/mission.cpp.
 */
export function parseCoordinatesInput(input: string): { lat: number; lon: number } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.includes(",")) {
    const parts = trimmed.split(",");
    if (parts.length !== 2) return null;
    const [rawLat, rawLon] = parts;
    const lat = Number(rawLat?.trim());
    const lon = Number(rawLon?.trim());
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      return {
        lat: Math.round(lat * 1_000_000) / 1_000_000,
        lon: Math.round(lon * 1_000_000) / 1_000_000,
      };
    }
    return null;
  }

  // DMS: 25°13'10.91"N 55°27'13.60"E
  const dmsRegex =
    /(-?\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D*([NSns])\s+(-?\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D*([EWew])/;
  const m = dmsRegex.exec(trimmed);
  if (!m) return null;

  const [latDeg, latMin, latSec, lonDeg, lonMin, lonSec] = [m[1], m[2], m[3], m[5], m[6], m[7]].map(Number) as number[];
  if ([latMin, latSec, lonMin, lonSec].some((v) => v! >= 60)) return null;
  let lat = Math.abs(latDeg!) + latMin! / 60 + latSec! / 3600;
  let lon = Math.abs(lonDeg!) + lonMin! / 60 + lonSec! / 3600;
  if (lat > 90 || lon > 180) return null;
  if ((m[4] ?? "").toUpperCase() === "S") lat = -lat;
  if ((m[8] ?? "").toUpperCase() === "W") lon = -lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  return {
    lat: Math.round(lat * 1_000_000) / 1_000_000,
    lon: Math.round(lon * 1_000_000) / 1_000_000,
  };
}

export function buildLawnmowerPreview(
  centerLat: number,
  centerLon: number,
  widthM: number,
  heightM: number,
  rowSpacingM: number,
): Array<[number, number]> {
  const metersPerLat = 111320.0;
  const metersPerLon = Math.max(1e-4, 111320.0 * Math.cos((centerLat * Math.PI) / 180));
  const maxRows = Math.max(1, Math.floor(heightM / Math.max(1, rowSpacingM)));
  const startLat = centerLat - heightM / 2 / metersPerLat;
  const westLon = centerLon - widthM / 2 / metersPerLon;
  const eastLon = centerLon + widthM / 2 / metersPerLon;

  const pts: Array<[number, number]> = [];
  let moveEast = true;
  for (let row = 0; row <= maxRows; row++) {
    const lat = startLat + (row * rowSpacingM) / metersPerLat;
    if (moveEast) {
      pts.push([lat, westLon], [lat, eastLon]);
    } else {
      pts.push([lat, eastLon], [lat, westLon]);
    }
    moveEast = !moveEast;
  }
  return pts;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
