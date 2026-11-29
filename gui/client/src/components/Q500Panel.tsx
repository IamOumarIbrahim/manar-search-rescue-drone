import type { TelemetryEnvelope } from "@shared/contracts";
import { useI18n } from "../i18n";
import { fmt } from "../utils/format";
import { Stat } from "./ui/Panel";

function Horizon({ roll, pitch }: { roll: number; pitch: number }) {
  return (
    <svg className="horizon" viewBox="0 0 100 100" role="img" aria-label={`Roll ${roll.toFixed(1)}°, pitch ${pitch.toFixed(1)}°`}>
      <defs>
        <clipPath id="q500-horizon-clip">
          <circle cx="50" cy="50" r="44" />
        </clipPath>
      </defs>
      <g clipPath="url(#q500-horizon-clip)">
        <g transform={`translate(50 50) rotate(${-roll}) translate(0 ${pitch * 1.4})`}>
          <rect className="sky" x="-90" y="-90" width="180" height="90" />
          <rect className="ground" x="-90" y="0" width="180" height="90" />
          <line className="line" x1="-90" y1="0" x2="90" y2="0" strokeWidth="1.5" />
        </g>
      </g>
      <circle className="ring" cx="50" cy="50" r="44" strokeWidth="2" />
      <path className="wings" d="M28 50H42L50 57L58 50H72" strokeWidth="2.5" />
    </svg>
  );
}

/** Full Q500 frame (live sniffer or flight-log replay). The cockpit shows only the vitals. */
export function Q500Panel({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const f = env?.q500 ?? null;
  return (
    <section className="card">
      <header className="card-head">
        <h2>{t("q.title")}</h2>
        <span className="grow" />
        {f && <span className="mono muted small">{f.timestamp}</span>}
      </header>
      {!f ? (
        <p className="muted">{t("q.none")}</p>
      ) : (
        <>
          <div className="row top">
            {f.rollDeg !== null && f.pitchDeg !== null && <Horizon roll={f.rollDeg} pitch={f.pitchDeg} />}
            <div className="stats grow">
              <Stat label={t("q.alt")} value={fmt(f.altitudeM, 1, "m")} />
              <Stat label={t("q.speed")} value={fmt(f.groundSpeedMs, 1, "m/s")} />
              <Stat label={t("q.voltage")} value={fmt(f.voltageV, 2, "V")} />
              <Stat label={t("q.yaw")} value={fmt(f.yawDeg, 0, "°")} />
              <Stat label={t("q.rssi")} value={fmt(f.fskRssiDbm, 0, "dBm")} />
              <Stat label={t("q.sats")} value={fmt(f.satellitesNum, 0)} />
              <Stat label={t("q.hacc")} value={fmt(f.gpsAccH, 1, "m")} />
              <Stat label={t("q.fmode")} value={f.fModeLabel ?? (f.fMode === null ? "—" : String(f.fMode))} small />
            </div>
          </div>
          <div className="row">
            <span className="muted">{t("q.flags")}:</span>
            {f.decodedFlags.length === 0 ? <span className="chip ok">{t("q.flagsNone")}</span> : f.decodedFlags.map((flag) => <span key={flag} className="chip bad">{flag}</span>)}
          </div>
        </>
      )}
    </section>
  );
}
