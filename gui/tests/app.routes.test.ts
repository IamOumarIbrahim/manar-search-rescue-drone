import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postJson, startBridge, type BridgeHarness } from "./helpers/bridgeHarness";

let b: BridgeHarness;
beforeAll(async () => {
  b = await startBridge({ devSimulators: true });
});
afterAll(async () => {
  await b.close();
});

describe("bridge routes", () => {
  it("rejects an invalid core command with 422 and says why", async () => {
    const res = await postJson(`${b.base}/api/core/command`, { command: "CHANGE_MODE", arguments: { value: "Quick" } });
    expect(res.status).toBe(422);
    expect((await res.json()).outcome).toBe("rejected_invalid");
  });

  it("guards FORMAT_CARD with a typed confirmation (409 without it)", async () => {
    expect((await postJson(`${b.base}/api/cgo3/cmd`, { cmd: "FORMAT_CARD" })).status).toBe(409);
    const ok = await postJson(`${b.base}/api/cgo3/cmd`, { cmd: "FORMAT_CARD", confirm: "FORMAT" });
    expect(ok.status).toBe(200);
    expect((await ok.json()).simulated).toBe(true);
  });

  it("validates config slot edits and never switches the active slot on save", async () => {
    const current = await (await fetch(`${b.base}/api/core/config/2`)).json();
    const bad = await fetch(`${b.base}/api/core/config/2`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...current.config, battery_emergency_land: 40 }),
    });
    expect(bad.status).toBe(400);
    const good = await fetch(`${b.base}/api/core/config/2`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...current.config, search_width: 140 }),
    });
    expect(good.status).toBe(200);
    expect(JSON.parse(readFileSync(path.join(b.configsDir, "activeconfig.json"), "utf8")).slot).toBe(1);
  });

  it("only plays training videos from the asset list", async () => {
    const list = await (await fetch(`${b.base}/api/video/files`)).json();
    expect(list.files.length).toBeGreaterThan(0);
    expect((await postJson(`${b.base}/api/video/source`, { target: "file", name: "../../../etc/passwd" })).status).toBe(400);
    const ok = await postJson(`${b.base}/api/video/source`, { target: "file", name: list.files[0] });
    expect(ok.status).toBe(200);
    expect((await ok.json()).source).toBe("replay");
  });

  it("raises an operator flag with no invented sensor readings", async () => {
    const res = await postJson(`${b.base}/api/detections/flag`, {});
    expect(res.status).toBe(200);
    const cand = await res.json();
    expect(cand.detector).toBe("OPERATOR_FLAG");
    expect(cand.confidence).toBeNull();
  });

  it("refuses to approve a candidate before the sim mission has started", async () => {
    const cand = await (await postJson(`${b.base}/api/detections/flag`, {})).json();
    const res = await postJson(`${b.base}/api/detections/${cand.id}/review`, { decision: "approved" });
    expect(res.status).toBe(409);
    const state = await (await fetch(`${b.base}/api/state`)).json();
    expect(state.detections.find((d: { id: string }) => d.id === cand.id).status).toBe("pending_review");
  });

  it("loads the synthetic FlightLog sample as a labelled replay", async () => {
    expect((await postJson(`${b.base}/api/flightlog/load-sample`, {})).status).toBe(200);
    const state = await (await fetch(`${b.base}/api/state`)).json();
    expect(state.links.q500).toMatchObject({ source: "replay" });
    expect(state.links.q500.detail).toMatch(/SYNTHETIC SAMPLE/);
    expect(state.q500.source).toBe("flightlog_csv");
  });

  it("classes a built-in sample frame as synthetic and a pasted one as unknown", async () => {
    const samples = await (await fetch(`${b.base}/api/re/samples`)).json();
    await postJson(`${b.base}/api/re/decode-frame`, { hex: samples.len34.hex, origin: "sample" });
    await postJson(`${b.base}/api/re/decode-frame`, { hex: samples.len34.hex.replace(/^22/, "22"), origin: "operator_paste" });
    await postJson(`${b.base}/api/re/decode-frame`, { hex: "22 41 88 04 A6 2C 9A 52 E2 8E 00 00 00 00 00 00 EC 2E 00 79 FF 5C 00 8B 43 0F 61 15 03 02 00 00 00 01", origin: "sample" });
    const ev = await (await fetch(`${b.base}/api/re/evidence?sourceType=sr24_frame`)).json();
    expect(ev.items.map((r: { epistemic_class: string }) => r.epistemic_class)).toEqual(["unknown", "unknown", "synthetic"]);
  });

  it("exports an empty HAR when no live camera call happened", async () => {
    const har = await (await fetch(`${b.base}/api/re/har`)).json();
    expect(har.log.version).toBe("1.2");
    expect(har.log.entries).toEqual([]);
  });
});

describe("detector route", () => {
  it("reports the detector state and switches it on and off", async () => {
    const before = await (await fetch(`${b.base}/api/state`)).json();
    expect(before.detector).toMatchObject({ enabled: false, running: false });
    const on = await (await postJson(`${b.base}/api/detector`, { enabled: true })).json();
    expect(on.enabled).toBe(true);
    const off = await (await postJson(`${b.base}/api/detector`, { enabled: false })).json();
    expect(off).toMatchObject({ enabled: false, running: false });
    expect((await postJson(`${b.base}/api/detector`, { enabled: "yes" })).status).toBe(400);
  });
});

describe("sniffer routes", () => {
  it("reports a missing whsniff as unavailable instead of pretending to listen", async () => {
    const res = await postJson(`${b.base}/api/sniffer/start`, { channel: 15 });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/whsniff/);
    const state = await (await fetch(`${b.base}/api/state`)).json();
    expect(state.sniffer).toMatchObject({ available: false, running: false });
    expect(state.links.q500.source).not.toBe("live");
  });
});
