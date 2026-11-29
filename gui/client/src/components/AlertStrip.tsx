import type { TelemetryEnvelope } from "@shared/contracts";
import { sendJsonRaw } from "../api";
import { useI18n, type TranslationKey } from "../i18n";
import { pickAlert } from "../logic/cockpit";
import type { WsState } from "../useTelemetry";
import { useToasts } from "./ui/Toasts";

/** One line, the most urgent alert only, with the one action that answers it. */
export function AlertStrip({ env, wsState, onReview }: { env: TelemetryEnvelope | null; wsState: WsState; onReview: () => void }) {
  const { t } = useI18n();
  const toast = useToasts();
  const alert = pickAlert(env, wsState);

  const restart = async () => {
    const res = await sendJsonRaw<{ error?: string }>("POST", "/api/core/process", { action: "restart" });
    if (!res.ok) toast.show("error", t("cmd.error", { note: res.body?.error ?? String(res.status) }));
  };

  return (
    <div className="app-alert" role="alert" aria-live="assertive">
      {alert && (
        <div className={`alert-strip ${alert.severity}`}>
          <strong>{t(`alert.${alert.kind}` as TranslationKey)}</strong>
          {alert.detail && <span className="alert-detail mono">{alert.detail}</span>}
          {alert.others > 0 && <span className="alert-more">{t("alert.more", { n: alert.others })}</span>}
          <span className="grow" />
          {alert.kind === "core" && (
            <button type="button" className="btn" onClick={() => void restart()}>
              {t("alert.restart")}
            </button>
          )}
          {alert.kind === "candidate" && (
            <button type="button" className="btn" onClick={onReview}>
              {t("alert.review")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
