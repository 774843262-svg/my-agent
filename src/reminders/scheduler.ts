import { formatLocal } from "./schedule.ts";
import type { ReminderStore } from "./store.ts";

export interface Notice { title: string; text: string }

const POLL_MS = 15_000;
const LATE_MS = 2 * 60_000;

/** Polls instead of one long timer: timers drift while the Mac sleeps, and another process may add reminders. */
export function startReminders(store: ReminderStore, deliver: (notice: Notice) => void, fail: (message: string) => void, clock = Date.now) {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let failed = false;
  function tick() {
    let wait = POLL_MS;
    try {
      const now = clock();
      for (const { reminder, due } of store.claim(now)) {
        const late = now - due > LATE_MS;
        deliver({ title: late ? "错过的提醒（原定 " + formatLocal(due, "zh-CN") + "）" : "提醒", text: reminder.text });
      }
      const next = store.list()[0]?.at;
      if (next !== undefined) wait = Math.min(POLL_MS, Math.max(50, next - clock()));
      failed = false;
    } catch (error) {
      if (!failed) fail("提醒暂时不可用：" + (error instanceof Error ? error.message : "未知错误"));
      failed = true;
    }
    if (!stopped) timer = setTimeout(tick, wait).unref();
  }
  tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
