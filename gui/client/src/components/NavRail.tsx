import type { TelemetryEnvelope } from "@shared/contracts";
import { useI18n, type TranslationKey } from "../i18n";
import { canLand, canReturnHome } from "../logic/cockpit";
import { Icon, type IconName } from "./ui/Icons";

export type View = "mission" | "payloads" | "log" | "system";

const ITEMS: Array<{ id: View; icon: IconName }> = [
  { id: "mission", icon: "mission" },
  { id: "payloads", icon: "payloads" },
  { id: "log", icon: "log" },
  { id: "system", icon: "system" },
];

interface Props {
  view: View;
  onSelect: (view: View) => void;
  env: TelemetryEnvelope | null;
  onRtl: () => void;
  onLand: () => void;
}

/** Views on top; the two flight-critical actions stay at the bottom of every view. */
export function NavRail({ view, onSelect, env, onRtl, onLand }: Props) {
  const { t } = useI18n();
  const pending = env?.detections.filter((d) => d.status === "pending_review").length ?? 0;
  return (
    <aside className="rail app-rail">
      <nav className="rail-nav" aria-label="Views">
        {ITEMS.map((item) => (
          <button key={item.id} type="button" className="rail-btn" aria-current={view === item.id ? "page" : undefined} onClick={() => onSelect(item.id)}>
            <Icon name={item.icon} />
            <span>{t(`nav.${item.id}` as TranslationKey)}</span>
            {item.id === "mission" && pending > 0 && view !== "mission" && <span className="rail-badge">{pending}</span>}
          </button>
        ))}
      </nav>
      <span className="grow" />
      <button type="button" className="rail-btn rail-rtl" disabled={!canReturnHome(env)} onClick={onRtl} title={`${t("mc.rtl")} (R)`}>
        <Icon name="home" />
        <span>{t("nav.rtl")}</span>
      </button>
      <button type="button" className="rail-btn rail-land" disabled={!canLand(env)} onClick={onLand} title={t("mc.land")}>
        <Icon name="land" />
        <span>{t("nav.land")}</span>
      </button>
    </aside>
  );
}
