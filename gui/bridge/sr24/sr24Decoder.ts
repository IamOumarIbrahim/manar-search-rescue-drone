import {
  YUNEEC_FMODE_TABLE,
  type DecodedHexField,
  type DecodedHexPacketResult,
} from "../../shared/contracts.js";
import type { EvidenceLedger } from "../evidence/evidenceLedger.js";

/** PHY length byte + IEEE 802.15.4 MAC header as laid out in yuneec_protocol.csv. */
export interface ZigBeeHeader {
  len: number;
  /** Frame control field; yuneec_protocol.csv calls this column "Pan" (34881 = 0x8841). */
  fcf: number;
  sequenceNum: number;
  destPan: number;
  destAddr: number;
  src: number;
}

export interface FieldSpec {
  name: string;
  startBit: number;
  bitLength: number;
  signed: boolean;
  factor: number;
  unit: string;
  isFloat?: boolean;
  notes?: string;
}

export const PROTOCOL_GROUPS: Array<{
  name: string;
  len: number;
  fcf: number;
  destPan: number;
  destAddr: number;
  src: number;
  fields: FieldSpec[];
}> = [
  {
    name: "Q500 Telemetry Core (Len=34, Src=36578)",
    len: 34,
    fcf: 0x8841,
    destPan: 11430,
    destAddr: 21146,
    src: 36578,
    fields: [
      { name: "Voltage", startBit: 128, bitLength: 8, signed: false, factor: 0.05, unit: "V" },
      { name: "fsk_rssi", startBit: 136, bitLength: 8, signed: false, factor: -1, unit: "dBm" },
      { name: "roll", startBit: 152, bitLength: 16, signed: true, factor: 0.01, unit: "deg" },
      { name: "pitch", startBit: 168, bitLength: 16, signed: true, factor: 0.01, unit: "deg" },
      { name: "heading", startBit: 184, bitLength: 16, signed: true, factor: 0.01, unit: "deg" },
      { name: "motor_status", startBit: 200, bitLength: 8, signed: false, factor: 1, unit: "bits" },
      { name: "imu_status", startBit: 208, bitLength: 8, signed: false, factor: 1, unit: "bits" },
      { name: "press_compass_status", startBit: 216, bitLength: 8, signed: false, factor: 1, unit: "bits" },
      { name: "f_mode", startBit: 224, bitLength: 8, signed: false, factor: 1, unit: "code" },
      { name: "vehicle_type", startBit: 232, bitLength: 8, signed: false, factor: 1, unit: "code" },
    ],
  },
  {
    name: "Q500 GPS Position (Len=27, Src=36578)",
    len: 27,
    fcf: 0x8841,
    destPan: 11430,
    destAddr: 21146,
    src: 36578,
    fields: [
      { name: "Latitude", startBit: 104, bitLength: 32, signed: true, factor: 1e-7, unit: "deg" },
      { name: "Longitude", startBit: 136, bitLength: 32, signed: true, factor: 1e-7, unit: "deg" },
      { name: "Altitude", startBit: 168, bitLength: 32, signed: false, factor: 0.01, unit: "m", notes: "cm * 0.01" },
    ],
  },
  {
    name: "ST10+ RC Channels (Len=29, Src=21146)",
    len: 29,
    fcf: 0x8841,
    destPan: 11430,
    destAddr: 36578,
    src: 21146,
    fields: [
      { name: "CH0 Throttle / Start", startBit: 96, bitLength: 12, signed: false, factor: 1, unit: "ticks", notes: "0 = start/stop" },
      { name: "CH1 Roll", startBit: 108, bitLength: 12, signed: false, factor: 1, unit: "ticks", notes: "2048 neutral" },
      { name: "CH2 Pitch", startBit: 120, bitLength: 12, signed: false, factor: 1, unit: "ticks", notes: "2048 neutral" },
      { name: "CH3 Yaw", startBit: 132, bitLength: 12, signed: false, factor: 1, unit: "ticks", notes: "2048 neutral" },
      { name: "CH4 Smart/Angle/Home", startBit: 144, bitLength: 12, signed: false, factor: 1, unit: "ticks", notes: "3412=Smart, 2048=Angle, 683=Home" },
      { name: "CH5 Home Aux", startBit: 156, bitLength: 12, signed: false, factor: 1, unit: "ticks" },
      { name: "CH6 Camera Tilt", startBit: 168, bitLength: 12, signed: false, factor: 1, unit: "ticks", notes: "683=horiz, 3413=down" },
      { name: "CH7 Sensitivity Slider", startBit: 180, bitLength: 12, signed: false, factor: 1, unit: "ticks", notes: "Turtle <-> Rabbit" },
      { name: "CH8 Aux Button", startBit: 192, bitLength: 12, signed: false, factor: 1, unit: "ticks" },
    ],
  },
  {
    name: "ST10+ RC + RemoteGPS (Len=52, Src=21146)",
    len: 52,
    fcf: 0x8841,
    destPan: 11430,
    destAddr: 36578,
    src: 21146,
    fields: [
      { name: "CH0 Throttle / Start", startBit: 96, bitLength: 12, signed: false, factor: 1, unit: "ticks" },
      { name: "CH1 Roll", startBit: 108, bitLength: 12, signed: false, factor: 1, unit: "ticks" },
      { name: "CH2 Pitch", startBit: 120, bitLength: 12, signed: false, factor: 1, unit: "ticks" },
      { name: "CH3 Yaw", startBit: 132, bitLength: 12, signed: false, factor: 1, unit: "ticks" },
      { name: "CH4 Smart/Angle/Home", startBit: 144, bitLength: 12, signed: false, factor: 1, unit: "ticks" },
      { name: "CH5 Home Aux", startBit: 156, bitLength: 12, signed: false, factor: 1, unit: "ticks" },
      { name: "CH6 Camera Tilt", startBit: 168, bitLength: 12, signed: false, factor: 1, unit: "ticks" },
      { name: "CH7 Sensitivity Slider", startBit: 180, bitLength: 12, signed: false, factor: 1, unit: "ticks" },
      { name: "Latitude", startBit: 224, bitLength: 32, signed: true, factor: 1e-7, unit: "deg" },
      { name: "Longitude", startBit: 256, bitLength: 32, signed: true, factor: 1e-7, unit: "deg" },
      { name: "Altitude (IEEE-754)", startBit: 288, bitLength: 32, signed: false, factor: 1, unit: "m", isFloat: true },
      { name: "Accuracy", startBit: 320, bitLength: 16, signed: false, factor: 1, unit: "raw" },
      { name: "Speed", startBit: 336, bitLength: 16, signed: false, factor: 1, unit: "raw" },
      { name: "Angle", startBit: 352, bitLength: 16, signed: false, factor: 1, unit: "deg" },
      { name: "satellites", startBit: 368, bitLength: 8, signed: false, factor: 1, unit: "count" },
      { name: "relative rotation", startBit: 392, bitLength: 8, signed: false, factor: 1, unit: "0-255" },
    ],
  },
];

