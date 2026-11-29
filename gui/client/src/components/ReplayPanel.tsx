import { useRef } from "react";
import type { TelemetryEnvelope } from "@shared/contracts";
import { sendJsonRaw } from "../api";
import { useI18n } from "../i18n";
import { fmt } from "../utils/format";
import { useToasts } from "./ui/Toasts";

const SPEEDS = [1, 2, 5];

/** Post-flight review of an ST10+ Telemetry_*.csv, played back on its own timestamps. */
export function ReplayPanel({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const toast = useToasts();
  const fileInput = useRef<HTMLInputElement | null>(null);
  const log = env?.flightLog;

  const call = async (url: string, body: unknown = {}) => {
    const res = await sendJsonRaw<{ error?: string }>("POST", url, body);
    if (!res.ok) toast.show("error", t("cmd.error", { note: res.body?.error ?? String(res.status) }));
    return res.ok;
  };

  const upload = async (file: File) => {
    await call("/api/flightlog/upload", { filename: file.name, csv: await file.text() });
  };

  return (
    <section className="card">
      <header className="card-head">
        <h2>{t("rp.title")}</h2>
        {log?.synthetic && <span className="chip warn">{t("rp.synthetic")}</span>}
        <span className="grow" />
        {log?.loaded ? (
          <button type="button" className="btn" onClick={() => void call("/api/flightlog/unload")}>
            {t("rp.close")}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => fileInput.current?.click()}>
            {t("rp.open")}
          </button>
        )}
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
            e.target.value = "";
          }}
        />
      </header>
      {!log?.loaded ? (
        <p className="muted">{t("rp.none")}</p>
      ) : (
        <>
          <p className="mono small">
            {log.filename} · {t("rp.stats", { dur: fmt(log.stats?.durationSec, 0), alt: fmt(log.stats?.maxAltitudeM, 0), volt: fmt(log.stats?.minVoltageV, 1) })}
          </p>
          {log.stats && log.stats.missingColumns.length > 0 && <p className="field-error">{t("rp.missing", { cols: log.stats.missingColumns.join(", ") })}</p>}
          <div className="row">
            <button type="button" className="btn btn-primary btn-touch" onClick={() => void call("/api/flightlog/control", { playing: !log.playing })}>
              {log.playing ? t("rp.pause") : t("rp.play")}
            </button>
            <div className="seg" role="group">
              {SPEEDS.map((s) => (
                <button key={s} type="button" aria-pressed={log.speedMultiplier === s} onClick={() => void call("/api/flightlog/control", { speedMultiplier: s })}>
                  {s}×
                </button>
              ))}
            </div>
          </div>
          <input
            type="range"
            className="wide"
            aria-label={t("rp.position")}
            min={0}
            max={Math.max(0, log.totalRows - 1)}
            value={log.currentIndex}
            onChange={(e) => void call("/api/flightlog/control", { index: Number(e.target.value) })}
          />
        </>
      )}
    </section>
  );
}
