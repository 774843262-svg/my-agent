import { checkIn, stamp } from "./prompt.ts";
import type { BuddyStore } from "./store.ts";

const POLL_MS = 15_000;
const busy = "它正忙着，等它说完再试。";

export interface RunnerOptions {
  store(): BuddyStore;
  /** False while the user is talking to it, or before a key is set. Waiting work stays due. */
  ready(): boolean;
  /** Sends a message on the user's behalf and says whether the turn finished. Undefined, or an error, means it never started. */
  send(text: string): Promise<boolean | undefined>;
  changed(): void;
  fail(message: string): void;
  clock?: () => number;
}

/** Runs due tasks one after another in the friend's own chat, then lets it speak first when it is time. */
export function startRunner({ store, ready, send, changed, fail, clock = Date.now }: RunnerOptions) {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let failed = false;
  let running = false;

  async function run(id?: number) {
    const claimed = store().claim(clock(), id);
    if (!claimed) return false;
    const { task, due, before } = claimed;
    changed();
    let ok: boolean | undefined;
    try {
      ok = await send(stamp(task.text, clock(), { kind: "task", title: task.title }, due));
    } finally {
      if (ok === undefined) store().release(before);
      else {
        store().finish(task.id, ok);
        store().setUnread(true);
      }
      changed();
    }
    if (ok === undefined && id !== undefined) throw new Error(busy);
    return true;
  }
  async function step() {
    if (running || !ready()) return;
    running = true;
    try {
      if (!await run() && store().claimCheckIn(clock()) && await send(stamp(checkIn, clock(), { kind: "checkin" }))) {
        store().setUnread(true);
        changed();
      }
    } finally {
      running = false;
    }
  }
  async function tick() {
    try {
      await step();
      failed = false;
    } catch (error) {
      if (!failed) fail(error instanceof Error ? error.message : "未知错误");
      failed = true;
    }
    if (!stopped) timer = setTimeout(tick, POLL_MS).unref();
  }
  return {
    start() {
      try {
        store().settle();
      } catch {
        // The first tick reports a file that cannot be read.
      }
      void tick();
    },
    /** Runs one task now, whatever its time. */
    async runNow(id: number) {
      if (running || !ready()) throw new Error(busy);
      running = true;
      try {
        await run(id);
      } finally {
        running = false;
      }
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
