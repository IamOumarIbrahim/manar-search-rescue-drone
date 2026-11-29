import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EvidenceLedger } from "../bridge/evidence/evidenceLedger";
import { PcapStreamParser } from "../bridge/sr24/pcapStream";
import { matchYuneecGroup, Sr24Ingest } from "../bridge/sr24/sr24Ingest";

// The Len-34 frame from yuneec_protocol.csv (see sr24Decoder.test.ts) without its
// leading length byte: FCF 0x8841, seq 4, PAN 0x2CA6, dest 0x529A, src 36578, payload.
const MAC34 = Buffer.from("41 88 04 A6 2C 9A 52 E2 8E 00 00 00 00 00 00 EC 2E 00 79 FF 5C 00 8B 43 0F 61 15 03 02 00 00 00 00".replace(/ /g, ""), "hex");
// Len-27 GPS frame: lat 25.276987, lon 55.296249 (x1e7, int32 LE), altitude 4520 cm.
const MAC27 = (() => {
  const b = Buffer.alloc(26);
  Buffer.from("41 88 05 A6 2C 9A 52 E2 8E".replace(/ /g, ""), "hex").copy(b, 0);
  b.writeInt32LE(Math.round(25.276987 * 1e7), 12);
  b.writeInt32LE(Math.round(55.296249 * 1e7), 16);
  b.writeUInt32LE(4520, 20);
  return b;
})();
const FCS = Buffer.from([0xaa, 0xbb]);

function pcap(linkType: number, frames: Buffer[]): Buffer {
  const head = Buffer.alloc(24);
  head.writeUInt32LE(0xa1b2c3d4, 0);
  head.writeUInt16LE(2, 4);
  head.writeUInt16LE(4, 6);
  head.writeUInt32LE(65535, 16);
  head.writeUInt32LE(linkType, 20);
  const records = frames.map((f, i) => {
    const rec = Buffer.alloc(16);
    rec.writeUInt32LE(1_800_000_000 + i, 0);
    rec.writeUInt32LE(250_000, 4);
    rec.writeUInt32LE(f.length, 8);
    rec.writeUInt32LE(f.length, 12);
    return Buffer.concat([rec, f]);
  });
  return Buffer.concat([head, ...records]);
}

describe("PcapStreamParser", () => {
  it("returns the 802.15.4 frame without its FCS for link type 195, across split chunks", () => {
    const bytes = pcap(195, [Buffer.concat([MAC34, FCS])]);
    const parser = new PcapStreamParser();
    const first = parser.push(bytes.subarray(0, 30));
    const second = parser.push(bytes.subarray(30));
    expect(first).toEqual([]);
    expect(second).toHaveLength(1);
    expect(second[0]!.data.equals(MAC34)).toBe(true);
    expect(second[0]!.timestampMs).toBe(1_800_000_000_250);
  });

  it("keeps the whole frame for link type 230 (no FCS)", () => {
    const [frame] = new PcapStreamParser().push(pcap(230, [MAC34]));
    expect(frame!.data.equals(MAC34)).toBe(true);
  });

  it("refuses a capture that is not IEEE 802.15.4", () => {
    expect(() => new PcapStreamParser().push(pcap(1, [MAC34]))).toThrow(/802\.15\.4/);
  });
});

describe("matchYuneecGroup", () => {
  it("decodes a Q500 telemetry frame by FCF, PAN, source and length", () => {
    const m = matchYuneecGroup(MAC34);
    expect(m?.group).toMatch(/Len=34/);
    expect(m?.fields.Voltage).toBeCloseTo(11.8, 6);
    expect(m?.fields.fsk_rssi).toBe(-46);
    expect(m?.fields.heading).toBeCloseTo(172.91, 6);
  });

  it("ignores a frame on another PAN", () => {
    const other = Buffer.from(MAC34);
    other.writeUInt16LE(0x1234, 3);
    expect(matchYuneecGroup(other)).toBeNull();
  });
});

describe("Sr24Ingest with a stand-in capture tool", () => {
  let tmp: string | null = null;
  let ingest: Sr24Ingest | null = null;
  afterEach(async () => {
    await ingest?.stop();
    ingest = null;
    if (tmp) rmSync(tmp, { recursive: true, force: true });
    tmp = null;
  });

  function fakeWhsniff(capture: Buffer, holdSeconds: number): string {
    tmp = mkdtempSync(path.join(os.tmpdir(), "whsniff-"));
    const file = path.join(tmp, "capture.pcap");
    writeFileSync(file, capture);
    const bin = path.join(tmp, "whsniff");
    writeFileSync(bin, `#!/bin/sh\ncat "${file}"\nsleep ${holdSeconds}\n`);
    chmodSync(bin, 0o755);
    return bin;
  }

  it("feeds a live Q500 frame from captured telemetry and GPS frames, and records the capture as evidence", async () => {
    const bin = fakeWhsniff(pcap(195, [Buffer.concat([MAC34, FCS]), Buffer.concat([MAC27, FCS])]), 5);
    const ledger = new EvidenceLedger();
    ingest = new Sr24Ingest(ledger, { whsniffPath: bin, captureDir: tmp!, staleMs: 400 });
    await ingest.start(15);
    for (let i = 0; i < 40 && !ingest.frame(); i++) await new Promise((r) => setTimeout(r, 25));
    const frame = ingest.frame();
    expect(frame).toMatchObject({ source: "sr24_sniffer", fMode: 3, satellitesNum: null });
    expect(frame!.voltageV).toBeCloseTo(11.8, 6);
    expect(frame!.latitude).toBeCloseTo(25.276987, 6);
    expect(frame!.altitudeM).toBeCloseTo(45.2, 6);
    expect(ingest.link(Date.now())).toMatchObject({ source: "live", connected: true });
    await ingest.stop();
    const ev = ledger.all().find((r) => r.source_type === "sr24_frame");
    expect(ev?.epistemic_class).toBe("observation");
    expect(JSON.stringify(ev?.raw_payload)).toMatch(/"channel":15/);
  });

  it("marks the link stale once frames stop arriving", async () => {
    const bin = fakeWhsniff(pcap(195, [Buffer.concat([MAC34, FCS])]), 5);
    ingest = new Sr24Ingest(new EvidenceLedger(), { whsniffPath: bin, captureDir: tmp!, staleMs: 300 });
    await ingest.start(15);
    await new Promise((r) => setTimeout(r, 700));
    expect(ingest.link(Date.now())).toMatchObject({ source: "live", connected: false, stale: true });
  });

  it("reports a missing capture tool instead of failing silently", async () => {
    ingest = new Sr24Ingest(new EvidenceLedger(), { whsniffPath: "/nonexistent/whsniff", captureDir: os.tmpdir() });
    await expect(ingest.start(15)).rejects.toThrow(/whsniff/);
    expect(ingest.state().available).toBe(false);
  });
});
