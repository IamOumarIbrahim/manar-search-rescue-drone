import { useState } from "react";
import type { TelemetryEnvelope } from "@shared/contracts";
import { sendJsonRaw } from "../api";
import { useI18n } from "../i18n";
import { useToasts } from "./ui/Toasts";

const CHANNELS = Array.from({ length: 16 }, (_, i) => 11 + i);

/** SR24 (802.15.4) sniffer: a CC2531 dongle read through whsniff, for live Q500 telemetry. */
export function SnifferPanel({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const toast = useToasts();
  const s = env?.sniffer ?? null;
  const [channel, setChannel] = useState(15);
  const idle = !!s && !s.running && !s.scan?.running;

  const call = async (url: string, body: unknown = {}) => {
    const res = await sendJsonRaw<{ error?: string }>("POST", url, body);
    if (!res.ok) toast.show("error", t("cmd.error", { note: res.body?.error ?? String(res.status) }));
  };

  return (
    <section className="card">
      <header className="card-head">
        <h2>{t("sn.title")}</h2>
      </header>
      {s?.available === false ? <p className="muted">{t("sn.unavailable")}</p> : <p className="muted small">{t("sn.ground")}</p>}
      {s?.error && <p className="field-error mono">{s.error}</p>}
      <div className="row">
        <select className="select mono narrow" value={channel} aria-label={t("sn.channel")} onChange={(e) => setChannel(Number(e.target.value))}>
          {CHANNELS.map((c) => (
            <option key={c} value={c}>
              {t("sn.channel")} {c}
            </option>
          ))}
        </select>
        {s?.running ? (
          <button type="button" className="btn" onClick={() => void call("/api/sniffer/stop")}>
            {t("sn.stop")}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={!idle} onClick={() => void call("/api/sniffer/start", { channel })}>
            {t("sn.start")}
          </button>
        )}
        <button type="button" className="btn" disabled={!idle} onClick={() => void call("/api/sniffer/scan")}>
          {s?.scan?.running ? t("sn.scanning") : t("sn.scan")}
        </button>
      </div>
      {s && (s.running || s.framesTotal > 0) && <p className="mono small">{t("sn.frames", { matched: s.framesMatched, total: s.framesTotal })}</p>}
      {s?.capturePath && (
        <p className="mono muted small">
          {t("sn.capture")}: {s.capturePath}
        </p>
      )}
      {s?.scan && s.scan.results.length > 0 && (
        <table className="table mono">
          <thead>
            <tr>
              <th>{t("sn.channel")}</th>
              <th>{t("sn.total")}</th>
              <th>{t("sn.matched")}</th>
            </tr>
          </thead>
          <tbody>
            {s.scan.results.map((r) => (
              <tr key={r.channel}>
                <td>{r.channel}</td>
                <td>{r.frames}</td>
                <td>{r.matched}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
