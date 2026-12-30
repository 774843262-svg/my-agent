import type { Arg } from "../i18n/I18nContext";
import type { Lang, MessageKey } from "../i18n/messages";

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatClock(ts: string, lang: Lang): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-GB", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatRelative(ts: string, t: (key: MessageKey, ...args: Arg[]) => string): string {
  const diff = Date.now() - new Date(ts).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return t("timeJustNow");
  if (minutes < 60) return t("timeMinutes", minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("timeHours", hours);
  return t("timeDays", Math.floor(hours / 24));
}

/** 词元数写成 8.9万、88.9K 这样的短数字。 */
export function formatTokens(value: number, lang: Lang): string {
  const short = (amount: number, unit: string) => `${amount >= 100 ? Math.round(amount) : Number(amount.toFixed(1))}${unit}`;
  if (lang === "zh") return value >= 10_000 ? short(value / 10_000, "万") : Math.round(value).toLocaleString("en-US");
  return value >= 1_000_000 ? short(value / 1_000_000, "M") : value >= 1000 ? short(value / 1000, "K") : String(Math.round(value));
}

/** 路径里的主目录写成 ~。 */
export function shortPath(path: string): string {
  return path.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

export function formatWhen(at: number, lang: Lang): string {
  return new Date(at).toLocaleString(lang === "zh" ? "zh-CN" : "en-GB", {
    month: "short", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

export function baseName(path: string): string {
  return path.split("/").findLast(Boolean) ?? path;
}
