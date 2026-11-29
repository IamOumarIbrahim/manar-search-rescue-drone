import { useEffect, useState } from "react";
import type { ManarConfigSlot, TelemetryEnvelope } from "@shared/contracts";
import { ApiError, getJson, post, sendJsonRaw } from "../api";
import { useI18n, type TranslationKey } from "../i18n";
import { useConfirm } from "./ui/ConfirmDialog";
import { Panel } from "./ui/Panel";
import { useToasts } from "./ui/Toasts";

type Slot = 1 | 2 | 3;
type Field = keyof ManarConfigSlot;

const SECTIONS: Array<{ title: TranslationKey; fields: Field[] }> = [
  { title: "cfg.section.home", fields: ["slot_name", "home_base_name", "home_base_latitude", "home_base_longitude"] },
  { title: "cfg.section.flight", fields: ["maximum_altitude", "launch_altitude", "maximum_speed", "quick_speed", "active_speed", "inspect_speed", "hover_speed"] },
  { title: "cfg.section.battery", fields: ["starting_battery_percent", "battery_warning", "battery_rtl_warning", "battery_emergency_rtl", "battery_emergency_land"] },
  { title: "cfg.section.search", fields: ["search_width", "search_height", "row_spacing", "reached_radius", "home_arrival_radius"] },
];
const TEXT_FIELDS: Field[] = ["slot_name", "home_base_name"];

export function ConfigView({ env }: { env: TelemetryEnvelope | null }) {
  const { t } = useI18n();
  const toast = useToasts();
  const confirm = useConfirm();
  const [slot, setSlot] = useState<Slot>((env?.core?.activeSlot as Slot) ?? 1);
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    getJson<{ config: ManarConfigSlot; activeSlot: number }>(`/api/core/config/${slot}`)
      .then((r) => {
        if (cancelled) return;
        setActiveSlot(r.activeSlot);
        setForm(Object.fromEntries(Object.entries(r.config).map(([k, v]) => [k, String(v)])));
        setErrors({});
      })
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [slot]);

  const body = () => Object.fromEntries(Object.entries(form).map(([k, v]) => [k, TEXT_FIELDS.includes(k as Field) ? v : v.trim() === "" ? Number.NaN : Number(v)]));

  const save = async () => {
    const res = await sendJsonRaw<{ issues?: string[]; error?: string }>("PUT", `/api/core/config/${slot}`, body());
    if (res.ok) {
      setErrors({});
      toast.show("ok", t("cfg.saved", { n: slot }));
      return;
    }
    const next: Record<string, string> = {};
    for (const issue of res.body?.issues ?? []) {
      const [field, ...rest] = issue.split(": ");
      if (field) next[field] = rest.join(": ");
    }
    setErrors(next);
    toast.show("error", res.body?.error ?? String(res.status));
  };

  const activate = async () => {
    if (!(await confirm({ title: t("cfg.activateTitle", { n: slot }), body: t("cfg.activateBody"), danger: true }))) return;
    try {
      await post("/api/core/active-slot", { slot });
      await post("/api/core/process", { action: "restart" });
      setActiveSlot(slot);
    } catch (err) {
      toast.show("error", err instanceof ApiError ? err.message : String(err));
    }
  };

  return (
    <Panel
      title={t("cfg.title")}
      actions={
        <div className="tabs" role="tablist">
          {([1, 2, 3] as Slot[]).map((n) => (
            <button key={n} type="button" role="tab" className="btn" aria-selected={slot === n} aria-pressed={slot === n} onClick={() => setSlot(n)}>
              {t("cfg.slot", { n })}
              {activeSlot === n && <span className="tag ok">{t("cfg.active")}</span>}
            </button>
          ))}
        </div>
      }
    >
      <p className="empty">{t("cfg.restartNote")}</p>
      {loadError && <p className="field-error">{loadError}</p>}
      {SECTIONS.map((section) => (
        <fieldset key={section.title} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-sm)", padding: "var(--space-3)" }}>
          <legend style={{ padding: "0 var(--space-2)", fontWeight: 700 }}>{t(section.title)}</legend>
          <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))" }}>
            {section.fields.map((f) => (
              <div key={f} className="field">
                <label htmlFor={`cfg-${f}`} className="mono">
                  {f}
                </label>
                <input
                  id={`cfg-${f}`}
                  className="input mono"
                  inputMode={TEXT_FIELDS.includes(f) ? "text" : "decimal"}
                  value={form[f] ?? ""}
                  aria-invalid={errors[f] ? true : undefined}
                  aria-describedby={errors[f] ? `cfg-${f}-err` : undefined}
                  onChange={(e) => setForm((prev) => ({ ...prev, [f]: e.target.value }))}
                />
                {errors[f] && (
                  <span id={`cfg-${f}-err`} className="field-error">
                    {errors[f]}
                  </span>
                )}
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="row">
        <button type="button" className="btn btn-touch btn-primary" onClick={() => void save()}>
          {t("cfg.save", { n: slot })}
        </button>
        <button type="button" className="btn btn-touch" disabled={activeSlot === slot} onClick={() => void activate()}>
          {t("cfg.activate", { n: slot })}
        </button>
      </div>
    </Panel>
  );
}
