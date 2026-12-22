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
