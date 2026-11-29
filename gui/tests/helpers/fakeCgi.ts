// Test-only stand-in for the CGO3's HTTP CGI server on 127.0.0.1.
import http from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeReply {
  status?: number;
  body?: string;
  delayMs?: number;
  hang?: boolean;
}

export interface FakeCgi {
  host: string;
  requests: URLSearchParams[];
  maxConcurrent: number;
  close(): Promise<void>;
}

export async function startFakeCgi(reply: (cmd: string, query: URLSearchParams) => FakeReply): Promise<FakeCgi> {
  let inFlight = 0;
  const sockets = new Set<import("node:net").Socket>();
  const state = { requests: [] as URLSearchParams[], maxConcurrent: 0 };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname !== "/cgi-bin/cgi") {
      res.writeHead(404).end();
      return;
    }
    state.requests.push(url.searchParams);
    inFlight += 1;
    state.maxConcurrent = Math.max(state.maxConcurrent, inFlight);
    const r = reply(url.searchParams.get("CMD") ?? "", url.searchParams);
    if (r.hang) return;
    setTimeout(() => {
      inFlight -= 1;
      res.writeHead(r.status ?? 200, { "Content-Type": "text/plain" }).end(r.body ?? '{"rval":0}');
    }, r.delayMs ?? 0);
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    host: `127.0.0.1:${port}`,
    get requests() {
      return state.requests;
    },
    get maxConcurrent() {
      return state.maxConcurrent;
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
