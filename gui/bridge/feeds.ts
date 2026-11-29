import type { LinkStatus, Q500Frame } from "../shared/contracts.js";
import type { BridgeDeps } from "./deps.js";
import type { AircraftPosition } from "./detector/detectionStore.js";

/** Live sniffer telemetry when connected, else the FlightLog replay, else no Q500 link. */
export function currentQ500(deps: Pick<BridgeDeps, "sniffer" | "flightLog">, now: number): { frame: Q500Frame | null; link: LinkStatus } {
  const sniffer = deps.sniffer;
  if (sniffer) {
    const link = sniffer.link(now);
    if (link.connected) return { frame: sniffer.frame(), link };
  }
  const replay = deps.flightLog.link(now);
  if (replay.source !== "none") return { frame: deps.flightLog.current(), link: replay };
  if (sniffer) return { frame: null, link: sniffer.link(now) };
  return { frame: null, link: replay };
}

/** Live Q500 radio position first, then the MANAR core's position, then a FlightLog replay; null if none. */
export function aircraftPosition(deps: Pick<BridgeDeps, "sniffer" | "flightLog" | "core">, now = Date.now()): AircraftPosition | null {
  const q = currentQ500(deps, now);
  const fix = (source: LinkStatus["source"]) =>
    q.frame && q.frame.latitude !== null && q.frame.longitude !== null && !(q.frame.latitude === 0 && q.frame.longitude === 0)
      ? { latitude: q.frame.latitude, longitude: q.frame.longitude, source }
      : null;
  if (q.link.source === "live") {
    const live = fix("live");
    if (live) return live;
  }
  const rt = deps.core.snapshot().runtime;
  if (rt && deps.core.supervisor.isReady()) return { latitude: rt.drone.latitude, longitude: rt.drone.longitude, source: "live" };
  return q.link.source === "replay" ? fix("replay") : null;
}
