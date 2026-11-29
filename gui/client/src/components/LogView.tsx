import { useMemo, useState } from "react";
import type { LogEntry } from "@shared/contracts";
import { useI18n } from "../i18n";

type Filter = "all" | "warn" | "critical";
const FILTERS: Array<[Filter, "log.all" | "log.warn" | "log.critical"]> = [
  ["all", "log.all"],
  ["warn", "log.warn"],
  ["critical", "log.critical"],
];

const timeOf = (stamp: string) => /\d{2}:\d{2}:\d{2}/.exec(stamp)?.[0] ?? stamp;

export function LogView({ logs }: { logs: LogEntry[] }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs
      .filter((l) => (filter === "all" || (filter === "warn" ? l.level !== "INFO" : l.level === "CRITICAL")) && (!q || `${l.subsystem} ${l.message}`.toLowerCase().includes(q)))
      .slice(-500)
      .reverse();
  }, [logs, filter, query]);

  return (
    <div className="page">
      <section className="card">
        <header className="card-head">
          <div className="seg" role="group">
            {FILTERS.map(([id, key]) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                {t(key)}
              </button>
            ))}
          </div>
          <span className="grow" />
          <input className="input search" type="search" placeholder={t("log.search")} aria-label={t("log.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
        </header>
        {rows.length === 0 ? (
          <p className="muted">{t("log.empty")}</p>
        ) : (
          <div className="log-list" role="log">
            {rows.map((l) => (
              <div key={l.id} className={`log-row ${l.level.toLowerCase()}`}>
                <span className="mono muted">{timeOf(l.timestamp)}</span>
                <span className="mono log-sub">{l.subsystem}</span>
                <span dir="auto">{l.message}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
