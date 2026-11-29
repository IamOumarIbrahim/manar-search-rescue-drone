import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import type { EpistemicClass, EvidenceRecord } from "../../shared/contracts.js";

export interface ApiSurfaceGroup {
  method: string;
  endpoint: string;
  cmd: string;
  callCount: number;
  lastStatus: number | null;
  lastRval: number | null;
  lastLatencyMs: number | null;
  evidenceIds: string[];
}

export interface RecordInput {
  source_type: EvidenceRecord["source_type"];
  epistemic_class: EpistemicClass;
  summary: string;
  raw_payload: unknown;
  limitations?: string[];
  repro_command?: string;
}

/** Shape of raw_payload for one CGO3 CGI call (live or simulated). */
export interface CgiCallPayload {
  url: string;
  cmd: string;
  params: Record<string, string | number | boolean>;
  method: "GET";
  httpStatus: number | null;
  latencyMs: number;
  startedAt: string;
  responseText: string | null;
  rval?: number | null;
  error?: string;
  simulated: boolean;
}

/**
 * REA-style evidence store: every record says how it was obtained
 * (observation, inference, unknown, synthetic) and what it cannot show.
 */
export class EvidenceLedger extends EventEmitter {
  private records: EvidenceRecord[] = [];
  private seq = 0;

  constructor(private readonly maxEntries = 1000) {
    super();
  }

  record(input: RecordInput): EvidenceRecord {
    this.seq += 1;
    const simulatedCall = input.source_type === "cgo3_http" && isCgiPayload(input.raw_payload) && input.raw_payload.simulated;
    const entry: EvidenceRecord = {
      evidence_id: `ev-${String(this.seq).padStart(4, "0")}`,
      timestamp: new Date().toISOString(),
      source_type: input.source_type,
      // A simulator response is never evidence about hardware.
      epistemic_class: simulatedCall ? "synthetic" : input.epistemic_class,
      summary: input.summary,
      sha256: crypto.createHash("sha256").update(JSON.stringify(input.raw_payload ?? null)).digest("hex"),
      raw_payload: input.raw_payload,
      limitations: input.limitations ?? [],
      repro_command: input.repro_command,
    };
    this.records.unshift(entry);
    if (this.records.length > this.maxEntries) this.records.length = this.maxEntries;
    this.emit("record", entry);
    return entry;
  }

  all(): EvidenceRecord[] {
    return [...this.records];
  }

  query(opts: { sourceType?: string; epistemicClass?: string; offset?: number; limit?: number } = {}) {
    const filtered = this.records.filter(
      (r) =>
        (!opts.sourceType || opts.sourceType === "all" || r.source_type === opts.sourceType) &&
        (!opts.epistemicClass || opts.epistemicClass === "all" || r.epistemic_class === opts.epistemicClass),
    );
    const offset = Math.max(0, Math.floor(opts.offset ?? 0));
    const limit = Math.min(200, Math.max(1, Math.floor(opts.limit ?? 50)));
    return { total: filtered.length, offset, limit, items: filtered.slice(offset, offset + limit) };
  }

  /** CGI commands seen, grouped by command, with live and simulated calls kept apart. */
  getApiSurface(): { live: ApiSurfaceGroup[]; sim: ApiSurfaceGroup[] } {
    const live = new Map<string, ApiSurfaceGroup>();
    const sim = new Map<string, ApiSurfaceGroup>();
    for (const rec of this.records) {
      if (rec.source_type !== "cgo3_http" || !isCgiPayload(rec.raw_payload)) continue;
      const p = rec.raw_payload;
      const groups = p.simulated ? sim : live;
      const existing = groups.get(p.cmd);
      if (existing) {
        existing.callCount += 1;
        if (existing.evidenceIds.length < 10) existing.evidenceIds.push(rec.evidence_id);
        continue;
      }
      groups.set(p.cmd, {
        method: p.method,
        endpoint: "/cgi-bin/cgi",
        cmd: p.cmd,
        callCount: 1,
        lastStatus: p.httpStatus,
        lastRval: rvalOf(p),
        lastLatencyMs: p.latencyMs,
        evidenceIds: [rec.evidence_id],
      });
    }
    return { live: [...live.values()], sim: [...sim.values()] };
  }

  /** Stores the JSON output of an REA analysis (rea … --json) as evidence. */
  importRea(json: unknown, label: string): EvidenceRecord {
    if (typeof json !== "object" || json === null) {
      throw new Error("REA import must be a JSON object or array.");
    }
    const obj = json as Record<string, unknown>;
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    const summary = typeof obj.summary === "string" ? `: ${obj.summary.slice(0, 200)}` : "";
    return this.record({
      source_type: "rea_import",
      epistemic_class: "inference",
      summary: `REA analysis imported from ${label}${summary}`,
      raw_payload: json,
      limitations: [
        ...strings(obj.limitations),
        ...strings(obj.unknowns).map((u) => `Unknown: ${u}`),
        "Imported REA output; the bridge did not re-run or verify the analysis.",
      ],
    });
  }

  exportBundle() {
    const count = (c: EpistemicClass) => this.records.filter((r) => r.epistemic_class === c).length;
    return {
      bundle_version: "1.1.0",
      schema: "manar.rea.evidence_bundle",
      generated_at: new Date().toISOString(),
      total_records: this.records.length,
      counts_by_class: {
        observation: count("observation"),
        inference: count("inference"),
        unknown: count("unknown"),
        synthetic: count("synthetic"),
      },
      api_surface: this.getApiSurface(),
      records: this.records,
    };
  }
}

export function isCgiPayload(value: unknown): value is CgiCallPayload {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return typeof v.cmd === "string" && typeof v.url === "string" && typeof v.simulated === "boolean";
}

function rvalOf(p: CgiCallPayload): number | null {
  if (typeof p.rval === "number") return p.rval;
  if (!p.responseText) return null;
  try {
    const parsed = JSON.parse(p.responseText) as { rval?: unknown };
    return typeof parsed.rval === "number" ? parsed.rval : null;
  } catch {
    return null;
  }
}
