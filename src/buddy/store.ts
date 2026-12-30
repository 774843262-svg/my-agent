import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { atomicWrite } from "../fs/atomic-write.ts";
import { withLock } from "../fs/lock.ts";
import { nextOccurrence, repeats } from "../reminders/schedule.ts";
import type { Repeat } from "../reminders/schedule.ts";

const taskSchema = z.strictObject({
  id: z.int().positive(), title: z.string(), text: z.string(),
  /** Next run. Missing once a one-time task has started. */
  at: z.number().optional(), anchor: z.number(), repeat: z.enum(repeats).optional(), paused: z.literal(true).optional(),
  last: z.strictObject({ at: z.number(), status: z.enum(["running", "done", "failed"]) }).optional(),
});
const fileSchema = z.strictObject({
  v: z.literal(1), nextId: z.int().positive(), tasks: z.array(taskSchema),
  session: z.string().optional(), unread: z.boolean(),
  /** Whether it may speak first, when it will next, and how many times in a row nobody answered. */
  checkIn: z.boolean(), checkInAt: z.number().optional(), unanswered: z.int().nonnegative(), heardAt: z.number().optional(),
});
type State = z.infer<typeof fileSchema>;
export type Task = z.infer<typeof taskSchema>;
/** "Every weekday" starting on a Saturday means Monday. */
const first = (at: number, repeat?: Repeat) => repeat === "weekdays" ? nextOccurrence(at, repeat, at - 1) : at;
export interface NewTask { title: string; text: string; at: number; repeat?: Repeat | undefined }

export const MAX_TASKS = 50;
const DAY = 86_400_000;

/** Tomorrow, or later when the last ones went unanswered, at a different time each day between 10:00 and 21:00. */
function nextCheckIn(now: number, unanswered: number, random: () => number) {
  const day = new Date(now);
  day.setDate(day.getDate() + Math.min(7, 2 ** Math.max(0, unanswered - 1)));
  day.setHours(10, Math.floor(random() * 11 * 60), 0, 0);
  return day.getTime();
}

/** The friend's tasks and habits. Like reminders, these stay on this machine and hold real values. */
export function buddyStore(dataDir: string, random = Math.random) {
  const path = join(dataDir, "buddy.json");

  function read(): State {
    let text: string;
    try {
      if (!lstatSync(path).isFile()) throw new Error("任务文件无效");
      text = readFileSync(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { v: 1, nextId: 1, tasks: [], unread: false, checkIn: true, unanswered: 0 };
      throw error;
    }
    try {
      return fileSchema.parse(JSON.parse(text));
    } catch {
      // Never overwrite a file we cannot read.
      throw new Error("任务文件损坏：" + path);
    }
  }
  function update<T>(change: (state: State) => T): T {
    return withLock(path, () => {
      const state = read();
      const before = JSON.stringify(state);
      const result = change(state);
      if (JSON.stringify(state) !== before) atomicWrite(path, Buffer.from(JSON.stringify(state, null, 2) + "\n"), 0o600, () => {});
      return result;
    });
  }
  const change = (id: number, edit: (task: Task) => void) => update(state => {
    const task = state.tasks.find(item => item.id === id);
    if (task) edit(task);
    return task;
  });

  return {
    read,
    /** Coming up first, finished ones last. */
    tasks: () => read().tasks.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || b.id - a.id),
    get: (id: number) => read().tasks.find(task => task.id === id),
    add: ({ title, text, at, repeat }: NewTask) => update(state => {
      if (state.tasks.length >= MAX_TASKS) {
        const finished = state.tasks.findIndex(task => task.at === undefined && task.last?.status !== "running");
        if (finished < 0) throw new Error("定时任务太多了，先删掉几个。");
        state.tasks.splice(finished, 1);
      }
      const start = first(at, repeat);
      const task: Task = { id: state.nextId++, title, text, at: start, anchor: start, ...(repeat && { repeat }) };
      state.tasks.push(task);
      return task;
    }),
    edit: (id: number, { title, text, at, repeat }: NewTask) => change(id, task => {
      const start = first(at, repeat);
      Object.assign(task, { title, text, at: start, anchor: start });
      if (repeat) task.repeat = repeat;
      else delete task.repeat;
    }),
    remove: (id: number) => update(state => {
      const index = state.tasks.findIndex(task => task.id === id);
      return index < 0 ? undefined : state.tasks.splice(index, 1)[0];
    }),
    pause: (id: number, paused: boolean, now: number) => change(id, task => {
      if (paused) task.paused = true;
      else {
        delete task.paused;
        // Runs missed on purpose are not made up for.
        if (task.repeat && task.at !== undefined && task.at <= now) task.at = nextOccurrence(task.anchor, task.repeat, now);
      }
    }),
    /** Takes one task to run, the longest overdue first, or the given one. Missed repeats collapse into one. */
    claim(now: number, id?: number): { task: Task; due: number; before: Task } | undefined {
      const ready = (task: Task) => id === undefined ? !task.paused && task.at !== undefined && task.at <= now : task.id === id;
      if (!read().tasks.some(ready)) return undefined;
      return update(state => {
        const task = state.tasks.filter(ready).sort((a, b) => a.at! - b.at!)[0];
        if (!task) return undefined;
        const due = id === undefined ? task.at! : now;
        const before = { ...task };
        // Running one early leaves its planned time alone.
        if (task.at !== undefined && task.at <= now) {
          if (task.repeat) task.at = nextOccurrence(task.anchor, task.repeat, now);
          else delete task.at;
        }
        task.last = { at: now, status: "running" };
        return { task: { ...task }, due, before };
      });
    },
    /** Puts a task back as it was, because it never got to start. */
    release: (before: Task) => change(before.id, task => {
      const { at, last } = before;
      if (at !== undefined) task.at = at;
      if (last) task.last = last;
      else delete task.last;
    }),
    finish: (id: number, ok: boolean) => change(id, task => {
      if (task.last) task.last.status = ok ? "done" : "failed";
    }),
    /** Tasks cut short when the app quit. */
    settle: () => update(state => {
      for (const { last } of state.tasks) if (last?.status === "running") last.status = "failed";
    }),
    setSession: (id: string) => update(state => { state.session = id; }),
    setUnread: (unread: boolean) => update(state => { state.unread = unread; }),
    setCheckIn: (on: boolean, now: number) => update(state => {
      state.checkIn = on;
      state.checkInAt = nextCheckIn(now, 0, random);
    }),
    /** The user said something, so there is no need to reach out before tomorrow. */
    heard: (now: number) => update(state => {
      state.heardAt = now;
      state.unanswered = 0;
      state.checkInAt = nextCheckIn(now, 0, random);
    }),
    /** True when it is time to speak first. Never before the user has, and not at night. */
    claimCheckIn(now: number): boolean {
      const { checkIn, checkInAt, heardAt } = read();
      if (!checkIn || heardAt === undefined || checkInAt === undefined || checkInAt > now) return false;
      return update(state => {
        const hour = new Date(now).getHours();
        if (hour < 9 || hour >= 22) {
          state.checkInAt = nextCheckIn(now - (hour < 9 ? DAY : 0), 0, random);
          return false;
        }
        state.unanswered++;
        state.checkInAt = nextCheckIn(now, state.unanswered, random);
        return true;
      });
    },
  };
}

export type BuddyStore = ReturnType<typeof buddyStore>;