export function parseHexString(hex: string): Uint8Array {
  const cleaned = hex.replace(/0x/gi, "").replace(/[^0-9a-fA-F]/g, "");
  if (cleaned.length < 20 || cleaned.length % 2 !== 0) {
    throw new Error("Hex frame must contain an even number of hex digits (>= 10 bytes for ZigBee header).");
  }
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function extractZigBeeHeader(bytes: Uint8Array): ZigBeeHeader {
  if (bytes.length < 10) {
    throw new Error("ZigBee header requires at least 10 bytes.");
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    len: dv.getUint8(0),
    fcf: dv.getUint16(1, true),
    sequenceNum: dv.getUint8(3),
    destPan: dv.getUint16(4, true),
    destAddr: dv.getUint16(6, true),
    src: dv.getUint16(8, true),
  };
}

/**
 * Mirrors YuneecDecoder.cs bit-by-bit extraction + little-endian byte swap.
 */
export function extractYuneecBitValue(bytes: Uint8Array, spec: FieldSpec): { raw: number; value: number } {
  const { startBit, bitLength, signed, factor, isFloat } = spec;
  if (Math.ceil((startBit + bitLength) / 8) > bytes.length) {
    throw new Error(`Field '${spec.name}' (${startBit}+${bitLength} bits) exceeds frame length (${bytes.length} bytes).`);
  }

  let rtn = 0;
  for (let i = 0; i < bitLength; i++) {
    const bitPos = startBit + i;
    const b = bytes[Math.floor(bitPos / 8)] ?? 0;
    if ((b & (1 << (7 - (bitPos % 8)))) > 0) {
      rtn |= 1 << (bitLength - 1 - i);
    }
  }
  rtn = rtn >>> 0;
  const originalRaw = rtn;

  if (bitLength % 8 === 0 && bitLength > 8) {
    let swapped = 0;
    const swaps = bitLength / 8;
    let temp = rtn;
    for (let i = 0; i < swaps; i++) {
      swapped = ((swapped << 8) | (temp & 0xff)) >>> 0;
      temp >>>= 8;
    }
    rtn = swapped >>> 0;
  }

  if (isFloat && bitLength === 32) {
    const buf = new ArrayBuffer(4);
    const dv = new DataView(buf);
    dv.setUint32(0, rtn, false); // rtn now holds swapped LE bytes in BE word
    const f = dv.getFloat32(0, false);
    return { raw: originalRaw, value: Math.round(f * 1000) / 1000 };
  }

  let numeric = rtn;
  if (signed) {
    if (bitLength === 8 && rtn & 0x80) numeric = rtn - 0x100;
    if (bitLength === 16 && rtn & 0x8000) numeric = rtn - 0x10000;
    if (bitLength === 32 && rtn & 0x80000000) numeric = (rtn | 0);
  }
  const scaled = Math.round(numeric * factor * 1e7) / 1e7;
  return { raw: originalRaw, value: scaled };
}

export function writeBitsMsbFirst(bytes: Uint8Array, startBit: number, bitLength: number, value: number): void {
  const uval = value >>> 0;
  for (let i = 0; i < bitLength; i++) {
    const bit = (uval >>> (bitLength - 1 - i)) & 1;
    const bitPos = startBit + i;
    const byteIdx = Math.floor(bitPos / 8);
    const bitInByte = 7 - (bitPos % 8);
    if (bit) {
      bytes[byteIdx] |= 1 << bitInByte;
    } else {
      bytes[byteIdx] &= ~(1 << bitInByte);
    }
  }
}

export function decodeFMode(fMode: number): { label: string; badge: string; severity: "ok" | "caution" | "critical" | "info" } {
  return (
    YUNEEC_FMODE_TABLE[fMode] ?? {
      label: `Unmapped f_mode (${fMode})`,
      badge: `FM-${fMode}`,
      severity: "caution",
    }
  );
}

export function decodeStatusFlags(opts: {
  imuStatus?: number;
  pressCompassStatus?: number;
  motorStatus?: number;
  errorFlags1?: number;
}): string[] {
  const flags: string[] = [];
  if (opts.imuStatus !== undefined) {
    if ((opts.imuStatus & 0x01) === 0) flags.push("IMU_NOT_READY");
    else flags.push("IMU_OK");
    if ((opts.imuStatus & 0x20) !== 0) flags.push("REMOTE_GPS_ACTIVE");
    if ((opts.imuStatus & 0x40) !== 0) flags.push("GPS_UNIT_OK");
  }
  if (opts.pressCompassStatus !== undefined) {
    if (opts.pressCompassStatus & 0x01) flags.push("BARO_OK");
    if (opts.pressCompassStatus & 0x04) flags.push("COMPASS_OK");
    if (opts.pressCompassStatus & 0x10) flags.push("SONAR_ON");
  }
  if (opts.motorStatus !== undefined) {
    const armed = opts.motorStatus & 0x0f;
    flags.push(armed === 15 ? "MOTORS_4X_OK" : `MOTOR_MASK_0x${opts.motorStatus.toString(16)}`);
  }
  if (opts.errorFlags1 !== undefined && opts.errorFlags1 !== 0) {
    if (opts.errorFlags1 & 0x01) flags.push("ERR_VOLTAGE_WARNING_1");
    if (opts.errorFlags1 & 0x02) flags.push("ERR_VOLTAGE_WARNING_2");
    if (opts.errorFlags1 & 0x04) flags.push("ERR_MOTOR_FAILSAFE");
    if (opts.errorFlags1 & 0x08) flags.push("ERR_COMPLETE_MOTOR_ESC_FAIL");
    if (opts.errorFlags1 & 0x40) flags.push("ERR_FLYAWAY_WARNING");
    if (opts.errorFlags1 & 0x80) flags.push("ERR_AIRPORT_NFZ_WARNING");
  }
  return flags;
}

const ERROR_FLAG_NAMES: Record<number, string> = {
  0: "ERR_VOLTAGE_WARNING_1",
  1: "ERR_VOLTAGE_WARNING_2",
  2: "ERR_MOTOR_FAILSAFE",
  3: "ERR_COMPLETE_MOTOR_ESC_FAIL",
  6: "ERR_FLYAWAY_WARNING",
  7: "ERR_AIRPORT_NFZ_WARNING",
};

/**
 * Names for the error_flags1 bits as given in community Q500 log notes
 * (unverified); unnamed bits are reported as ERR_BIT_n.
 */
export function decodeErrorFlags1(flags: number | null): string[] {
  if (flags === null || flags === 0) return [];
  const out: string[] = [];
  for (let bit = 0; bit < 8; bit++) {
    if (flags & (1 << bit)) out.push(ERROR_FLAG_NAMES[bit] ?? `ERR_BIT_${bit}`);
  }
  return out;
}

/**
 * Where a frame came from decides its evidence class: a built-in sample is
 * synthetic, a pasted frame has unknown provenance, a sniffer capture is an
 * observation.
 */
export type FrameOrigin = "sample" | "operator_paste" | "capture";

export function decodeYuneecHexPacket(hexInput: string, ledger?: EvidenceLedger, origin: FrameOrigin = "operator_paste"): DecodedHexPacketResult {
  const bytes = parseHexString(hexInput);
  const hdr = extractZigBeeHeader(bytes);
  const group =
    PROTOCOL_GROUPS.find((g) => g.len === hdr.len && g.src === hdr.src) ??
    PROTOCOL_GROUPS.find((g) => g.len === bytes.length && g.src === hdr.src);

  const fields: DecodedHexField[] = [];
  const decodedFlags: string[] = [];
  const limitations: string[] = [];

  if (!group) {
    limitations.push(
      `No exact ZigBee group rule matched Len=${hdr.len}, Src=${hdr.src}. Only 10-byte IEEE 802.15.4 / Yuneec header was decoded.`,
    );
  } else {
    let imuStatus: number | undefined;
    let pressCompassStatus: number | undefined;
    let motorStatus: number | undefined;

    for (const spec of group.fields) {
      if (Math.ceil((spec.startBit + spec.bitLength) / 8) > bytes.length) {
        limitations.push(`Truncated frame: missing bytes for '${spec.name}'.`);
        continue;
      }
      const { raw, value } = extractYuneecBitValue(bytes, spec);
      let displayVal: number | string = value;
      if (spec.name === "f_mode") {
        const fm = decodeFMode(value);
        displayVal = `${value} (${fm.label})`;
      } else if (spec.name === "imu_status") {
        imuStatus = value;
      } else if (spec.name === "press_compass_status") {
        pressCompassStatus = value;
      } else if (spec.name === "motor_status") {
        motorStatus = value;
      }
      fields.push({
        name: spec.name,
        startBit: spec.startBit,
        bitLength: spec.bitLength,
        rawHex: `0x${raw.toString(16).toUpperCase()}`,
        value: displayVal,
        unit: spec.unit,
        notes: spec.notes,
      });
    }
    decodedFlags.push(...decodeStatusFlags({ imuStatus, pressCompassStatus, motorStatus }));
    if (decodedFlags.length > 0) limitations.push("Status bit names follow community notes and are unverified.");
  }

  let evidenceId = "ev-local";
  if (ledger) {
    const ev = ledger.record({
      source_type: "sr24_frame",
      epistemic_class: origin === "sample" ? "synthetic" : origin === "capture" && group ? "observation" : "unknown",
      summary: group
        ? `Decoded ${group.name} (${fields.length} fields, seq=${hdr.sequenceNum})`
        : `Parsed ZigBee header only (Len=${hdr.len}, Src=${hdr.src})`,
      raw_payload: { hex: hexInput.trim(), origin, header: hdr, fields, decodedFlags },
      limitations: [
        ...limitations,
        ...(origin === "sample" ? ["Built-in sample frame, not captured from the aircraft."] : []),
        ...(origin === "operator_paste" ? ["Pasted by the operator; where and when it was captured is not recorded."] : []),
      ],
    });
    evidenceId = ev.evidence_id;
  }

  return {
    evidenceId,
    frameLengthBytes: bytes.length,
    header: {
      len: hdr.len,
      fcf: `0x${hdr.fcf.toString(16).toUpperCase().padStart(4, "0")}`,
      sequenceNum: hdr.sequenceNum,
      destPan: `0x${hdr.destPan.toString(16).toUpperCase().padStart(4, "0")}`,
      destAddr: `0x${hdr.destAddr.toString(16).toUpperCase().padStart(4, "0")}`,
      src: hdr.src,
    },
    matchedGroup: group?.name ?? "Unknown / Unmatched Frame",
    fields,
    decodedFlags,
    limitations,
  };
}

/**
 * Generates valid Yuneec ZigBee sample frames matching yuneec_protocol.csv for workbench testing.
 */
export function buildSampleZigBeeFrames(): Record<string, { label: string; hex: string }> {
  // 1) Len 34 Telemetry Core
  const b34 = new Uint8Array(34);
  const dv34 = new DataView(b34.buffer);
  dv34.setUint8(0, 34);
  dv34.setUint16(1, 34881, true);
  dv34.setUint8(3, 4);
  dv34.setUint16(4, 11430, true);
  dv34.setUint16(6, 21146, true);
  dv34.setUint16(8, 36578, true);
  dv34.setUint8(16, Math.round(11.8 / 0.05)); // 11.8V -> 236
  dv34.setUint8(17, 46); // -46 dBm RSSI
  dv34.setInt16(19, -135, true); // -1.35 deg roll
  dv34.setInt16(21, 92, true); // 0.92 deg pitch
  dv34.setInt16(23, 17291, true); // 172.91 deg heading
  dv34.setUint8(25, 15); // motor_status
  dv34.setUint8(26, 97); // imu_status (0x61)
  dv34.setUint8(27, 21); // press_compass_status (0x15)
  dv34.setUint8(28, 3); // f_mode = 3 (Angle Mode)
  dv34.setUint8(29, 2); // vehicle_type = 2 (Q500)

  // 2) Len 27 GPS Frame (Dubai Desert Base Station 25.276987, 55.296249, 45.20m)
  const b27 = new Uint8Array(27);
  const dv27 = new DataView(b27.buffer);
  dv27.setUint8(0, 27);
  dv27.setUint16(1, 34881, true);
  dv27.setUint8(3, 5);
  dv27.setUint16(4, 11430, true);
  dv27.setUint16(6, 21146, true);
  dv27.setUint16(8, 36578, true);
  dv27.setInt32(13, Math.round(25.276987 * 1e7), true);
  dv27.setInt32(17, Math.round(55.296249 * 1e7), true);
  dv27.setUint32(21, 4520, true); // 45.20 m

  // 3) Len 29 ST10+ 12-bit RC Channels Frame
  const b29 = new Uint8Array(29);
  const dv29 = new DataView(b29.buffer);
  dv29.setUint8(0, 29);
  dv29.setUint16(1, 34881, true);
  dv29.setUint8(3, 7);
  dv29.setUint16(4, 11430, true);
  dv29.setUint16(6, 36578, true);
  dv29.setUint16(8, 21146, true);
  writeBitsMsbFirst(b29, 96, 12, 2048); // CH0 Throttle neutral
  writeBitsMsbFirst(b29, 108, 12, 2048); // CH1 Roll
  writeBitsMsbFirst(b29, 120, 12, 2380); // CH2 Pitch forward
  writeBitsMsbFirst(b29, 132, 12, 2048); // CH3 Yaw
  writeBitsMsbFirst(b29, 144, 12, 2048); // CH4 Angle switch
  writeBitsMsbFirst(b29, 156, 12, 4095); // CH5 Neutral
  writeBitsMsbFirst(b29, 168, 12, 2100); // CH6 Camera tilt ~45 deg
  writeBitsMsbFirst(b29, 180, 12, 3412); // CH7 Rabbit max speed
  writeBitsMsbFirst(b29, 192, 12, 3412); // CH8 Aux unpressed

  const toHex = (arr: Uint8Array) =>
    Array.from(arr)
      .map((x) => x.toString(16).padStart(2, "0"))
      .join(" ");

  return {
    len34: { label: "Q500 Telemetry Core (Len=34, Src=36578)", hex: toHex(b34) },
    len27: { label: "Q500 GPS Position (Len=27, Src=36578)", hex: toHex(b27) },
    len29: { label: "ST10+ 12-bit RC Frame (Len=29, Src=21146)", hex: toHex(b29) },
  };
}
