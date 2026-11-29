import { useEffect, useState } from "react";
import type { LinkStatus, TelemetryEnvelope } from "@shared/contracts";
import { deriveMissionStage, type MissionStage } from "@shared/missionStage";
import { useI18n, type TranslationKey } from "../i18n";
import { linkState, type DotState } from "../logic/cockpit";
import type { WsState } from "../useTelemetry";
import { Icon } from "./ui/Icons";

const SEARCHING: MissionStage[] = ["SEARCH", "DETECT", "APPROACH", "HOVER_AND_VERIFY"];

export function StatusDot({ label, state, detail }: { label: string; state: DotState; detail?: string }) {
  const { t } = useI18n();
  const status = t(`dot.${state}` as TranslationKey);
  return (
    <span className={`dot-item ${state}`} title={`${label}: ${detail || status}`} role="listitem">
      <span className="dot" aria-hidden="true" />
      {label}
      <span className="sr-only">{status}</span>
    </span>
  );
}

function LinkDot({ label, link }: { label: string; link: LinkStatus | undefined }) {
  return <StatusDot label={label} state={linkState(link)} detail={link?.detail} />;
}

interface Props {
  env: TelemetryEnvelope | null;
  wsState: WsState;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onToggleLang: () => void;
}

export function TopBar({ env, wsState, theme, onToggleTheme, onToggleLang }: Props) {
  const { t } = useI18n();
  const [utc, setUtc] = useState(() => new Date().toISOString().slice(11, 19));
  useEffect(() => {
    const id = window.setInterval(() => setUtc(new Date().toISOString().slice(11, 19)), 1000);
    return () => window.clearInterval(id);
  }, []);

  const online = wsState === "open";
  const core = online && env?.coreProcess.ready ? env.core : null;
  const pending = env?.detections.filter((d) => d.status === "pending_review").length ?? 0;
  const stage = core ? deriveMissionStage(core.runtime, core.config ?? { launch_altitude: 0 }, pending) : null;
  const search = core?.runtime.search;
  const showProgress = stage !== null && SEARCHING.includes(stage) && !!search && search.total_locations > 0;

  return (
    <header className="topbar app-top">
      <span className="logo-plate">
        <img src="/api/brand/logo.png" alt="MANAR | منار" />
      </span>
      {stage && (
        <div className={`stage-chip stage-${stage.toLowerCase()}`} aria-live="polite">
          <span>{t(`stage.${stage}` as TranslationKey)}</span>
          {showProgress && <span className="mono stage-progress">{t("stage.progress", { cur: Math.max(1, search.current_location_id), total: search.total_locations })}</span>}
        </div>
      )}
      <span className="grow" />
      <div className="dots" role="list">
        {online ? (
          <>
            <LinkDot label={t("top.core")} link={env?.links.core} />
            <LinkDot label={t("top.camera")} link={env?.links.cgo3} />
            <LinkDot label={t("top.video")} link={env?.links.video} />
            <LinkDot label={t("top.telemetry")} link={env?.links.q500} />
          </>
        ) : (
          <StatusDot label={t("top.server")} state="bad" />
        )}
      </div>
      {env?.devSimulators && (
        <span className="dev-badge" title={t("top.devHint")}>
          {t("top.dev")}
        </span>
      )}
      <span className="clock mono">{utc} UTC</span>
      <button type="button" className="icon-btn text" onClick={onToggleLang} title={t("top.langName")} lang={t("top.lang") === "English" ? "en" : "ar"}>
        {t("top.lang")}
      </button>
      <button type="button" className="icon-btn" onClick={onToggleTheme} title={t("top.theme")} aria-label={t("top.theme")}>
        <Icon name={theme === "dark" ? "sun" : "moon"} />
      </button>
    </header>
  );
}
