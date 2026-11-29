import { useState } from "react";
import type { SearchWaypoint, TelemetryEnvelope } from "@shared/contracts";
import { useI18n } from "../i18n";
import { MAX_POINTS, missionPhase } from "../logic/cockpit";
import type { Run, Send } from "../useCommand";
import { AircraftCard } from "./AircraftCard";
import { Detections } from "./Detections";
import { MissionControl } from "./MissionControl";
import { SearchMap } from "./SearchMap";
import { VideoView } from "./VideoView";

interface Props {
  env: TelemetryEnvelope | null;
  theme: string;
  draft: SearchWaypoint[];
  setDraft: (update: (d: SearchWaypoint[]) => SearchWaypoint[]) => void;
  send: Send;
  run: Run;
  busy: boolean;
  onRtl: () => void;
}

/** Map and camera share the stage (one large, one picture-in-picture); the side column holds the rest. */
export function Cockpit({ env, theme, draft, setDraft, send, run, busy, onRtl }: Props) {
  const { t } = useI18n();
  const [main, setMain] = useState<"map" | "video">("map");
  const swap = () => setMain((m) => (m === "map" ? "video" : "map"));
  const editable = missionPhase(env) === "plan";

  const cover = (
    <button type="button" className="pip-cover" onClick={swap} aria-label={t("video.swap")} title={t("video.swap")} />
  );

  return (
    <div className="cockpit">
      <div className="stage">
        <div className={`slot ${main === "map" ? "main" : "pip"}`}>
          <SearchMap
            env={env}
            draft={draft}
            theme={theme}
            onAdd={editable ? (lat, lon) => setDraft((d) => (d.length >= MAX_POINTS ? d : [...d, { latitude: lat, longitude: lon }])) : undefined}
            onRemove={editable ? (i) => setDraft((d) => d.filter((_, j) => j !== i)) : undefined}
          />
          {main !== "map" && cover}
        </div>
        <div className={`slot ${main === "video" ? "main" : "pip"}`}>
          <VideoView env={env} compact={main !== "video"} />
          {main !== "video" && cover}
        </div>
      </div>
      <div className="side">
        <AircraftCard env={env} />
        <Detections env={env} />
        <MissionControl env={env} draft={draft} setDraft={setDraft} send={send} run={run} busy={busy} onRtl={onRtl} />
      </div>
    </div>
  );
}
