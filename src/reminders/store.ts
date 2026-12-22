import { chmodSync, lstatSync, mkdirSync, readFileSync, rmdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { atomicWrite } from "../fs/atomic-write.ts";
import { nextOccurrence, repeats } from "./schedule.ts";
import type { Reminder, Repeat } from "./schedule.ts";

const fileSchema = z.strictObject({
  v: z.literal(1),
  nextId: z.int().positive(),
  items: z.array(z.strictObject({
    id: z.int().positive(), text: z.string(), at: z.number(), anchor: z.number(), repeat: z.enum(repeats).optional(),
  })),
});
type State = { v: 1; nextId: number; items: Reminder[] };

export interface Due { reminder: Reminder; due: number }
export const MAX_REMINDERS = 200;

/** Reminders are the user's own data and stay on this machine, so they hold real values, not placeholders. */
export function reminderStore(dataDir: string) {
  const path = join(dataDir, "reminders.json");
  const lock = path + ".lock";

  function read(): State {
    let text: string;
    try {
      if (!lstatSync(path).isFile()) throw new Error("提醒文件无效");
      text = readFileSync(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { v: 1, nextId: 1, items: [] };
      throw error;
    }
    try {
      return fileSchema.parse(JSON.parse(text)) as State;
    } catch {
      // Never overwrite a file we cannot read.
      throw new Error("提醒文件损坏：" + path);
    }
  }

  // Several agents may run at once. mkdir is atomic on every file system, including exFAT.
  function update<T>(change: (state: State) => T): T {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    for (let attempt = 0; ; attempt++) {
      try {
        mkdirSync(lock);
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempt >= 100) throw error;
        try {
          if (Date.now() - statSync(lock).mtimeMs > 10_000) rmdirSync(lock);
        } catch {
          // Another process released it first.
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
    }
    try {
      const state = read();
      const before = JSON.stringify(state);
      const result = change(state);
      if (JSON.stringify(state) !== before) {
        atomicWrite(path, Buffer.from(JSON.stringify(state, null, 2) + "\n"), 0o600, () => {});
        try {
          chmodSync(path, 0o600);
        } catch {
          // exFAT has no permissions.
        }
      }
      return result;
    } finally {
      rmdirSync(lock);
    }
  }

  return {
    list: () => read().items.sort((a, b) => a.at - b.at),
    get: (id: number) => read().items.find(item => item.id === id),
    add(text: string, at: number, repeat?: Repeat): Reminder {
      return update(state => {
        if (state.items.length >= MAX_REMINDERS) throw new Error("Too many reminders");
        const reminder = { id: state.nextId++, text, at, anchor: at, ...(repeat && { repeat }) };
        state.items.push(reminder);
        return reminder;
      });
    },
    remove: (id: number) => update(state => {
      const index = state.items.findIndex(item => item.id === id);
      return index < 0 ? undefined : state.items.splice(index, 1)[0];
    }),
    /** Takes due reminders exactly once across processes. Missed repeats collapse into one. */
    claim(now: number): Due[] {
      if (!read().items.some(item => item.at <= now)) return [];
      return update(state => {
        const due: Due[] = [];
        state.items = state.items.filter(item => {
          if (item.at > now) return true;
          due.push({ reminder: { ...item }, due: item.at });
          if (!item.repeat) return false;
          item.at = nextOccurrence(item.anchor, item.repeat, now);
          return true;
        });
        return due.sort((a, b) => a.due - b.due);
      });
    },
  };
}

export type ReminderStore = ReturnType<typeof reminderStore>;
