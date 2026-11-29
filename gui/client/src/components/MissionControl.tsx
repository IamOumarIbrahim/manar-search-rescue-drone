import { useState } from "react";
import type { ManarRuntimeState, SearchWaypoint, TelemetryEnvelope } from "@shared/contracts";
import { useI18n } from "../i18n";
import { MAX_POINTS, missionPhase, startSteps } from "../logic/cockpit";
import type { Run, Send } from "../useCommand";
import { parseCoordinatesInput } from "../utils/coordinates";
import { fmtDistance } from "../utils/format";
import { Icon } from "./ui/Icons";

const MODES = [
  [1, "Quick"],
  [2, "Active"],
  [3, "Inspect"],
  [4, "Hover"],
] as const;
const ALT_STEP = 5;

interface Props {
  env: TelemetryEnvelope | null;
  draft: SearchWaypoint[];
  setDraft: (update: (d: SearchWaypoint[]) => SearchWaypoint[]) => void;
  send: Send;
  run: Run;
  busy: boolean;
  onRtl: () => void;
}

function PlanSummary({ rt }: { rt: ManarRuntimeState }) {
  const { t } = useI18n();
  if (!rt.search.plan_locked || rt.search.total_locations === 0) return null;
  return <p className="mono plan-summary">{t("mc.plan", { n: rt.search.total_locations, route: fmtDistance(rt.search.planned_route_distance_m) })}</p>;
}

/** Shows only the controls for the mission's current phase. */
export function MissionControl({ env, draft, setDraft, send, run, busy, onRtl }: Props) {
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [optimise, setOptimise] = useState(true);
  const phase = missionPhase(env);
  const rt = env?.core?.runtime ?? null;
  const maxAlt = env?.core?.config?.maximum_altitude ?? 120;

  const add = () => {
    const parsed = parseCoordinatesInput(input);
    if (!parsed) return setInputError(t("mc.badCoord"));
    if (draft.length >= MAX_POINTS) return setInputError(t("mc.limit"));
    setDraft((d) => [...d, { latitude: parsed.lat, longitude: parsed.lon }]);
    setInput("");
    setInputError(null);
  };

  const start = async () => {
    const steps = startSteps(env, draft, optimise);
    if (steps.length === 0) return;
    const fresh = phase === "plan";
    const statuses = await run(steps, {
      label: fresh ? t("mc.start") : t("mc.takeoff"),
      confirm: { title: t("mc.startTitle"), body: fresh ? t("mc.startBody", { n: draft.length }) : t("mc.resumeBody"), confirmLabel: fresh ? t("mc.start") : t("mc.takeoff") },
    });
    if (statuses?.[0]?.command === "SET_SEARCH_LOCATIONS" && statuses[0].outcome === "acked_applied") setDraft(() => []);
  };

  const reset = () =>
    void send({ command: "RESET_MISSION" }, phase === "done" ? undefined : { confirm: { title: t("mc.resetTitle"), body: t("mc.resetBody"), danger: true, confirmLabel: t("mc.reset") } });

  const setAltitude = (value: number) => void send({ command: "CHANGE_ALTITUDE", arguments: { value: Math.min(maxAlt, Math.max(ALT_STEP, Math.round(value))) } });

  return (
    <section className="card mission" aria-label={t("mc.title")}>
      <header className="card-head">
        <h2>{t("mc.title")}</h2>
        {phase === "plan" && draft.length > 0 && <span className="chip">{t("mc.points", { n: draft.length })}</span>}
        <span className="grow" />
        {phase === "plan" && draft.length > 0 && (
          <button type="button" className="link-btn" onClick={() => setDraft(() => [])}>
            {t("mc.clear")}
          </button>
        )}
      </header>

      {phase === "offline" && <p className="muted">{env?.coreProcess.running ? t("mc.starting") : t("mc.offline")}</p>}

      {phase === "plan" && (
        <>
          {draft.length === 0 && <p className="muted">{t("mc.addHint")}</p>}
          <form
            className="coord-row"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input
              className="input mono"
              value={input}
              placeholder={t("mc.coord")}
              aria-label={t("mc.coord")}
              aria-invalid={inputError ? true : undefined}
              onChange={(e) => {
                setInput(e.target.value);
                setInputError(null);
              }}
            />
            <button type="submit" className="btn" disabled={input.trim() === ""}>
              {t("mc.add")}
            </button>
          </form>
          {inputError && <span className="field-error">{inputError}</span>}
          <label className="checkbox">
            <input type="checkbox" checked={optimise} onChange={(e) => setOptimise(e.target.checked)} />
            {t("mc.optimise")}
          </label>
          <button type="button" className="btn btn-primary btn-touch wide" disabled={draft.length === 0 || busy} onClick={() => void start()}>
            {t("mc.start")}
          </button>
        </>
      )}

      {phase === "ready" && rt && (
        <>
          <PlanSummary rt={rt} />
          <div className="row">
            <button type="button" className="btn btn-primary btn-touch grow" disabled={busy} onClick={() => void start()}>
              {t("mc.takeoff")}
            </button>
            <button type="button" className="btn btn-touch" disabled={busy} onClick={reset}>
              {t("mc.reset")}
            </button>
          </div>
        </>
      )}

      {phase === "flight" && rt && (
        <>
          <div className="seg modes" role="group" aria-label={t("mc.title")}>
            {MODES.map(([value, name]) => (
              <button key={value} type="button" aria-pressed={rt.flight.mode === name} disabled={busy} onClick={() => void send({ command: "CHANGE_MODE", arguments: { value } }, { label: t(`mode.${name}`) })}>
                {t(`mode.${name}`)}
              </button>
            ))}
          </div>
          <div className="alt-row">
            <span className="muted">{t("mc.altitude")}</span>
            <span className="grow" />
            <button type="button" className="btn btn-touch icon" aria-label={t("mc.altDown")} title={t("mc.altDown")} disabled={busy || rt.flight.altitude <= ALT_STEP} onClick={() => setAltitude(rt.flight.altitude - ALT_STEP)}>
              <Icon name="minus" />
            </button>
            <span className="mono alt-value">{Math.round(rt.flight.altitude)} m</span>
            <button type="button" className="btn btn-touch icon" aria-label={t("mc.altUp")} title={t("mc.altUp")} disabled={busy || rt.flight.altitude >= maxAlt} onClick={() => setAltitude(rt.flight.altitude + ALT_STEP)}>
              <Icon name="plus" />
            </button>
          </div>
          <p className="hint">{t("mc.override")}</p>
        </>
      )}

      {phase === "holding" && (
        <>
          <p>{t("mc.holding")}</p>
          <div className="row">
            <button type="button" className="btn btn-primary btn-touch grow" disabled={busy} onClick={onRtl}>
              {t("mc.rtl")}
            </button>
            <button type="button" className="btn btn-touch" disabled={busy} onClick={reset}>
              {t("mc.reset")}
            </button>
          </div>
        </>
      )}

      {phase === "done" && (
        <>
          <p>{t("mc.done")}</p>
          <button type="button" className="btn btn-primary btn-touch wide" disabled={busy} onClick={reset}>
            {t("mc.reset")}
          </button>
        </>
      )}
    </section>
  );
}
