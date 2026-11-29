import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { operatorFlag } from "../bridge/detector/detectionStore";
import { postJson, startBridge, type BridgeHarness } from "./helpers/bridgeHarness";

// The deployed system: no simulators, no demo data.
let b: BridgeHarness;
beforeAll(async () => {
  b = await startBridge();
});
afterAll(async () => {
  await b.close();
});

describe("bridge without development simulators", () => {
  it("talks to the real CGO3, not the simulator", async () => {
    const env = await (await fetch(`${b.base}/api/state`)).json();
    expect(env.cgo3.simulated).toBe(false);
    expect(env.links.cgo3.source).toBe("live");
  });

  it("refuses to switch the camera to the simulator", async () => {
    expect((await postJson(`${b.base}/api/cgo3/mode`, { simulated: true })).status).toBe(403);
  });

  it("does not offer the synthetic FlightLog sample", async () => {
    expect((await postJson(`${b.base}/api/flightlog/load-sample`, {})).status).toBe(404);
  });

  it("does not offer training videos as a video source", async () => {
    expect((await (await fetch(`${b.base}/api/video/files`)).json()).files).toEqual([]);
    expect((await postJson(`${b.base}/api/video/source`, { target: "file", name: "RGB No Target.mp4" })).status).toBe(400);
  });

  it("does not offer synthetic radio frames", async () => {
    expect((await fetch(`${b.base}/api/re/samples`)).status).toBe(404);
  });

  it("reports the MANAR core as a live system link, not a simulation", async () => {
    const env = await (await fetch(`${b.base}/api/state`)).json();
    expect(env.links.core.source).toBe("live");
  });

  it("tells the dashboard it runs in production mode", async () => {
    const env = await (await fetch(`${b.base}/api/state`)).json();
    expect(env.devSimulators).toBe(false);
  });

  it("serves this unit's hardware identity from the local config", async () => {
    const res = await fetch(`${b.base}/api/hardware`);
    expect(res.status).toBe(200);
    const hw = await res.json();
    expect(["local", "example"]).toContain(hw.source);
    expect(hw).toHaveProperty("airframeSerial");
  });

  it("serves the frame a candidate was raised on, for the operator's review", async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 0xff, 0xd9]);
    const cand = b.deps.detections.add(operatorFlag(null), jpeg);
    const res = await fetch(`${b.base}${cand.snapshotUrl}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/image\/jpeg/);
    expect(Buffer.from(await res.arrayBuffer())).toEqual(jpeg);
    expect((await fetch(`${b.base}/api/detections/nope/snapshot`)).status).toBe(404);
  });

  it("serves offline map tiles from the tiles folder when it exists", async () => {
    expect(await (await fetch(`${b.base}/api/map`)).json()).toEqual({ offlineTiles: false });
    const dir = path.join(b.deps.guiRoot, "tiles", "3", "4");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "5.png"), "png-bytes");
    expect(await (await fetch(`${b.base}/api/map`)).json()).toEqual({ offlineTiles: true });
    const tile = await fetch(`${b.base}/tiles/3/4/5.png`);
    expect(tile.status).toBe(200);
    expect(await tile.text()).toBe("png-bytes");
    expect((await fetch(`${b.base}/tiles/3/4/6.png`)).status).toBe(404);
  });
});
