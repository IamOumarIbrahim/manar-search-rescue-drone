import type { EvidenceRecord } from "../../shared/contracts.js";
import { isCgiPayload } from "../evidence/evidenceLedger.js";
import { BRIDGE_NAME, BRIDGE_VERSION } from "../version.js";

export interface HarEntry {
  startedDateTime: string;
  time: number;
  request: {
    method: string;
    url: string;
    httpVersion: string;
    cookies: never[];
    headers: Array<{ name: string; value: string }>;
    queryString: Array<{ name: string; value: string }>;
    headersSize: number;
    bodySize: number;
  };
  response: {
    status: number;
    statusText: string;
    httpVersion: string;
    cookies: never[];
    headers: Array<{ name: string; value: string }>;
    content: { size: number; mimeType: string; text?: string };
    redirectURL: string;
    headersSize: number;
    bodySize: number;
  };
  cache: Record<string, never>;
  timings: { send: number; wait: number; receive: number };
  comment?: string;
}

export interface Har {
  log: { version: "1.2"; creator: { name: string; version: string }; entries: HarEntry[] };
}

/**
 * HAR 1.2 of the live CGO3 calls only (simulated calls and calls that got no
 * HTTP response are left out). Input for reverse-api-engineer's engineer mode.
 */
export function buildHar(records: EvidenceRecord[]): Har {
  const entries: HarEntry[] = [];
  for (const rec of [...records].reverse()) {
    if (rec.source_type !== "cgo3_http" || !isCgiPayload(rec.raw_payload)) continue;
    const p = rec.raw_payload;
    if (p.simulated || p.httpStatus === null) continue;
    const url = new URL(p.url);
    const text = p.responseText ?? "";
    entries.push({
      startedDateTime: p.startedAt,
      time: p.latencyMs,
      request: {
        method: p.method,
        url: p.url,
        httpVersion: "HTTP/1.1",
        cookies: [],
        headers: [],
        queryString: [...url.searchParams.entries()].map(([name, value]) => ({ name, value })),
        headersSize: -1,
        bodySize: 0,
      },
      response: {
        status: p.httpStatus,
        statusText: p.httpStatus === 200 ? "OK" : "",
        httpVersion: "HTTP/1.1",
        cookies: [],
        headers: [],
        content: { size: Buffer.byteLength(text), mimeType: looksLikeJson(text) ? "application/json" : "text/plain", text },
        redirectURL: "",
        headersSize: -1,
        bodySize: Buffer.byteLength(text),
      },
      cache: {},
      timings: { send: 0, wait: p.latencyMs, receive: 0 },
      comment: rec.evidence_id,
    });
  }
  return { log: { version: "1.2", creator: { name: BRIDGE_NAME, version: BRIDGE_VERSION }, entries } };
}

function looksLikeJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}
