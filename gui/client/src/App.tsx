import { useCallback, useEffect, useState } from "react";
import type { SearchWaypoint } from "@shared/contracts";
import { sendJsonRaw } from "./api";
import { AlertStrip } from "./components/AlertStrip";
import { Cockpit } from "./components/Cockpit";
import { LogView } from "./components/LogView";
import { NavRail, type View } from "./components/NavRail";
import { PayloadsView } from "./components/PayloadsView";
import { SystemView } from "./components/SystemView";
import { TopBar } from "./components/TopBar";
import { ConfirmProvider } from "./components/ui/ConfirmDialog";
import { ToastProvider } from "./components/ui/Toasts";
import { I18nProvider, useI18n, type Lang } from "./i18n";
import { canLand, canReturnHome } from "./logic/cockpit";
import { useCommand } from "./useCommand";
import { useTelemetry } from "./useTelemetry";

type Theme = "dark" | "light";

function stored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage may be unavailable (private window); preferences just do not persist.
  }
}

export function App() {
  const [lang, setLang] = useState<Lang>(() => (stored("manar.lang") === "ar" ? "ar" : "en"));
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = stored("manar.theme");
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
  });

  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
    store("manar.lang", lang);
  }, [lang]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    store("manar.theme", theme);
  }, [theme]);

  return (
    <I18nProvider lang={lang}>
      <ToastProvider>
        <ConfirmProvider>
          <Shell theme={theme} onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))} onToggleLang={() => setLang((l) => (l === "en" ? "ar" : "en"))} />
        </ConfirmProvider>
      </ToastProvider>
    </I18nProvider>
  );
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

function Shell({ theme, onToggleTheme, onToggleLang }: { theme: Theme; onToggleTheme: () => void; onToggleLang: () => void }) {
  const { t } = useI18n();
  const { env, wsState, logs } = useTelemetry();
  const { send, run, busy } = useCommand();
  const [view, setView] = useState<View>("mission");
  const [draft, setDraft] = useState<SearchWaypoint[]>([]);
  const rtlAllowed = canReturnHome(env);

  const rtl = useCallback(() => {
    void send({ command: "RTL" }, { confirm: { title: t("mc.rtlTitle"), body: t("mc.rtlBody"), confirmLabel: t("mc.rtl") } });
  }, [send, t]);
  const land = useCallback(() => {
    void send({ command: "STOP_FLIGHT" }, { confirm: { title: t("mc.landTitle"), body: t("mc.landBody"), danger: true, confirmLabel: t("mc.land") } });
  }, [send, t]);

  // R = return home (confirmed), P = photo, V = record. Ignored while typing or with a dialog open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || document.querySelector(".dialog-backdrop")) return;
      const key = e.key.toLowerCase();
      if (key === "r" && rtlAllowed) {
        e.preventDefault();
        rtl();
      } else if (key === "p") {
        e.preventDefault();
        void sendJsonRaw("POST", "/api/cgo3/cmd", { cmd: "TAKE_PHOTO" });
      } else if (key === "v") {
        e.preventDefault();
        void sendJsonRaw("POST", "/api/cgo3/cmd", { cmd: env?.cgo3?.recording ? "STOP_RECORD" : "START_RECORD" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rtlAllowed, rtl, env?.cgo3?.recording]);

  return (
    <div className="app">
      <TopBar env={env} wsState={wsState} theme={theme} onToggleTheme={onToggleTheme} onToggleLang={onToggleLang} />
      <AlertStrip env={env} wsState={wsState} onReview={() => setView("mission")} />
      <NavRail view={view} onSelect={setView} env={env} onRtl={rtl} onLand={() => canLand(env) && land()} />
      <main className="app-main">
        {/* The cockpit stays mounted so the map, trail and video survive a view change. */}
        <div className="view-slot" hidden={view !== "mission"}>
          <Cockpit env={env} theme={theme} draft={draft} setDraft={setDraft} send={send} run={run} busy={busy} onRtl={rtl} />
        </div>
        {view === "payloads" && <PayloadsView env={env} send={send} busy={busy} />}
        {view === "log" && <LogView logs={logs} />}
        {view === "system" && <SystemView env={env} />}
      </main>
    </div>
  );
}
