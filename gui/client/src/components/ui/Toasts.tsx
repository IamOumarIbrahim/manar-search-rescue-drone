import { useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { ToastContext as Ctx } from "../../contexts";

export type ToastKind = "info" | "ok" | "error" | "pending";
interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}
interface Toaster {
  /** Shows a toast; returns an id so a pending toast can be replaced. */
  show: (kind: ToastKind, text: string, replaceId?: number) => number;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const show = useCallback((kind: ToastKind, text: string, replaceId?: number) => {
    const id = replaceId ?? ++seq.current;
    setToasts((prev) => [...prev.filter((t) => t.id !== id), { id, kind, text }].slice(-5));
    if (kind !== "pending") {
      window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), kind === "error" ? 9000 : 4500);
    }
    return id;
  }, []);

  const value = useMemo(() => ({ show }), [show]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToasts(): Toaster {
  const value = useContext(Ctx);
  if (!value) throw new Error("useToasts must be used inside ToastProvider");
  return value;
}
