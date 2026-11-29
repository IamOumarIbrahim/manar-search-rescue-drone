import { useEffect, useRef, useState } from "react";
import type { LogEntry, TelemetryEnvelope } from "@shared/contracts";

import type { WsState } from "./logic/cockpit";

export type { WsState };
const LOG_RING = 2000;

/** Subscribes to the bridge WebSocket; reconnects with backoff (0.5 s to 8 s). */
export function useTelemetry(): { env: TelemetryEnvelope | null; wsState: WsState; logs: LogEntry[] } {
  const [env, setEnv] = useState<TelemetryEnvelope | null>(null);
  const [wsState, setWsState] = useState<WsState>("connecting");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    let socket: WebSocket | null = null;
    let retry: number | null = null;
    let delay = 500;
    let stopped = false;

    const connect = () => {
      setWsState("connecting");
      socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
      socket.onopen = () => {
        delay = 500;
        setWsState("open");
      };
      socket.onmessage = (event) => {
        let msg: { type: string; data?: TelemetryEnvelope; entries?: LogEntry[] };
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (msg.type === "telemetry" && msg.data) setEnv(msg.data);
        if (msg.type === "log" && msg.entries?.length) {
          const fresh = msg.entries.filter((e) => !seen.current.has(e.id));
          for (const e of fresh) seen.current.add(e.id);
          if (fresh.length) setLogs((prev) => [...prev, ...fresh].slice(-LOG_RING));
        }
      };
      socket.onclose = () => {
        setWsState("closed");
        if (stopped) return;
        retry = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 8000);
      };
      socket.onerror = () => socket?.close();
    };

    connect();
    return () => {
      stopped = true;
      if (retry !== null) window.clearTimeout(retry);
      const s = socket;
      if (!s) return;
      // Detach every handler so a socket closing late cannot overwrite the next socket's state.
      s.onmessage = null;
      s.onerror = null;
      s.onclose = null;
      // Closing a socket that is still connecting logs a browser warning; close it once it opens.
      if (s.readyState === WebSocket.CONNECTING) s.onopen = () => s.close();
      else s.close();
    };
  }, []);

  return { env, wsState, logs };
}
