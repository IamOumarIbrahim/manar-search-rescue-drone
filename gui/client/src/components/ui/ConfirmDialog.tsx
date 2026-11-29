import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmContext as Ctx } from "../../contexts";
import { useI18n } from "../../i18n";

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
  /** Word the operator must type (e.g. FORMAT, SMOKE) before Confirm is enabled. */
  typeToConfirm?: string;
}

type Confirm = (req: ConfirmRequest) => Promise<boolean>;
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const confirm = useCallback<Confirm>((next) => {
    resolver.current?.(false);
    setReq(next);
    return new Promise((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setReq(null);
  };

  return (
    <Ctx.Provider value={confirm}>
      {children}
      {req && <Dialog req={req} onClose={close} />}
    </Ctx.Provider>
  );
}

function Dialog({ req, onClose }: { req: ConfirmRequest; onClose: (ok: boolean) => void }) {
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const first = useRef<HTMLButtonElement | HTMLInputElement | null>(null);
  const opener = useRef<Element | null>(document.activeElement);
  const allowed = !req.typeToConfirm || typed.trim() === req.typeToConfirm;

  useEffect(() => {
    first.current?.focus();
    const previous = opener.current;
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  return (
    <div
      className="dialog-backdrop"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose(false);
      }}
    >
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-body">
        <h2 id="dlg-title">{req.title}</h2>
        <p id="dlg-body">{req.body}</p>
        {req.typeToConfirm && (
          <div className="field">
            <label htmlFor="dlg-type">{t("common.typeToConfirm", { word: req.typeToConfirm })}</label>
            <input
              id="dlg-type"
              className="input mono"
              ref={(el) => {
                first.current = el;
              }}
              value={typed}
              autoComplete="off"
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        )}
        <div className="actions">
          <button
            type="button"
            className="btn btn-touch"
            ref={(el) => {
              if (!req.typeToConfirm) first.current = el;
            }}
            onClick={() => onClose(false)}
          >
            {t("common.cancel")}
          </button>
          <button type="button" className={`btn btn-touch ${req.danger ? "btn-danger" : "btn-primary"}`} disabled={!allowed} onClick={() => onClose(true)}>
            {req.confirmLabel ?? t("common.confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function useConfirm(): Confirm {
  const value = useContext(Ctx);
  if (!value) throw new Error("useConfirm must be used inside ConfirmProvider");
  return value;
}
