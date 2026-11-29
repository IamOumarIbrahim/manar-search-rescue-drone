import { describe, expect, it } from "vitest";
import { buildHar } from "../bridge/cgo3/harExport";
import { EvidenceLedger } from "../bridge/evidence/evidenceLedger";

describe("buildHar", () => {
  it("exports only live CGO3 calls, with the keys HAR 1.2 requires", () => {
    const ledger = new EvidenceLedger();
    const base = { method: "GET", params: { mode: "video" }, latencyMs: 35, startedAt: "2026-11-29T10:00:00.000Z", responseText: '{"rval":0}' };
    ledger.record({ source_type: "cgo3_http", epistemic_class: "observation", summary: "live", raw_payload: { ...base, url: "http://192.168.42.1/cgi-bin/cgi?CMD=SET_CAM_MODE&mode=video", cmd: "SET_CAM_MODE", httpStatus: 200, simulated: false } });
    ledger.record({ source_type: "cgo3_http", epistemic_class: "synthetic", summary: "sim", raw_payload: { ...base, url: "http://192.168.42.1/cgi-bin/cgi?CMD=TAKE_PHOTO", cmd: "TAKE_PHOTO", httpStatus: 200, simulated: true } });
    ledger.record({ source_type: "cgo3_http", epistemic_class: "unknown", summary: "down", raw_payload: { ...base, url: "http://192.168.42.1/cgi-bin/cgi?CMD=GET_STATUS", cmd: "GET_STATUS", httpStatus: null, simulated: false } });

    const har = buildHar(ledger.all());
    expect(har.log.version).toBe("1.2");
    expect(har.log.creator.name).toBeTruthy();
    expect(har.log.entries).toHaveLength(1);
    const entry = har.log.entries[0]!;
    expect(entry.startedDateTime).toBe("2026-11-29T10:00:00.000Z");
    expect(entry.time).toBe(35);
    expect(entry.request).toMatchObject({ method: "GET", url: "http://192.168.42.1/cgi-bin/cgi?CMD=SET_CAM_MODE&mode=video", httpVersion: "HTTP/1.1", headersSize: -1, bodySize: 0 });
    expect(entry.request.queryString).toEqual([{ name: "CMD", value: "SET_CAM_MODE" }, { name: "mode", value: "video" }]);
    expect(entry.response).toMatchObject({ status: 200, redirectURL: "", headersSize: -1 });
    expect(entry.response.content).toEqual({ size: 10, mimeType: "application/json", text: '{"rval":0}' });
    expect(entry.timings).toEqual({ send: 0, wait: 35, receive: 0 });
    expect(entry.cache).toEqual({});
  });
});
