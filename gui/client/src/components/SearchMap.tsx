import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SearchWaypoint, TelemetryEnvelope } from "@shared/contracts";
import { getJson } from "../api";
import { useI18n } from "../i18n";
import { aircraftView } from "../logic/cockpit";
import { buildLawnmowerPreview } from "../utils/coordinates";
import { Icon } from "./ui/Icons";

type Base = "satellite" | "street" | "offline";
type LatLon = { latitude: number; longitude: number };
const TRAIL_LIMIT = 2000;
const BASE_KEY = "manar.map";

const TILES: Record<Base, { url: string; attribution: string }> = {
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
  },
  street: { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: "© OpenStreetMap contributors" },
  // gui/tiles/{z}/{x}/{y}.png, served by the bridge: the CGO3 Wi-Fi has no internet.
  offline: { url: "/tiles/{z}/{x}/{y}.png", attribution: "Offline tiles" },
};

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
function stored(): Base | null {
  try {
    const v = window.localStorage.getItem(BASE_KEY);
    return v === "satellite" || v === "street" || v === "offline" ? v : null;
  } catch {
    return null;
  }
}
function store(base: Base): void {
  try {
    window.localStorage.setItem(BASE_KEY, base);
  } catch {
    // Preference only.
  }
}

/** Plain background under the imagery, so a missing tile shows a grid instead of a hole. */
class Backdrop extends L.GridLayer {
  override createTile(): HTMLElement {
    const tile = document.createElement("canvas");
    const size = this.getTileSize();
    tile.width = size.x;
    tile.height = size.y;
    const ctx = tile.getContext("2d");
    if (ctx) {
      ctx.fillStyle = cssVar("--map-grid-bg");
      ctx.fillRect(0, 0, size.x, size.y);
      ctx.strokeStyle = cssVar("--map-grid-line");
      ctx.strokeRect(0.5, 0.5, size.x, size.y);
    }
    return tile;
  }
}

function aircraftIcon(kind: "primary" | "replay", heading: number | null): L.DivIcon {
  const rotate = heading === null ? "" : `transform:rotate(${heading}deg);`;
  const shape = heading === null ? '<polygon points="14,4 24,14 14,24 4,14" stroke-width="2"/>' : '<polygon points="14,2 24,24 14,19 4,24" stroke-width="2"/>';
  return L.divIcon({ className: `mk-aircraft ${kind}`, html: `<svg width="28" height="28" viewBox="0 0 28 28" style="${rotate}">${shape}</svg>`, iconSize: [28, 28], iconAnchor: [14, 14] });
}

const valid = (p: { latitude: number | null; longitude: number | null } | null | undefined): p is LatLon =>
  !!p && p.latitude !== null && p.longitude !== null && Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && !(p.latitude === 0 && p.longitude === 0);

function pushTrail(trail: LatLon[], p: LatLon): LatLon[] {
  const last = trail[trail.length - 1];
  if (last && Math.abs(last.latitude - p.latitude) + Math.abs(last.longitude - p.longitude) < 1e-6) return trail;
  return [...trail, p].slice(-TRAIL_LIMIT);
}

interface Props {
  env: TelemetryEnvelope | null;
  draft: SearchWaypoint[];
  theme: string;
  /** Present while the plan can be edited: a map click adds a point. */
  onAdd?: (lat: number, lon: number) => void;
  onRemove?: (index: number) => void;
}

