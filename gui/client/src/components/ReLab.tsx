import { useEffect, useRef, useState } from "react";
import { CGO3_COMMAND_CATALOG, type DecodedHexPacketResult, type EvidenceRecord, type TelemetryEnvelope } from "@shared/contracts";
import { getJson, sendJsonRaw } from "../api";
import { useI18n, type TranslationKey } from "../i18n";
import { useConfirm } from "./ui/ConfirmDialog";
import { Panel } from "./ui/Panel";
import { useToasts } from "./ui/Toasts";

type Tab = "api" | "frames" | "evidence";
interface SurfaceRow {
  cmd: string;
  callCount: number;
  lastStatus: number | null;
  lastRval: number | null;
  lastLatencyMs: number | null;
}
const CONFIRM_WORD: Record<string, string> = { FORMAT_CARD: "FORMAT", RESET_DEFAULT: "RESET" };

/** Polls while mounted (the tab is visible), at most once a second. */
function usePoll<T>(url: string | null, intervalMs = 1000): T | null {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    if (!url) return;
    let stop = false;
    const tick = () =>
      getJson<T>(url)
        .then((d) => !stop && setData(d))
        .catch(() => undefined);
    void tick();
    const id = window.setInterval(tick, intervalMs);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [url, intervalMs]);
  return data;
}

