export const repeats = ["daily", "weekdays", "weekly", "monthly"] as const;
export type Repeat = typeof repeats[number];

export interface Reminder {
  id: number;
  text: string;
  /** Next due time in epoch milliseconds. */
  at: number;
  /** First due time. Repeats count from here, so "the 31st" survives short months. */
  anchor: number;
  repeat?: Repeat;
}

/** Local wall-clock time, "YYYY-MM-DDTHH:mm". Returns undefined for dates that do not exist. */
export function parseLocal(value: string): number | undefined {
  const match = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)$/.exec(value);
  if (!match) return undefined;
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [number, number, number, number, number];
  const date = new Date(year, month - 1, day, hour, minute);
  const same = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    && date.getHours() === hour && date.getMinutes() === minute;
  return same ? date.getTime() : undefined;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function formatLocal(ms: number, locale: "en-US" | "zh-CN" = "en-US") {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} `
    + d.toLocaleDateString(locale, { weekday: "short" });
}

function weekend(d: Date) {
  return d.getDay() === 0 || d.getDay() === 6;
}

/** First occurrence strictly after `after`. Date arithmetic is local, so daylight saving keeps the hour. */
export function nextOccurrence(anchor: number, repeat: Repeat, after: number): number {
  const first = new Date(anchor);
  function shifted(days: number, months = 0) {
    const d = new Date(anchor);
    if (months) {
      d.setDate(1);
      d.setMonth(d.getMonth() + months);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(first.getDate(), last));
    } else d.setDate(d.getDate() + days);
    return d;
  }
  const elapsed = Math.max(0, after - anchor) / 86_400_000;
  const step = repeat === "weekly" ? 7 : 1;
  let n = repeat === "monthly" ? Math.floor(elapsed / 31) : Math.floor(elapsed / step);
  for (n = Math.max(0, n - 1); ; n++) {
    const d = repeat === "monthly" ? shifted(0, n) : shifted(n * step);
    if (d.getTime() > after && !(repeat === "weekdays" && weekend(d))) return d.getTime();
  }
}
