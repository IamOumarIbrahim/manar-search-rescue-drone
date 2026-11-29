import type { ReactNode } from "react";

export function Panel({ title, tags, actions, children, className = "" }: { title: ReactNode; tags?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${className}`}>
      <header className="panel-head">
        <h2>{title}</h2>
        {tags}
        <span className="spacer" />
        {actions}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function Stat({ label, value, small = false }: { label: string; value: ReactNode; small?: boolean }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className={`value ${small ? "small" : ""}`}>{value}</span>
    </div>
  );
}
