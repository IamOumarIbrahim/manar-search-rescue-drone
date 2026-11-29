import { describe, expect, it } from "vitest";
import { decodeYuneecHexPacket } from "../bridge/sr24/sr24Decoder";

// Len-34 telemetry frame written byte by byte from yuneec_protocol.csv
// (CodeMakesItGo/YuneecGoogleEarth): 802.15.4 length 0x22, FCF 0x8841 LE,
// seq 4, PAN 0x2CA6 LE, dest 0x529A LE, src 0x8EE2 (36578) LE, then the
// payload: voltage 236 (x0.05), rssi 46 (x-1), roll -135, pitch 92,
// heading 17291 (int16 LE, x0.01), motor 15, imu 97, press 21, f_mode 3, type 2.
const LEN34 =
  "22 41 88 04 A6 2C 9A 52 E2 8E 00 00 00 00 00 00 EC 2E 00 79 FF 5C 00 8B 43 0F 61 15 03 02 00 00 00 00";

describe("decodeYuneecHexPacket", () => {
  it("decodes the 802.15.4 header with the frame control field named as such", () => {
    const out = decodeYuneecHexPacket(LEN34);
    expect(out.header).toEqual({ len: 34, fcf: "0x8841", sequenceNum: 4, destPan: "0x2CA6", destAddr: "0x529A", src: 36578 });
  });

  it("decodes voltage, RSSI and attitude from a Len-34 frame", () => {
    const fields = Object.fromEntries(decodeYuneecHexPacket(LEN34).fields.map((f) => [f.name, f.value]));
    expect(fields.Voltage).toBeCloseTo(11.8, 6);
    expect(fields.fsk_rssi).toBe(-46);
    expect(fields.roll).toBeCloseTo(-1.35, 6);
    expect(fields.pitch).toBeCloseTo(0.92, 6);
    expect(fields.heading).toBeCloseTo(172.91, 6);
    expect(fields.motor_status).toBe(15);
    expect(fields.f_mode).toBe("3 (Angle Mode)");
  });
});

describe("decoded-frame evidence class", () => {
  it("records a built-in sample as synthetic, a pasted frame as unknown and a capture as observation", async () => {
    const { EvidenceLedger } = await import("../bridge/evidence/evidenceLedger");
    const ledger = new EvidenceLedger();
    decodeYuneecHexPacket(LEN34, ledger, "sample");
    decodeYuneecHexPacket(LEN34, ledger, "operator_paste");
    decodeYuneecHexPacket(LEN34, ledger, "capture");
    expect(ledger.all().map((r) => r.epistemic_class)).toEqual(["observation", "unknown", "synthetic"]);
  });
});
