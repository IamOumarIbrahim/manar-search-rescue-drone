import { describe, expect, it } from "vitest";
import { EvidenceLedger } from "../bridge/evidence/evidenceLedger";

const cgiCall = (cmd: string, simulated: boolean) => ({
  url: `http://192.168.42.1/cgi-bin/cgi?CMD=${cmd}`,
  cmd,
  params: {},
  method: "GET",
  httpStatus: 200,
  latencyMs: 12,
  startedAt: "2026-11-29T10:00:00.000Z",
  responseText: '{"rval":0}',
  simulated,
});

describe("EvidenceLedger", () => {
  it("stores a simulated CGO3 call as synthetic even when the caller claims observation", () => {
    const ledger = new EvidenceLedger();
    const rec = ledger.record({ source_type: "cgo3_http", epistemic_class: "observation", summary: "sim", raw_payload: cgiCall("TAKE_PHOTO", true) });
    expect(rec.epistemic_class).toBe("synthetic");
  });

  it("keeps live and simulated calls in separate API surfaces", () => {
    const ledger = new EvidenceLedger();
    ledger.record({ source_type: "cgo3_http", epistemic_class: "observation", summary: "live", raw_payload: cgiCall("GET_STATUS", false) });
    ledger.record({ source_type: "cgo3_http", epistemic_class: "synthetic", summary: "sim", raw_payload: cgiCall("GET_STATUS", true) });
    ledger.record({ source_type: "cgo3_http", epistemic_class: "synthetic", summary: "sim", raw_payload: cgiCall("TAKE_PHOTO", true) });
    const surface = ledger.getApiSurface();
    expect(surface.live.map((g) => g.cmd)).toEqual(["GET_STATUS"]);
    expect(surface.sim.map((g) => g.cmd).sort()).toEqual(["GET_STATUS", "TAKE_PHOTO"]);
  });

  it("filters by epistemic class and paginates newest first", () => {
    const ledger = new EvidenceLedger();
    for (let i = 0; i < 5; i++) ledger.record({ source_type: "manar_core", epistemic_class: "inference", summary: `n${i}`, raw_payload: i });
    ledger.record({ source_type: "manar_core", epistemic_class: "unknown", summary: "u", raw_payload: null });
    const page = ledger.query({ epistemicClass: "inference", offset: 1, limit: 2 });
    expect(page.total).toBe(5);
    expect(page.items.map((r) => r.summary)).toEqual(["n3", "n2"]);
  });

  it("imports REA output as an inference and keeps REA's own limitations", () => {
    const ledger = new EvidenceLedger();
    const rec = ledger.importRea({ summary: "CGI handler table in cgi binary", limitations: ["static analysis only"], unknowns: ["auth"] }, "cgo3-firmware.json");
    expect(rec.source_type).toBe("rea_import");
    expect(rec.epistemic_class).toBe("inference");
    expect(rec.limitations).toContain("static analysis only");
    expect(rec.summary).toMatch(/cgo3-firmware\.json/);
  });

  it("rejects REA input that is not a JSON object", () => {
    expect(() => new EvidenceLedger().importRea("not json", "x")).toThrow(/object/i);
  });
});
