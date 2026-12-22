import { createContext, useContext, useMemo, type ReactNode } from "react";
import { messages, type Lang, type MessageKey } from "./messages";

export type Arg = string | number;

interface I18nValue {
  lang: Lang;
  t(key: MessageKey, ...args: Arg[]): string;
  template(key: MessageKey): string;
}

const I18nContext = createContext<I18nValue | null>(null);

function fill(template: string, args: Arg[]): string {
  return template.replace(/\{(\d+)\}/g, (whole, index: string) => {
    const value = args[Number(index)];
    return value === undefined ? whole : String(value);
  });
}

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo<I18nValue>(() => {
    const dict = messages[lang];
    return {
      lang,
      template: (key) => dict[key],
      t: (key, ...args) => fill(dict[key], args),
    };
  }, [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used inside I18nProvider");
  return value;
}
