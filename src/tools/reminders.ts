import { z } from "zod";
import { formatLocal, nextOccurrence, parseLocal, repeats } from "../reminders/schedule.ts";
import type { Reminder, Repeat } from "../reminders/schedule.ts";
import { MAX_REMINDERS } from "../reminders/store.ts";
import type { ReminderStore } from "../reminders/store.ts";
import { defineTool, failure } from "./types.ts";
import type { Tool, ToolResult } from "./types.ts";

export const repeatNames: Record<Repeat, string> = { daily: "每天", weekdays: "工作日", weekly: "每周", monthly: "每月" };
const YEAR = 366 * 86_400_000;

const setSchema = z.strictObject({
  text: z.string().trim().min(1).max(500),
  at: z.string().optional(),
  in_minutes: z.int().min(1).max(527_040).optional(),
  repeat: z.enum(repeats).optional(),
});

export function resolveTime({ at, in_minutes, repeat }: { at?: string | undefined; in_minutes?: number | undefined; repeat?: Repeat | undefined }, now: number): number | ToolResult {
  if ((at === undefined) === (in_minutes === undefined)) return failure("Give exactly one of at or in_minutes.");
  const time = at === undefined ? now + in_minutes! * 60_000 : parseLocal(at);
  if (time === undefined) return failure("at must be an existing local time like 2026-12-31T09:30.");
  if (time <= now) return failure("That time has passed. It is now " + formatLocal(now) + ".");
  if (time - now > 5 * YEAR) return failure("At most five years ahead.");
  // "Every weekday" starting on a Saturday means Monday.
  return repeat === "weekdays" ? nextOccurrence(time, repeat, time - 1) : time;
}

function line({ id, text, at, repeat }: Reminder) {
  return `#${id} ${formatLocal(at)}${repeat ? " (" + repeat + ")" : ""}: ${text}`;
}

export function reminderTools(store: ReminderStore, clock = Date.now): Tool[] {
  const setReminder = defineTool({
    name: "set_reminder",
    description: "Remind the user later with a system notification. Use in_minutes for relative times, otherwise at in local time (YYYY-MM-DDTHH:mm). The user approves each reminder. Fires only while this app is running; missed ones appear at the next start.",
    risk: "write",
    schema: setSchema,
    check(args) {
      const time = resolveTime(args, clock());
      if (typeof time !== "number") return time;
      if (store.list().length >= MAX_REMINDERS) return failure("Too many reminders. Cancel some first.");
      return undefined;
    },
    preview(args) {
      const time = resolveTime(args, clock());
      return ["设置提醒：" + args.text,
        "时间：" + (typeof time === "number" ? formatLocal(time, "zh-CN") : "无效") + (args.repeat ? "，重复：" + repeatNames[args.repeat] : "")].join("\n");
    },
    async execute(args) {
      const time = resolveTime(args, clock());
      if (typeof time !== "number") return time;
      return { content: "Set " + line(store.add(args.text, time, args.repeat)) };
    },
  });
  const listReminders = defineTool({
    name: "list_reminders",
    description: "List pending reminders with their ids.",
    risk: "read",
    schema: z.strictObject({}),
    async execute() {
      return { content: store.list().map(line).join("\n") || "No reminders" };
    },
  });
  const cancelReminder = defineTool({
    name: "cancel_reminder",
    description: "Cancel a reminder by id, including all its repeats.",
    risk: "write",
    schema: z.strictObject({ id: z.int().positive() }),
    check: ({ id }) => store.get(id) ? undefined : failure("No such reminder. Use list_reminders."),
    preview({ id }) {
      const found = store.get(id);
      return "取消提醒：" + (found ? found.text + "（" + formatLocal(found.at, "zh-CN") + "）" : "#" + id);
    },
    async execute({ id }) {
      const removed = store.remove(id);
      return removed ? { content: "Cancelled " + line(removed) } : failure("No such reminder.");
    },
  });
  return [setReminder, listReminders, cancelReminder] as Tool[];
}
