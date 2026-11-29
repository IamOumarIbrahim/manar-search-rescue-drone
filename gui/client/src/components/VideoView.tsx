import { useEffect, useRef, useState } from "react";
import type { TelemetryEnvelope } from "@shared/contracts";
import { sendJsonRaw } from "../api";
import { useI18n } from "../i18n";
import { fmtDuration } from "../utils/format";
import { Icon } from "./ui/Icons";
import { useToasts } from "./ui/Toasts";

const BOX_CUE_MS = 2500;

/** Camera feed with the operator's four camera actions. `compact` is the picture-in-picture view. */
export function VideoView({ env, compact }: { env: TelemetryEnvelope | null; compact: boolean }) {
  const { t } = useI18n();
  const toast = useToasts();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const autoTried = useRef(false);
  const video = env?.video ?? null;
  const source = video?.source ?? "none";
  const camera = env?.links.cgo3 ?? null;
  const cgo3 = env?.cgo3 ?? null;
  const detector = env?.detector ?? null;

  // Show the live camera as soon as it answers: the operator should not have to ask for video.
  useEffect(() => {
    if (!camera?.connected) {
      autoTried.current = false;
      return;
    }
    if (camera.source === "live" && source === "none" && !autoTried.current) {
      autoTried.current = true;
      void sendJsonRaw("POST", "/api/video/source", { target: "live" });
    }
  }, [camera?.connected, camera?.source, source]);

  useEffect(() => {
    setFailed(false);
  }, [video?.label]);

  const report = (status: number, error?: string | null) => toast.show("error", t("cmd.error", { note: error ?? String(status) }));
  const connect = async () => {
    const res = await sendJsonRaw<{ error?: string }>("POST", "/api/video/source", { target: "live" });
    if (!res.ok) report(res.status, res.body?.error);
    setFailed(false);
    setAttempt((a) => a + 1);
  };
  const camCmd = async (cmd: string, label: string) => {
    const res = await sendJsonRaw<{ ok?: boolean; error?: string | null }>("POST", "/api/cgo3/cmd", { cmd });
    if (!res.ok || !res.body?.ok) toast.show("error", t("cam.failed", { cmd: label, note: res.body?.error ?? String(res.status) }));
    else toast.show("ok", t("cam.done", { cmd: label }));
  };
  const mark = async () => {
    const res = await sendJsonRaw<{ error?: string }>("POST", "/api/detections/flag", {});
    if (!res.ok) report(res.status, res.body?.error);
  };
  const toggleAi = async () => {
    if (!detector) return;
    const res = await sendJsonRaw<{ error?: string }>("POST", "/api/detector", { enabled: !detector.enabled });
    if (!res.ok) report(res.status, res.body?.error);
  };

  if (source === "none" || failed) {
    const message = failed ? t("video.lost") : camera?.source === "live" && !camera.connected ? t("video.unreachable") : t("video.none");
    return (
      <div className="video video-empty">
        <Icon name="camera" />
        {!compact && (
          <>
            <p>{message}</p>
            {failed ? (
              <button
                type="button"
                className="btn btn-touch"
                onClick={() => {
                  setFailed(false);
                  setAttempt((a) => a + 1);
                }}
              >
                {t("video.retry")}
              </button>
            ) : (
              <button type="button" className="btn btn-touch btn-primary" onClick={() => void connect()}>
                {t("video.connect")}
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  // A box is only a brief cue on a moving picture; the candidate's own snapshot is what the operator reviews.
  const now = Date.now();
  const boxes = (env?.detections ?? []).filter(
    (d) => d.detector === "YOLO11N" && d.bbox && d.status === "pending_review" && d.frameSource === source && now - Date.parse(d.createdAt) < BOX_CUE_MS,
  );
  const recording = cgo3?.recording ?? false;

  return (
    <div className="video">
      <div className="video-frame">
        <img key={`${video?.label}-${attempt}`} src={`/api/video/stream?v=${attempt}`} alt="" onError={() => setFailed(true)} />
        {boxes.map((d) => (
          <div key={d.id} className="bbox" style={{ left: `${d.bbox!.x * 100}%`, top: `${d.bbox!.y * 100}%`, width: `${d.bbox!.w * 100}%`, height: `${d.bbox!.h * 100}%` }}>
            <span>{Math.round((d.confidence ?? 0) * 100)}%</span>
          </div>
        ))}
      </div>
      {source === "replay" && <span className="video-tag">{t("video.demo")}</span>}
      {recording && <span className="video-rec mono">● {fmtDuration(cgo3?.recordTimeSec)}</span>}
      {!compact && (
        <div className="video-tools">
          <button type="button" className="tool" disabled={!camera?.connected} onClick={() => void camCmd("TAKE_PHOTO", t("cam.photo"))} title={t("video.photo")} aria-label={t("video.photo")}>
            <Icon name="camera" />
          </button>
          <button
            type="button"
            className={`tool ${recording ? "rec" : ""}`}
            disabled={!camera?.connected}
            onClick={() => void camCmd(recording ? "STOP_RECORD" : "START_RECORD", recording ? t("cam.stop") : t("cam.record"))}
            title={recording ? t("video.stopRecord") : t("video.record")}
            aria-label={recording ? t("video.stopRecord") : t("video.record")}
          >
            <Icon name="record" />
          </button>
          {detector && (
            <button type="button" className="tool text" aria-pressed={detector.enabled} onClick={() => void toggleAi()} title={detector.enabled ? t("video.aiOn") : t("video.aiOff")}>
              {t("video.ai")}
            </button>
          )}
          <button type="button" className="tool text primary" onClick={() => void mark()}>
            <Icon name="pin" />
            {t("video.mark")}
          </button>
        </div>
      )}
    </div>
  );
}
