import { useContext, useMemo, type ReactNode } from "react";
import { I18nContext as Ctx } from "../contexts";
import { ar } from "./ar";
import { en, type TranslationKey } from "./en";
import { format } from "./format";

export type Lang = "en" | "ar";
export type { TranslationKey };
type Vars = Record<string, string | number>;

const TABLES: Record<Lang, Record<TranslationKey, string>> = { en, ar };

/** True when `key` names a string, for keys built from runtime values (modes, stages). */
export function isKey(key: string): key is TranslationKey {
  return Object.prototype.hasOwnProperty.call(en, key);
}

export interface I18n {
  lang: Lang;
  dir: "ltr" | "rtl";
  t: (key: TranslationKey, vars?: Vars) => string;
}

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo<I18n>(
    () => ({
      lang,
      dir: lang === "ar" ? "rtl" : "ltr",
      t: (key, vars) => format(TABLES[lang][key] ?? key, vars),
    }),
    [lang],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(Ctx);
  if (!value) throw new Error("useI18n must be used inside I18nProvider");
  return value;
}
