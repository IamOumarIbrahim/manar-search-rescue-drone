import { useEffect, useState } from "react";
import type { LinkStatus, TelemetryEnvelope } from "@shared/contracts";
import { getJson, sendJsonRaw } from "../api";
import { useI18n, type TranslationKey } from "../i18n";
import { linkState } from "../logic/cockpit";
import { ConfigView } from "./ConfigView";
import { Q500Panel } from "./Q500Panel";
import { ReLab } from "./ReLab";
import { ReplayPanel } from "./ReplayPanel";
import { SnifferPanel } from "./SnifferPanel";
import { StatusDot } from "./TopBar";
import { useToasts } from "./ui/Toasts";

type Tab = "links" | "settings" | "logs" | "eng";
const TABS: Array<[Tab, TranslationKey]> = [
  ["links", "sys.links"],
  ["settings", "sys.settings"],
  ["logs", "sys.flightLogs"],
  ["eng", "sys.engineering"],
];

interface HardwareProfile {
  source: "local" | "example";
  model: string | null;
  airframeSerial: string | null;
  st10Serial: string | null;
  cgo3Mac: string | null;
  error: string | null;
}

function useCall() {
  const { t } = useI18n();
  const toast = useToasts();
  return async (url: string, body: unknown) => {
    const res = await sendJsonRaw<{ error?: string }>("POST", url, body);
    if (!res.ok) toast.show("error", t("cmd.error", { note: res.body?.error ?? String(res.status) }));
    return res.ok;
  };
}

function LinksCard({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const call = useCall();
  const [host, setHost] = useState(env?.cgo3?.host ?? "192.168.42.1");
  const proc = env?.coreProcess;
  const exit = proc?.lastExit ? (proc.lastExit.signal ?? `code ${proc.lastExit.code}`) : null;
  const rows: Array<[TranslationKey, LinkStatus | undefined]> = [
    ["sys.core", env?.links.core],
    ["sys.camera", env?.links.cgo3],
    ["sys.video", env?.links.video],
    ["sys.telemetry", env?.links.q500],
  ];

  return (
    <section className="card">
      <header className="card-head">
        <h2>{t("sys.links")}</h2>
      </header>
      <table className="table">
        <tbody>
          {rows.map(([key, link]) => (
            <tr key={key}>
              <td>
                <StatusDot label={t(key)} state={linkState(link)} />
              </td>
              <td>{link?.detail ?? "—"}</td>
              <td className="mono muted" title={t("sys.updated")}>
                {link?.lastUpdateMs ? new Date(link.lastUpdateMs).toISOString().slice(11, 19) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="sub-block">
        <h3>{t("sys.core")}</h3>
        <div className="row">
          <button type="button" className="btn" disabled={proc?.running} onClick={() => void call("/api/core/process", { action: "start" })}>
            {t("sys.start")}
          </button>
          <button type="button" className="btn" disabled={!proc?.running} onClick={() => void call("/api/core/process", { action: "stop" })}>
            {t("sys.stop")}
          </button>
          <button type="button" className="btn" onClick={() => void call("/api/core/process", { action: "restart" })}>
            {t("sys.restart")}
          </button>
        </div>
        {exit && <p className="field-error">{t("sys.lastExit", { why: exit })}</p>}
        {proc?.error && <p className="field-error">{proc.error}</p>}
        {env?.core?.configError && <p className="field-error">{env.core.configError}</p>}
      </div>

      <div className="sub-block">
        <h3>{t("sys.camera")}</h3>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            void call("/api/cgo3/mode", { simulated: false, host });
          }}
        >
          <input className="input mono narrow" value={host} aria-label={t("sys.address")} onChange={(e) => setHost(e.target.value)} />
          <button type="submit" className="btn">
            {t("sys.connect")}
          </button>
        </form>
      </div>

      <div className="sub-block">
        <h3>{t("sys.video")}</h3>
        <div className="row">
          <button type="button" className="btn" onClick={() => void call("/api/video/source", { target: "live" })}>
            {t("sys.connect")}
          </button>
          <button type="button" className="btn" disabled={env?.links.video.source === "none"} onClick={() => void call("/api/video/source", { target: "none" })}>
            {t("sys.stop")}
          </button>
        </div>
      </div>
    </section>
  );
}

function DetectorCard({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const call = useCall();
  const d = env?.detector;
  if (!d) return null;
  return (
    <section className="card">
      <header className="card-head">
        <h2>{t("sys.detector")}</h2>
        <span className="grow" />
        <button type="button" className="switch compact" role="switch" aria-checked={d.enabled} onClick={() => void call("/api/detector", { enabled: !d.enabled })}>
          <span className="switch-state">{d.enabled ? t("sys.detectorOn") : t("sys.detectorOff")}</span>
        </button>
      </header>
      <p className="mono muted small">{t("sys.detectorStats", { frames: d.framesProcessed, ms: d.lastInferenceMs ?? "—" })}</p>
      {d.error && <p className="field-error">{d.error}</p>}
    </section>
  );
}

function HardwareCard({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const [hw, setHw] = useState<HardwareProfile | null>(null);
  useEffect(() => {
    getJson<HardwareProfile>("/api/hardware")
      .then(setHw)
      .catch(() => setHw(null));
  }, []);
  const rows: Array<[TranslationKey, string | null | undefined]> = [
    ["sys.model", hw?.model],
    ["sys.airframe", hw?.airframeSerial],
    ["sys.st10", hw?.st10Serial],
    ["sys.mac", hw?.cgo3Mac],
    ["sys.fw", env?.cgo3?.fwVersion],
  ];
  return (
    <section className="card">
      <header className="card-head">
        <h2>{t("sys.aircraft")}</h2>
      </header>
      <dl className="facts">
        {rows.map(([key, value]) => (
          <div key={key}>
            <dt>{t(key)}</dt>
            <dd className="mono">{value ?? "—"}</dd>
          </div>
        ))}
      </dl>
      {hw && hw.source !== "local" && <p className="muted small">{t("sys.hwMissing")}</p>}
      {hw?.error && <p className="field-error">{hw.error}</p>}
    </section>
  );
}

export function SystemView({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("links");
  return (
    <div className="page">
      <div className="tabbar" role="tablist">
        {TABS.map(([id, key]) => (
          <button key={id} type="button" role="tab" className="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {t(key)}
          </button>
        ))}
      </div>
      {tab === "links" && (
        <div className="two-col">
          <LinksCard env={env} />
          <div className="stack">
            <DetectorCard env={env} />
            <SnifferPanel env={env} />
            <HardwareCard env={env} />
          </div>
        </div>
      )}
      {tab === "settings" && <ConfigView env={env} />}
      {tab === "logs" && (
        <div className="two-col">
          <ReplayPanel env={env} />
          <Q500Panel env={env} />
        </div>
      )}
      {tab === "eng" && <ReLab env={env} />}
    </div>
  );
}
