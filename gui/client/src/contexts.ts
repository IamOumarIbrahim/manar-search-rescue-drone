// React contexts live in this module only. Provider and hook modules can be
// re-executed by Vite hot updates; keeping the context objects here keeps
// their identity stable, so a re-run provider never orphans its consumers.
import { createContext } from "react";
import type { ConfirmRequest } from "./components/ui/ConfirmDialog";
import type { ToastKind } from "./components/ui/Toasts";
import type { I18n } from "./i18n";

export const I18nContext = createContext<I18n | null>(null);
export const ToastContext = createContext<{ show: (kind: ToastKind, text: string, replaceId?: number) => number } | null>(null);
export const ConfirmContext = createContext<((req: ConfirmRequest) => Promise<boolean>) | null>(null);
