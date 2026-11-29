import type { TelemetryEnvelope } from "@shared/contracts";
import { isKey, useI18n } from "../i18n";
import { aircraftView, distanceM } from "../logic/cockpit";
import { fmt } from "../utils/format";

function Vital({ label, value, unit, state = "" }: { label: string; value: string; unit: string; state?: string }) {
  return (
    <div className={`vital ${state}`}>
      <span className="vital-label">{label}</span>
      <span className="vital-value mono">
        {value}
        {value !== "—" && unit && <small>{unit}</small>}
      </span>
    </div>
  );
}

/** Four numbers the operator watches: battery, altitude, speed, distance home. */
export function AircraftCard({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const a = aircraftView(env);
  const cfg = env?.core?.config ?? null;
  if (!a) {
    return (
      <section className="card aircraft">
        <p className="muted">{t("ac.none")}</p>
      </section>
    );
  }
  const pos = a.latitude !== null && a.longitude !== null ? { latitude: a.latitude, longitude: a.longitude } : null;
  const home = cfg ? { latitude: cfg.home_base_latitude, longitude: cfg.home_base_longitude } : null;
  const toHome = pos && home ? distanceM(pos, home) : null;
  const pct = a.batteryPct;
  const batteryState = pct === null || !cfg ? "" : pct <= cfg.battery_emergency_rtl ? "bad" : pct <= cfg.battery_warning ? "warn" : "ok";
  const modeKey = `mode.${a.mode}`;

  return (
    <section className="card aircraft" aria-label={t("ac.title")}>
      <header className="card-head">
        <h2>{t("ac.title")}</h2>
        {a.mode && <span className="chip">{isKey(modeKey) ? t(modeKey) : a.mode}</span>}
        <span className="grow" />
        <span className="source-note" title={a.source === "q500" ? t("ac.q500") : t("ac.core")}>
          {a.source === "q500" ? "Q500" : t("top.core")}
        </span>
      </header>
      <div className="vitals">
        <Vital label={t("ac.battery")} value={pct !== null ? fmt(pct, 0) : fmt(a.voltage, 1)} unit={pct !== null ? "%" : "V"} state={batteryState} />
        <Vital label={t("ac.altitude")} value={fmt(a.altitude, 0)} unit="m" />
        <Vital label={t("ac.speed")} value={fmt(a.speed, 1)} unit="m/s" />
        <Vital label={t("ac.home")} value={toHome === null ? "—" : toHome >= 1000 ? (toHome / 1000).toFixed(1) : String(Math.round(toHome))} unit={toHome !== null && toHome >= 1000 ? "km" : "m"} />
      </div>
    </section>
  );
}
