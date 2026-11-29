import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { postJson, startBridge, type BridgeHarness } from "./helpers/bridgeHarness";

let b: BridgeHarness;
beforeAll(async () => {
  b = await startBridge();
});
afterAll(async () => {
  await b.close();
});

function rawRequest(opts: http.RequestOptions, body?: string): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: b.port, ...opts }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

describe("bridge security", () => {
  it("serves the state envelope to a local client", async () => {
    const res = await fetch(`${b.base}/api/state`);
    expect(res.status).toBe(200);
    const env = await res.json();
    expect(env.links.core.source).toBe("live");
    expect(env.q500).toBeNull();
  });

  it("refuses a state-changing request that is not JSON", async () => {
    const res = await fetch(`${b.base}/api/core/command`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "RTL" });
    expect(res.status).toBe(415);
  });

  it("refuses a state-changing request from another web origin", async () => {
    const res = await postJson(`${b.base}/api/core/command`, { command: "RTL" }, { Origin: "http://evil.example" });
    expect(res.status).toBe(403);
  });

  it("never sends CORS headers", async () => {
    const get = await fetch(`${b.base}/api/state`, { headers: { Origin: "http://evil.example" } });
    expect(get.headers.get("access-control-allow-origin")).toBeNull();
    const pre = await fetch(`${b.base}/api/core/command`, { method: "OPTIONS", headers: { Origin: "http://evil.example", "Access-Control-Request-Method": "POST" } });
    expect(pre.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("refuses a request whose Host is not local (DNS rebinding)", async () => {
    const res = await rawRequest({ path: "/api/state", method: "GET", headers: { Host: "evil.example:4310" } });
    expect(res.status).toBe(403);
  });

  it("answers malformed JSON with a JSON 400, not a crash", async () => {
    const res = await rawRequest({ path: "/api/core/command", method: "POST", headers: { "Content-Type": "application/json" } }, "{not json");
    expect(res.status).toBe(400);
    expect(JSON.parse(res.text).error).toBeTruthy();
    expect((await fetch(`${b.base}/api/state`)).status).toBe(200);
  });

  it("refuses a WebSocket from another web origin and accepts a local one", async () => {
    const rejected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${b.port}/ws`, { headers: { Origin: "http://evil.example" } });
      ws.on("open", () => {
        ws.close();
        resolve(false);
      });
      ws.on("error", () => resolve(true));
      ws.on("unexpected-response", () => resolve(true));
    });
    expect(rejected).toBe(true);
    const first = await new Promise<{ type: string }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${b.port}/ws`, { headers: { Origin: `http://localhost:5173` } });
      ws.on("message", (data) => {
        ws.close();
        resolve(JSON.parse(String(data)));
      });
      ws.on("error", reject);
    });
    expect(first.type).toBe("telemetry");
  });
});