function ApiTab({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const toast = useToasts();
  const confirm = useConfirm();
  const [cmd, setCmd] = useState("INDEX_PAGE");
  const [params, setParams] = useState("{}");
  const [response, setResponse] = useState("");
  const surface = usePoll<{ live: SurfaceRow[]; sim: SurfaceRow[] }>("/api/re/api-surface");

  const pick = (name: string) => {
    setCmd(name);
    const spec = CGO3_COMMAND_CATALOG.find((c) => c.cmd === name);
    setParams(JSON.stringify(Object.fromEntries((spec?.params ?? []).map((p) => [p.name, p.example])), null, 2));
  };

  const run = async () => {
    let parsed: Record<string, string | number | boolean>;
    try {
      parsed = JSON.parse(params || "{}");
    } catch {
      toast.show("error", t("re.params"));
      return;
    }
    let word: string | undefined;
    const needed = CONFIRM_WORD[cmd];
    if (needed) {
      const spec = CGO3_COMMAND_CATALOG.find((c) => c.cmd === cmd);
      if (!(await confirm({ title: cmd, body: spec?.description ?? cmd, danger: true, typeToConfirm: needed }))) return;
      word = needed;
    }
    const res = await sendJsonRaw("POST", "/api/cgo3/cmd", { cmd, params: parsed, confirm: word });
    setResponse(JSON.stringify(res.body, null, 2));
  };

  const spec = CGO3_COMMAND_CATALOG.find((c) => c.cmd === cmd);
  const table = (rows: SurfaceRow[] | undefined) =>
    !rows || rows.length === 0 ? (
      <p className="empty">{t("re.noCalls")}</p>
    ) : (
      <table className="table mono">
        <thead>
          <tr>
            <th>{t("re.command")}</th>
            <th>{t("re.count")}</th>
            <th>HTTP</th>
            <th>{t("re.rval")}</th>
            <th>{t("re.latency")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.cmd}>
              <td>{r.cmd}</td>
              <td>{r.callCount}</td>
              <td>{r.lastStatus ?? "—"}</td>
              <td>{r.lastRval ?? "—"}</td>
              <td>{r.lastLatencyMs === null ? "—" : `${r.lastLatencyMs} ms`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );

  return (
    <div className="view view-two">
      <Panel title={t("re.tabApi")} tags={<span className={`tag ${env?.links.cgo3.source ?? "none"}`}>{env?.links.cgo3.detail}</span>}>
        <div className="field">
          <label htmlFor="re-cmd">{t("re.command")}</label>
          <select id="re-cmd" className="select mono" value={cmd} onChange={(e) => pick(e.target.value)}>
            {CGO3_COMMAND_CATALOG.map((c) => (
              <option key={c.cmd} value={c.cmd}>
                {c.cmd}
                {c.destructive ? " ⚠" : ""}
              </option>
            ))}
          </select>
          {spec && <span className="empty">{spec.description}</span>}
          {spec?.params.map((p) => p.note && <span key={p.name} className="empty mono">{`${p.name}: ${p.note}`}</span>)}
        </div>
        <div className="field">
          <label htmlFor="re-params">{t("re.params")}</label>
          <textarea id="re-params" className="textarea" value={params} onChange={(e) => setParams(e.target.value)} />
        </div>
        <div className="row">
          <button type="button" className={`btn btn-touch ${spec?.destructive ? "btn-danger" : "btn-primary"}`} onClick={() => void run()}>
            {t("re.send")}
          </button>
          <a className="btn" href="/api/re/har" download>
            {t("re.har")}
          </a>
        </div>
        <div className="field">
          <label htmlFor="re-wb">{t("re.wbSpelling")}</label>
          <select
            id="re-wb"
            className="select mono"
            value={env?.cgo3?.whiteBalanceCommand ?? "SET_WHITEBALANCE_MODE"}
            onChange={(e) => void sendJsonRaw("POST", "/api/cgo3/white-balance-command", { name: e.target.value })}
          >
            <option value="SET_WHITEBALANCE_MODE">SET_WHITEBALANCE_MODE</option>
            <option value="SET_WHITEBLANCE_MODE">SET_WHITEBLANCE_MODE</option>
          </select>
        </div>
        {response && (
          <div className="field">
            <span className="label">{t("re.response")}</span>
            <pre className="code">{response}</pre>
          </div>
        )}
      </Panel>
      <div className="stack">
        <Panel title={t("re.surfaceLive")} tags={<span className="tag live">{t("re.liveTag")}</span>}>
          {table(surface?.live)}
        </Panel>
        {env?.devSimulators && (
          <Panel title={t("re.surfaceSim")} tags={<span className="tag sim">{t("re.simTag")}</span>}>
            {table(surface?.sim)}
          </Panel>
        )}
      </div>
    </div>
  );
}

function FramesTab() {
  const { t } = useI18n();
  const toast = useToasts();
  const [samples, setSamples] = useState<Record<string, { label: string; hex: string }>>({});
  const [hex, setHex] = useState("");
  const [origin, setOrigin] = useState<"sample" | "operator_paste">("operator_paste");
  const [result, setResult] = useState<DecodedHexPacketResult | null>(null);

  useEffect(() => {
    getJson<Record<string, { label: string; hex: string }>>("/api/re/samples")
      .then(setSamples)
      .catch(() => undefined);
  }, []);

  const decode = async () => {
    const res = await sendJsonRaw<DecodedHexPacketResult & { error?: string }>("POST", "/api/re/decode-frame", { hex, origin });
    if (!res.ok) {
      toast.show("error", res.body?.error ?? String(res.status));
      return;
    }
    setResult(res.body);
  };

  return (
    <div className="view view-two">
      <Panel title={t("re.tabFrames")}>
        {Object.keys(samples).length > 0 && (
          <div className="field">
            <span className="label">{t("re.samples")}</span>
            <div className="row">
              {Object.entries(samples).map(([key, s]) => (
                <button
                  key={key}
                  type="button"
                  className="btn"
                  onClick={() => {
                    setHex(s.hex);
                    setOrigin("sample");
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="field">
          <label htmlFor="re-hex">{t("re.hex")}</label>
          <textarea
            id="re-hex"
            className="textarea"
            value={hex}
            onChange={(e) => {
              setHex(e.target.value);
              setOrigin("operator_paste");
            }}
          />
        </div>
        <button type="button" className="btn btn-touch btn-primary" disabled={!hex.trim()} onClick={() => void decode()}>
          {t("re.decode")}
        </button>
      </Panel>
      <Panel title={result?.matchedGroup ?? t("re.response")}>
        {!result ? (
          <p className="empty">—</p>
        ) : (
          <>
            <p className="mono" style={{ margin: 0, fontSize: "var(--text-caption)" }}>
              len {result.header.len} · fcf {result.header.fcf} · seq {result.header.sequenceNum} · pan {result.header.destPan} · dst {result.header.destAddr} · src {result.header.src} · {result.evidenceId}
            </p>
            <table className="table mono">
              <thead>
                <tr>
                  <th>{t("re.field")}</th>
                  <th>{t("re.bits")}</th>
                  <th>{t("re.raw")}</th>
                  <th>{t("re.value")}</th>
                </tr>
              </thead>
              <tbody>
                {result.fields.map((f) => (
                  <tr key={f.name}>
                    <td>{f.name}</td>
                    <td>
                      {f.startBit}+{f.bitLength}
                    </td>
                    <td>{f.rawHex}</td>
                    <td>
                      {String(f.value)} {f.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {result.decodedFlags.length > 0 && <p className="mono">{result.decodedFlags.join(" · ")}</p>}
            {result.limitations.length > 0 && (
              <ul className="empty" style={{ margin: 0 }}>
                {result.limitations.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </Panel>
    </div>
  );
}

const CLASSES = ["all", "observation", "inference", "unknown", "synthetic"] as const;

function EvidenceTab() {
  const { t } = useI18n();
  const toast = useToasts();
  const [cls, setCls] = useState<(typeof CLASSES)[number]>("all");
  const [offset, setOffset] = useState(0);
  const page = usePoll<{ total: number; offset: number; limit: number; items: EvidenceRecord[] }>(`/api/re/evidence?epistemicClass=${cls}&offset=${offset}&limit=50`);
  const file = useRef<HTMLInputElement | null>(null);

  const importRea = async (f: File) => {
    let json: unknown;
    try {
      json = JSON.parse(await f.text());
    } catch {
      toast.show("error", `${f.name}: not JSON`);
      return;
    }
    const res = await sendJsonRaw<{ error?: string }>("POST", "/api/re/import-rea", { label: f.name, json });
    toast.show(res.ok ? "ok" : "error", res.ok ? f.name : (res.body?.error ?? String(res.status)));
  };

  return (
    <Panel
      title={t("re.tabEvidence")}
      actions={
        <div className="row">
          <a className="btn" href="/api/re/export" download>
            {t("re.export")}
          </a>
          <button type="button" className="btn" onClick={() => file.current?.click()}>
            {t("re.importRea")}
          </button>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importRea(f);
              e.target.value = "";
            }}
          />
        </div>
      }
    >
      <div className="row">
        <span className="empty">{t("re.class")}:</span>
        {CLASSES.map((c) => (
          <button
            key={c}
            type="button"
            className="btn"
            aria-pressed={cls === c}
            onClick={() => {
              setCls(c);
              setOffset(0);
            }}
          >
            {t(`ev.${c}` as TranslationKey)}
          </button>
        ))}
      </div>
      {!page || page.items.length === 0 ? (
        <p className="empty">{t("re.noCalls")}</p>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <tbody>
                {page.items.map((r) => (
                  <tr key={r.evidence_id}>
                    <td className="mono">{r.evidence_id}</td>
                    <td className="mono">{r.timestamp.slice(11, 19)}</td>
                    <td>
                      <span className={`tag ${r.epistemic_class === "observation" ? "live" : r.epistemic_class === "synthetic" ? "sim" : r.epistemic_class === "unknown" ? "caution" : ""}`}>
                        {t(`ev.${r.epistemic_class}` as TranslationKey)}
                      </span>
                    </td>
                    <td className="mono">{r.source_type}</td>
                    <td>
                      {r.summary}
                      {r.limitations.length > 0 && <div className="empty">{r.limitations.join(" · ")}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button type="button" className="btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>
              {t("re.prev")}
            </button>
            <span className="mono empty">{t("re.pageOf", { from: page.offset + 1, to: page.offset + page.items.length, total: page.total })}</span>
            <button type="button" className="btn" disabled={offset + 50 >= page.total} onClick={() => setOffset(offset + 50)}>
              {t("re.next")}
            </button>
          </div>
        </>
      )}
    </Panel>
  );
}

export function ReLab({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("api");
  const tabs: Array<[Tab, TranslationKey]> = [
    ["api", "re.tabApi"],
    ["frames", "re.tabFrames"],
    ["evidence", "re.tabEvidence"],
  ];
  return (
    <div className="stack">
      <div className="tabs" role="tablist" aria-label={t("re.title")}>
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" className="btn" aria-selected={tab === id} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {t(label)}
          </button>
        ))}
      </div>
      {tab === "api" && <ApiTab env={env} />}
      {tab === "frames" && <FramesTab />}
      {tab === "evidence" && <EvidenceTab />}
    </div>
  );
}
