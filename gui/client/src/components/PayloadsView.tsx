import { useState } from "react";
import { CGO3_IQ_LABELS, CGO3_WB_LABELS, CONSEQUENTIAL_COMPONENTS, MANAR_COMPONENTS, type ManarComponentName, type TelemetryEnvelope } from "@shared/contracts";
import { sendJsonRaw } from "../api";
import { useI18n, type TranslationKey } from "../i18n";
import type { Send } from "../useCommand";
import { fmtDuration } from "../utils/format";
import { Icon } from "./ui/Icons";
import { useToasts } from "./ui/Toasts";

const VIDEO_MODES = ["4096x2160F24", "3840x2160F30", "1920x1080F60", "1920x1080F30"];
const SENSORS = MANAR_COMPONENTS.filter((c) => !CONSEQUENTIAL_COMPONENTS.includes(c));
const SIGNALS = MANAR_COMPONENTS.filter((c) => CONSEQUENTIAL_COMPONENTS.includes(c));

function CameraCard({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const toast = useToasts();
  const [busy, setBusy] = useState(false);
  const cgo3 = env?.cgo3 ?? null;
  const online = !!env?.links.cgo3.connected;
  const off = !online || busy;

  const exec = async (label: string, cmd: string, params: Record<string, string | number> = {}) => {
    setBusy(true);
    try {
      const res = await sendJsonRaw<{ ok?: boolean; error?: string | null }>("POST", "/api/cgo3/cmd", { cmd, params });
      if (!res.ok || !res.body?.ok) toast.show("error", t("cam.failed", { cmd: label, note: res.body?.error ?? String(res.status) }));
      else toast.show("ok", t("cam.done", { cmd: label }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <header className="card-head">
        <h2>{t("cam.title")}</h2>
        {cgo3?.recording && <span className="chip rec mono">{t("cam.recording", { t: fmtDuration(cgo3.recordTimeSec) })}</span>}
      </header>
      {!online && <p className="muted">{t("cam.offline")}</p>}
      <div className="row">
        <button type="button" className="btn btn-touch" disabled={off} onClick={() => void exec(t("cam.photo"), "TAKE_PHOTO")}>
          <Icon name="camera" />
          {t("cam.photo")}
        </button>
        <button
          type="button"
          className={`btn btn-touch ${cgo3?.recording ? "btn-danger" : ""}`}
          disabled={off}
          onClick={() => void exec(cgo3?.recording ? t("cam.stop") : t("cam.record"), cgo3?.recording ? "STOP_RECORD" : "START_RECORD")}
        >
          <Icon name="record" />
          {cgo3?.recording ? t("cam.stop") : t("cam.record")}
        </button>
      </div>
      <div className="form-grid">
        <label className="field">
          <span>{t("cam.profile")}</span>
          <select className="select" value={cgo3?.iqType ?? ""} disabled={off} onChange={(e) => void exec(t("cam.profile"), "SET_IQ_TYPE", { mode: e.target.value })}>
            {cgo3?.iqType == null && <option value="">—</option>}
            {Object.entries(CGO3_IQ_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("cam.wb")}</span>
          <select className="select" value={cgo3?.whiteBalance ?? ""} disabled={off} onChange={(e) => void exec(t("cam.wb"), cgo3?.whiteBalanceCommand ?? "SET_WHITEBALANCE_MODE", { mode: e.target.value })}>
            {cgo3?.whiteBalance == null && <option value="">—</option>}
            {Object.entries(CGO3_WB_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("cam.videoMode")}</span>
          <select className="select mono" value={cgo3?.videoMode ?? ""} disabled={off} onChange={(e) => void exec(t("cam.videoMode"), "SET_VIDEO_MODE", { video_mode: e.target.value })}>
            {(!cgo3?.videoMode || !VIDEO_MODES.includes(cgo3.videoMode)) && <option value={cgo3?.videoMode ?? ""}>{cgo3?.videoMode ?? "—"}</option>}
            {VIDEO_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </div>
      {online && (
        <p className="muted small">
          {t("cam.sd")}: <span className="mono">{cgo3?.sdFree ?? "—"}</span>
        </p>
      )}
    </section>
  );
}

function PayloadCard({ env, send, busy }: { env: TelemetryEnvelope | null; send: Send; busy: boolean }) {
  const { t } = useI18n();
  const comps = env?.core?.runtime.components;
  const ready = !!(env?.coreProcess.ready && comps);
  const name = (c: ManarComponentName) => t(`comp.${c}` as TranslationKey);

  const toggle = (c: ManarComponentName, on: boolean) => {
    const label = name(c);
    // Signals act on people around the aircraft: confirm before turning one on.
    const confirm =
      !on && CONSEQUENTIAL_COMPONENTS.includes(c)
        ? { title: t("pay.confirmTitle", { name: label }), body: t("pay.confirmBody"), danger: true, confirmLabel: t("pay.on"), typeToConfirm: c === "smoke_marker" ? t("pay.typeSmoke") : undefined }
        : undefined;
    void send({ command: "CHANGE_COMPONENT", arguments: { component: c, enabled: !on } }, { confirm, label });
  };

  const group = (list: readonly ManarComponentName[]) => (
    <div className="switches">
      {list.map((c) => {
        const on = comps?.[c] ?? false;
        return (
          <button key={c} type="button" className="switch" role="switch" aria-checked={on} disabled={!ready || busy} onClick={() => toggle(c, on)}>
            <span>{name(c)}</span>
            <span className="switch-state">{on ? t("pay.on") : t("pay.off")}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <section className="card">
      <header className="card-head">
        <h2>{t("pay.sensors")}</h2>
        <span className="grow" />
        <button type="button" className="btn" disabled={!ready || busy} onClick={() => void send({ command: "CHANGE_COMPONENTS", arguments: { components: [...SENSORS], enabled: true } }, { label: t("pay.sensors") })}>
          {t("pay.allOn")}
        </button>
        <button type="button" className="btn" disabled={!ready || busy} onClick={() => void send({ command: "CHANGE_COMPONENTS", arguments: { components: [...SENSORS], enabled: false } }, { label: t("pay.sensors") })}>
          {t("pay.allOff")}
        </button>
      </header>
      {group(SENSORS)}
      <header className="card-head">
        <h2>{t("pay.signals")}</h2>
      </header>
      {group(SIGNALS)}
    </section>
  );
}

export function PayloadsView({ env, send, busy }: { env: TelemetryEnvelope | null; send: Send; busy: boolean }) {
  return (
    <div className="page two-col">
      <CameraCard env={env} />
      <PayloadCard env={env} send={send} busy={busy} />
    </div>
  );
}