export function SearchMap({ env, draft, theme, onAdd, onRemove }: Props) {
  const { t } = useI18n();
  const el = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const backdrop = useRef<Backdrop | null>(null);
  const planLayer = useRef<L.LayerGroup | null>(null);
  const liveLayer = useRef<L.LayerGroup | null>(null);
  const trail = useRef<LatLon[]>([]);
  const replayTrail = useRef<LatLon[]>([]);
  const replayKey = useRef("");
  const addRef = useRef(onAdd);
  addRef.current = onAdd;
  const removeRef = useRef(onRemove);
  removeRef.current = onRemove;
  const [offlineAvailable, setOfflineAvailable] = useState(false);
  const [base, setBase] = useState<Base>(() => stored() ?? "satellite");
  const [tilesFailing, setTilesFailing] = useState(false);
  const [follow, setFollow] = useState(true);

  const cfg = env?.core?.config ?? null;
  const home: LatLon | null = cfg ? { latitude: cfg.home_base_latitude, longitude: cfg.home_base_longitude } : null;
  const rt = env?.coreProcess.ready ? (env.core?.runtime ?? null) : null;
  const plan = env?.core?.searchPlan ?? null;
  const lockedPoints = plan?.locations ?? [];
  const locked = lockedPoints.length > 0;
  const points = locked ? lockedPoints : draft;
  const aircraft = aircraftView(env);
  const primary = aircraft && valid(aircraft) ? { latitude: aircraft.latitude!, longitude: aircraft.longitude! } : null;
  const replay = env?.links.q500.source === "replay" && valid(env.q500) ? { latitude: env.q500.latitude!, longitude: env.q500.longitude! } : null;

  useEffect(() => {
    getJson<{ offlineTiles: boolean }>("/api/map")
      .then((r) => {
        setOfflineAvailable(r.offlineTiles);
        if (r.offlineTiles && !stored()) setBase("offline");
      })
      .catch(() => undefined);
  }, []);

  // The map, once.
  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { center: [25.276987, 55.296249], zoom: 16, zoomControl: false, attributionControl: true });
    m.attributionControl.setPrefix(false);
    L.control.zoom({ position: "topleft" }).addTo(m);
    L.control.scale({ imperial: false, position: "bottomright" }).addTo(m);
    backdrop.current = new Backdrop({ maxZoom: 22, zIndex: 0 });
    backdrop.current.addTo(m);
    planLayer.current = L.layerGroup().addTo(m);
    liveLayer.current = L.layerGroup().addTo(m);
    m.on("click", (e: L.LeafletMouseEvent) => addRef.current?.(Math.round(e.latlng.lat * 1e6) / 1e6, Math.round(e.latlng.lng * 1e6) / 1e6));
    m.on("dragstart", () => setFollow(false));
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    backdrop.current?.redraw();
  }, [theme]);

  // Imagery. Errors with no tile loaded mean no internet and no offline tiles.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const spec = TILES[base];
    const layer = L.tileLayer(spec.url, { maxNativeZoom: 19, maxZoom: 22, attribution: spec.attribution, zIndex: 1 });
    let loaded = 0;
    let failed = 0;
    layer.on("tileload", () => {
      loaded += 1;
      setTilesFailing(false);
    });
    layer.on("tileerror", () => {
      failed += 1;
      if (loaded === 0 && failed >= 4) setTilesFailing(true);
    });
    setTilesFailing(false);
    layer.addTo(m);
    return () => {
      m.removeLayer(layer);
    };
  }, [base]);

  useEffect(() => {
    if (home && map.current && !primary) map.current.setView([home.latitude, home.longitude], map.current.getZoom(), { animate: false });
    // Centre on home once it is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home?.latitude, home?.longitude]);

  // Plan: home, search points, sweeps and route. Rebuilt only when they change.
  const planKey = useMemo(
    () =>
      JSON.stringify({
        home,
        points: points.map((p) => [p.latitude, p.longitude, p.id ?? null]),
        origin: plan?.origin ?? null,
        locked,
        editable: !!onRemove,
        cur: rt?.search.current_location_id ?? 0,
        dims: cfg ? [cfg.search_width, cfg.search_height, cfg.row_spacing, cfg.home_arrival_radius] : null,
      }),
    [home, points, plan?.origin, locked, onRemove, rt?.search.current_location_id, cfg],
  );
  useEffect(() => {
    const layer = planLayer.current;
    if (!layer) return;
    layer.clearLayers();
    if (home) {
      L.circle([home.latitude, home.longitude], { radius: cfg?.home_arrival_radius ?? 100, className: "ln-home", weight: 1.5, dashArray: "6 4", fillOpacity: 0.08, interactive: false }).addTo(layer);
      // Label sits above the home point so the parked aircraft does not cover it.
      L.marker([home.latitude, home.longitude], { icon: L.divIcon({ className: "", html: `<div class="mk-label mk-home">${t("map.home")}</div>`, iconSize: [0, 0], iconAnchor: [0, 0] }), keyboard: false, interactive: false }).addTo(layer);
    }
    if (points.length === 0) return;
    const start = locked && plan?.origin ? plan.origin : home;
    const route: L.LatLngExpression[] = start ? [[start.latitude, start.longitude]] : [];
    points.forEach((p, i) => {
      route.push([p.latitude, p.longitude]);
      const current = locked && rt?.search.current_location_id === i + 1;
      const marker = L.marker([p.latitude, p.longitude], {
        icon: L.divIcon({ className: "", html: `<div class="mk-wp ${current ? "current" : ""}">${p.id ?? i + 1}</div>`, iconAnchor: [12, 12] }),
        keyboard: false,
        title: !locked && removeRef.current ? t("mc.removePoint", { n: i + 1 }) : undefined,
      });
      if (!locked) marker.on("click", () => removeRef.current?.(i));
      marker.addTo(layer);
      if (cfg) L.polyline(buildLawnmowerPreview(p.latitude, p.longitude, cfg.search_width, cfg.search_height, cfg.row_spacing), { className: "ln-sweep", weight: 1.5, opacity: 0.7, dashArray: "4 4", interactive: false }).addTo(layer);
    });
    if (home) route.push([home.latitude, home.longitude]);
    L.polyline(route, { className: `ln-route ${locked ? "" : "draft"}`, weight: 2.5, dashArray: locked ? undefined : "6 6", interactive: false }).addTo(layer);
    // planKey captures every input used here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planKey, t]);

  // Moving things: aircraft, trails, destination, candidates. Cheap to redraw at 4 Hz.
  useEffect(() => {
    const layer = liveLayer.current;
    const m = map.current;
    if (!layer || !m) return;
    layer.clearLayers();

    if (primary) {
      trail.current = pushTrail(trail.current, primary);
      if (trail.current.length > 1) L.polyline(trail.current.map((p) => [p.latitude, p.longitude] as L.LatLngExpression), { className: "ln-trail", weight: 2, opacity: 0.85, interactive: false }).addTo(layer);
      if (rt?.flight.launched && (rt.destination.latitude !== primary.latitude || rt.destination.longitude !== primary.longitude)) {
        L.polyline([[primary.latitude, primary.longitude], [rt.destination.latitude, rt.destination.longitude]], { className: "ln-dest", weight: 2, dashArray: "3 4", interactive: false }).addTo(layer);
      }
      L.marker([primary.latitude, primary.longitude], { icon: aircraftIcon("primary", aircraft?.heading ?? null), keyboard: false, interactive: false }).addTo(layer);
    }

    const key = env?.flightLog.filename ?? "";
    if (key !== replayKey.current) {
      replayKey.current = key;
      replayTrail.current = [];
    }
    if (replay) {
      replayTrail.current = pushTrail(replayTrail.current, replay);
      if (replayTrail.current.length > 1) L.polyline(replayTrail.current.map((p) => [p.latitude, p.longitude] as L.LatLngExpression), { className: "ln-trail-replay", weight: 2, opacity: 0.85, interactive: false }).addTo(layer);
      L.marker([replay.latitude, replay.longitude], { icon: aircraftIcon("replay", env?.q500?.yawDeg ?? null), keyboard: false, interactive: false }).addTo(layer);
    }

    for (const c of env?.detections ?? []) {
      if (!c.position || c.status === "rejected") continue;
      const label = c.status === "approved" ? "✓" : c.confidence !== null ? `${Math.round(c.confidence * 100)}%` : "?";
      L.marker([c.position.latitude, c.position.longitude], {
        icon: L.divIcon({ className: "", html: `<div class="mk-cand ${c.status === "approved" ? "approved" : ""}">${label}</div>`, iconAnchor: [16, 10] }),
        keyboard: false,
        interactive: false,
      }).addTo(layer);
    }

    const target = primary ?? replay;
    if (follow && target) {
      const inner = m.getBounds().pad(-0.25);
      if (!inner.contains([target.latitude, target.longitude])) m.panTo([target.latitude, target.longitude], { animate: false });
    }
  }, [env, primary?.latitude, primary?.longitude, replay?.latitude, replay?.longitude, follow]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (b: Base) => {
    setBase(b);
    store(b);
  };
  const bases: Base[] = offlineAvailable ? ["satellite", "street", "offline"] : ["satellite", "street"];

  return (
    <div className={`map ${onAdd ? "adding" : ""}`}>
      <div ref={el} className="map-canvas" role="application" aria-label={t("map.label")} />
      <div className="map-tools">
        <div className="seg" role="group">
          {bases.map((b) => (
            <button key={b} type="button" aria-pressed={base === b} onClick={() => choose(b)}>
              {t(`map.${b}`)}
            </button>
          ))}
        </div>
        <button type="button" className="map-btn" aria-pressed={follow} title={t("map.follow")} aria-label={t("map.follow")} onClick={() => setFollow((f) => !f)}>
          <Icon name="follow" />
        </button>
      </div>
      {tilesFailing && <span className="map-note">{t("map.noTiles")}</span>}
    </div>
  );
}
