import { YUNEEC_FMODE_TABLE, type Q500Frame } from "../../shared/contracts.js";
import { decodeErrorFlags1 } from "../sr24/sr24Decoder.js";

/** Columns of an ST10+ FlightLog/Telemetry/Telemetry_*.csv (the first, unnamed column is the timestamp). */
export const TELEMETRY_COLUMNS = [
  "fsk_rssi", "voltage", "current", "altitude", "latitude", "longitude", "tas", "gps_used", "fix_type",
  "satellites_num", "roll", "yaw", "pitch", "motor_status", "imu_status", "gps_status", "cgps_used",
  "press_compass_status", "f_mode", "gps_pos_used", "vehicle_type", "error_flags1", "gps_accH",
] as const;

const TIMESTAMP = /^(\d{4})(\d{2})(\d{2}) (\d{2}):(\d{2}):(\d{2}):(\d{3})$/;

export interface ParsedTelemetry {
  frames: Q500Frame[];
  columns: string[];
  /** Known telemetry columns the file does not have (their values are null). */
  missing: string[];
  medianDtMs: number | null;
  skippedRows: number;
}

/** "20150713 14:01:15:313" -> ms, treating the log's local time as naive (UTC frame). */
export function parseYuneecTimestamp(value: string): number | null {
  const m = TIMESTAMP.exec(value.trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]), Number(m[7]));
}

export function parseTelemetryCsv(text: string): ParsedTelemetry {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const header = lines.shift();
  if (header === undefined) throw new Error("Empty file: expected a Yuneec Telemetry_*.csv.");
  const columns = header.split(",").map((c) => c.trim());
  const index = new Map(columns.map((c, i) => [c.toLowerCase(), i] as const));
  const present = TELEMETRY_COLUMNS.filter((c) => index.has(c.toLowerCase()));
  if (!index.has("latitude") || !index.has("longitude") || present.length < 3) {
    throw new Error("This does not look like a Yuneec Telemetry_*.csv (expected columns such as latitude, longitude and voltage).");
  }
  const missing = TELEMETRY_COLUMNS.filter((c) => !index.has(c.toLowerCase()));

  const frames: Q500Frame[] = [];
  let skippedRows = 0;
  for (const line of lines) {
    const cells = line.split(",");
    if (cells.length < columns.length) {
      skippedRows += 1;
      continue;
    }
    const cell = (name: string) => {
      const i = index.get(name.toLowerCase());
      return i === undefined ? undefined : cells[i]?.trim();
    };
    const num = (name: string) => {
      const v = cell(name);
      if (v === undefined || v === "") return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const bool = (name: string) => {
      const v = cell(name)?.toLowerCase();
      return v === "true" ? true : v === "false" ? false : null;
    };
    const timestamp = (cells[0] ?? "").trim();
    const fMode = num("f_mode");
    const errorFlags1 = num("error_flags1");
    frames.push({
      timestamp,
      timeMs: parseYuneecTimestamp(timestamp),
      source: "flightlog_csv",
      fskRssiDbm: num("fsk_rssi"),
      voltageV: num("voltage"),
      currentA: num("current"),
      altitudeM: num("altitude"),
      latitude: num("latitude"),
      longitude: num("longitude"),
      groundSpeedMs: num("tas"),
      gpsUsed: bool("gps_used"),
      fixType: num("fix_type"),
      satellitesNum: num("satellites_num"),
      gpsAccH: num("gps_accH"),
      rollDeg: num("roll"),
      pitchDeg: num("pitch"),
      yawDeg: num("yaw"),
      motorStatus: num("motor_status"),
      imuStatus: num("imu_status"),
      gpsStatus: num("gps_status"),
      pressCompassStatus: num("press_compass_status"),
      fMode,
      fModeLabel: fMode === null ? null : (YUNEEC_FMODE_TABLE[fMode]?.label ?? `Unmapped f_mode ${fMode}`),
      vehicleType: num("vehicle_type"),
      errorFlags1,
      decodedFlags: decodeErrorFlags1(errorFlags1),
      rc: null,
    });
  }
  if (frames.length === 0) throw new Error("No complete telemetry rows in this Telemetry_*.csv.");
  return { frames, columns, missing, medianDtMs: medianStep(frames), skippedRows };
}

function medianStep(frames: Q500Frame[]): number | null {
  const steps: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!.timeMs;
    const b = frames[i]!.timeMs;
    if (a !== null && b !== null && b > a) steps.push(b - a);
  }
  if (steps.length === 0) return null;
  steps.sort((x, y) => x - y);
  const mid = Math.floor(steps.length / 2);
  return steps.length % 2 ? steps[mid]! : (steps[mid - 1]! + steps[mid]!) / 2;
}
