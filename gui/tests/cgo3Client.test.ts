import { afterEach, describe, expect, it } from "vitest";
import { Cgo3Client, Cgo3Guard } from "../bridge/cgo3/cgo3Client";
import { EvidenceLedger } from "../bridge/evidence/evidenceLedger";
import { createDefaultScope } from "../bridge/scopeGuard";
import { startFakeCgi, type FakeCgi } from "./helpers/fakeCgi";
import { CORE_DIR } from "./helpers/paths";

let fake: FakeCgi | null = null;
let client: Cgo3Client | null = null;
afterEach(async () => {
  client?.dispose();
  client = null;
  await fake?.close();
  fake = null;
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function liveClient(host: string, opts: ConstructorParameters<typeof Cgo3Client>[2] = {}) {
  const ledger = new EvidenceLedger();
  client = new Cgo3Client(createDefaultScope(CORE_DIR), ledger, { timeoutMs: 300, heartbeatMs: 0, ...opts });
  client.setMode({ simulated: false, host });
  return { client, ledger };
}

describe("Cgo3Client (live, against a fake CGI server)", () => {
  it("gives up on a camera that does not answer and records the call as unknown", async () => {
    fake = await startFakeCgi(() => ({ hang: true }));
    const { client, ledger } = liveClient(fake.host);
    const result = await client.execute("GET_STATUS");
    expect(result.ok).toBe(false);
    expect(result.httpStatus).toBeNull();
    expect(result.error).toMatch(/no response|timed out|abort/i);
    expect(client.status().connected).toBe(false);
    expect(ledger.all()[0]!.epistemic_class).toBe("unknown");
  });

  it("reports a non-JSON body as an error without crashing", async () => {
    fake = await startFakeCgi(() => ({ body: "<html>busy</html>" }));
    const { client } = liveClient(fake.host);
    const result = await client.execute("GET_STATUS");
    expect(result.ok).toBe(false);
    expect(result.httpStatus).toBe(200);
    expect(result.rval).toBeNull();
    expect(result.error).toMatch(/not JSON/i);
  });

  it("never sends two CGI requests to the camera at the same time", async () => {
    fake = await startFakeCgi(() => ({ delayMs: 60 }));
    const { client } = liveClient(fake.host);
    const results = await Promise.all([client.execute("GET_STATUS"), client.execute("GET_FW_VERSION"), client.execute("TAKE_PHOTO")]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(fake.maxConcurrent).toBe(1);
  });

  it("heartbeat marks the camera connected, then disconnected after three missed beats", async () => {
    fake = await startFakeCgi(() => ({ body: '{"rval":0,"sdfree":"100"}' }));
    const { client } = liveClient(fake.host, { heartbeatMs: 40, maxHeartbeatMs: 80 });
    client.startHeartbeat();
    for (let i = 0; i < 40 && !client.status().connected; i++) await sleep(25);
    expect(client.status().connected).toBe(true);
    await fake.close();
    fake = null;
    for (let i = 0; i < 80 && client.status().connected; i++) await sleep(25);
    expect(client.status().connected).toBe(false);
  });

  it("refuses FORMAT_CARD until the operator types FORMAT", async () => {
    fake = await startFakeCgi(() => ({}));
    const { client } = liveClient(fake.host);
    await expect(client.execute("FORMAT_CARD")).rejects.toThrow(Cgo3Guard);
    expect(fake.requests).toHaveLength(0);
    await client.execute("FORMAT_CARD", {}, { confirm: "FORMAT" });
    expect(fake.requests.map((q) => q.get("CMD"))).toEqual(["FORMAT_CARD"]);
  });

  it("refuses a malformed command name instead of putting it in a URL", async () => {
    fake = await startFakeCgi(() => ({}));
    const { client } = liveClient(fake.host);
    await expect(client.execute("GET_STATUS&CMD=FORMAT_CARD")).rejects.toThrow(Cgo3Guard);
    expect(fake.requests).toHaveLength(0);
  });

  it("sends the firmware's misspelled vidoe_mode key for SET_VIDEO_MODE", async () => {
    fake = await startFakeCgi(() => ({}));
    const { client } = liveClient(fake.host);
    await client.execute("SET_VIDEO_MODE", { video_mode: "4096x2160F24" });
    expect(fake.requests[0]!.get("vidoe_mode")).toBe("4096x2160F24");
    expect(fake.requests[0]!.has("video_mode")).toBe(false);
  });

  it("uses the configured spelling for the white balance command", async () => {
    fake = await startFakeCgi(() => ({}));
    const { client } = liveClient(fake.host);
    await client.setWhiteBalance(5);
    client.setWhiteBalanceCommand("SET_WHITEBLANCE_MODE");
    await client.setWhiteBalance(0);
    expect(fake.requests.map((q) => `${q.get("CMD")}:${q.get("mode")}`)).toEqual(["SET_WHITEBALANCE_MODE:5", "SET_WHITEBLANCE_MODE:0"]);
  });

  it("will not talk to a host outside the authorised scope", () => {
    client = new Cgo3Client(createDefaultScope(CORE_DIR), new EvidenceLedger(), { heartbeatMs: 0 });
    expect(() => client!.setMode({ simulated: false, host: "10.0.0.5" })).toThrow(/scope/i);
  });
});

describe("Cgo3Client (simulator)", () => {
  it("answers in the documented field shapes and records synthetic evidence", async () => {
    const ledger = new EvidenceLedger();
    client = new Cgo3Client(createDefaultScope(CORE_DIR), ledger, { heartbeatMs: 0 });
    const result = await client.execute("GET_SPACE_FREE");
    expect(result.simulated).toBe(true);
    expect(typeof (result.raw as { param?: unknown }).param).toBe("number");
    expect(ledger.all()[0]!.epistemic_class).toBe("synthetic");
    expect(client.link(Date.now()).source).toBe("sim");
  });
});
