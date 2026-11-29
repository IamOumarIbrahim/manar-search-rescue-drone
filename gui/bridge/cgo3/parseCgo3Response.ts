import type { Cgo3Status } from "../../shared/contracts.js";

/**
 * Maps a CGO3 CGI JSON response to status fields, using the field names and
 * types in racerxdl/CGO Docs/commands.md. Fields the response does not carry
 * are left out, so the caller keeps its previous value.
 */
export function parseCgo3Response(cmd: string, raw: Record<string, unknown>): Partial<Cgo3Status> {
  const out: Partial<Cgo3Status> = {};
  if (typeof raw.rval === "number") out.lastRval = raw.rval;

  setIf(out, "iqType", str(raw.iq_type));
  setIf(out, "iqType", str(raw.IQ_type));
  setIf(out, "whiteBalance", num(raw.white_balance));
  setIf(out, "exposureValue", str(raw.exposure_value));
  setIf(out, "sharpness", num(raw.sharpness));
  setIf(out, "sdFree", num(raw.sdfree));
  setIf(out, "sdTotal", num(raw.sdtotal));
  setIf(out, "videoMode", str(raw.video_mode));
  setIf(out, "fwVersion", str(raw.fw_ver));
  setIf(out, "fwVersion", str(raw.YUNEEC_ver));
  setIf(out, "model", str(raw.model));
  setIf(out, "photoFormat", str(raw.photo_format));
  setIf(out, "shutterTime", str(raw.shutter_time));
  setIf(out, "isoValue", str(raw.iso_value));
  setIf(out, "aeEnable", flag(raw.ae_enable));
  setIf(out, "audioEnabled", flag(raw.audio_sw));

  if (cmd === "GET_SPACE_FREE") setIf(out, "sdFree", num(raw.param));
  if (cmd === "GET_CAM_MODE") out.rawCamMode = str(raw.mode) ?? null;
  if (cmd === "INDEX_PAGE") {
    out.rawCamMode = str(raw.cam_mode) ?? null;
    // racerxdl: status and record_time are present only while recording.
    out.recording = raw.record_time !== undefined;
    out.recordTimeSec = parseRecordTime(raw.record_time);
  }
  return out;
}

export function parseRecordTime(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  const hms = /^(\d+):(\d{2}):(\d{2})$/.exec(value.trim());
  if (hms) return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
  const n = Number(value);
  return value.trim() !== "" && Number.isFinite(n) ? n : null;
}

function setIf<K extends keyof Cgo3Status>(out: Partial<Cgo3Status>, key: K, value: Cgo3Status[K] | undefined): void {
  if (value !== undefined) out[key] = value;
}

function str(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

function num(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
}

function flag(v: unknown): boolean | undefined {
  if (typeof v === "boolean") return v;
  if (v === "1" || v === 1) return true;
  if (v === "0" || v === 0) return false;
  return undefined;
}
