import { startRunner } from "../../src/buddy/runner.ts";
import { buddyStore } from "../../src/buddy/store.ts";
import type { AgentBridge } from "../renderer/src/bridge/types.ts";
import type { createHost } from "./host.ts";

export interface BuddyOptions {
  host: ReturnType<typeof createHost>;
  dataDir(): string;
  hasKey(): boolean;
  /** Tells the window to read again. */
  changed(): void;
  fail(message: string): void;
  clock?: () => number;
}

/** The friend's side of the window: one long chat, its scheduled tasks and whether it may speak first. */
export function createBuddy({ host, dataDir, hasKey, changed, fail, clock = Date.now }: BuddyOptions) {
  const store = () => buddyStore(dataDir());
  const runner = startRunner({
    store, changed, fail, clock,
    ready: () => hasKey() && !host.buddy.busy(),
    send: text => host.buddy.send(text),
  });
  const bridge: Pick<AgentBridge, "getBuddy" | "openBuddy" | "saveBuddyTask" | "changeBuddyTask" | "setBuddyCheckIn" | "seeBuddy"> = {
    async getBuddy() {
      const { checkIn, unread } = store().read();
      return { checkIn, unread, tasks: store().tasks().map(({ anchor: _, ...task }) => task) };
    },
    openBuddy: () => host.buddy.open(),
    async saveBuddyTask({ id, text, at, repeat, title }) {
      if (at <= clock()) throw new Error("这个时间已经过了，换一个晚一点的。");
      // A number or a word is never cut in half.
      const short = [...text.replace(/\s+/g, " ").trim()];
      const task = { title: title || (short.length > 16 ? short.slice(0, 16).join("").replace(/(?<=.)[\w@.+-]+$/, "").trim() + "…" : short.join("")), text, at, repeat };
      if (id === undefined) store().add(task);
      else if (!store().edit(id, task)) throw new Error("找不到这个任务");
      changed();
    },
    async changeBuddyTask(id, change) {
      if (change === "run") await runner.runNow(id);
      else {
        if (change === "remove") store().remove(id);
        else store().pause(id, change === "pause", clock());
        changed();
      }
    },
    async setBuddyCheckIn(on) {
      store().setCheckIn(on, clock());
    },
    async seeBuddy() {
      store().setUnread(false);
    },
  };
  return { bridge, start: runner.start, stop: runner.stop };
}
