import { useState } from "react";
import type { CandidateDetection, TelemetryEnvelope } from "@shared/contracts";
import { sendJsonRaw } from "../api";
import { useI18n } from "../i18n";
import { useConfirm } from "./ui/ConfirmDialog";
import { useToasts } from "./ui/Toasts";

function Box({ c }: { c: CandidateDetection }) {
  if (!c.bbox) return null;
  return <div className="bbox" style={{ left: `${c.bbox.x * 100}%`, top: `${c.bbox.y * 100}%`, width: `${c.bbox.w * 100}%`, height: `${c.bbox.h * 100}%` }} />;
}

/** Candidates with the frame they were raised on; the operator confirms or dismisses each. */
export function Detections({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const toast = useToasts();
  const confirm = useConfirm();
  const [zoom, setZoom] = useState<CandidateDetection | null>(null);
  const list = env?.detections ?? [];
  const pending = list.filter((d) => d.status === "pending_review");
  const reviewed = list.filter((d) => d.status !== "pending_review").slice(0, 3);

  const review = async (c: CandidateDetection, decision: "approved" | "rejected") => {
    if (decision === "approved" && !(await confirm({ title: t("det.confirmTitle"), body: t("det.confirmBody"), danger: true, confirmLabel: t("det.confirm") }))) return;
    const res = await sendJsonRaw<{ error?: string }>("POST", `/api/detections/${encodeURIComponent(c.id)}/review`, { decision });
    if (!res.ok) toast.show("error", t("cmd.error", { note: res.body?.error ?? String(res.status) }));
  };

  const row = (c: CandidateDetection) => {
    const open = c.status === "pending_review";
    return (
      <article key={c.id} className={`cand ${c.status}`}>
        <button type="button" className="thumb" disabled={!c.snapshotUrl} onClick={() => setZoom(c)} aria-label={t("det.enlarge")}>
          {c.snapshotUrl ? (
            <>
              <img src={c.snapshotUrl} alt="" loading="lazy" />
              <Box c={c} />
            </>
          ) : (
            <span>{t("det.noImage")}</span>
          )}
        </button>
        <div className="cand-body">
          <strong>{c.detector === "YOLO11N" ? t("det.person", { p: Math.round((c.confidence ?? 0) * 100) }) : t("det.marked")}</strong>
          <span className="muted mono">{c.createdAt.slice(11, 19)}</span>
          {open ? (
            <div className="cand-actions">
              <button type="button" className="btn btn-primary" onClick={() => void review(c, "approved")}>
                {t("det.confirm")}
              </button>
              <button type="button" className="btn" onClick={() => void review(c, "rejected")}>
                {t("det.dismiss")}
              </button>
            </div>
          ) : (
            <span className={`chip ${c.status}`}>{c.status === "approved" ? t("det.confirmed") : t("det.dismissed")}</span>
          )}
        </div>
      </article>
    );
  };

  return (
    <section className="card det" aria-label={t("det.title")}>
      <header className="card-head">
        <h2>{t("det.title")}</h2>
        {pending.length > 0 && <span className="count">{pending.length}</span>}
      </header>
      <div className="det-list" aria-live="polite">
        {list.length === 0 && <p className="muted">{t("det.none")}</p>}
        {pending.map(row)}
        {reviewed.map(row)}
      </div>
      {zoom?.snapshotUrl && (
        <div className="lightbox" role="dialog" aria-label={t("det.enlarge")} onClick={() => setZoom(null)}>
          <div className="lightbox-frame">
            <img src={zoom.snapshotUrl} alt="" />
            <Box c={zoom} />
          </div>
        </div>
      )}
    </section>
  );
}
