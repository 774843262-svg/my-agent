import { z } from "zod";
import { MAX_TASKS } from "../buddy/store.ts";
import type { BuddyStore, Task } from "../buddy/store.ts";
import { formatLocal, repeats } from "../reminders/schedule.ts";
import { repeatNames, resolveTime } from "./reminders.ts";
import { defineTool, failure } from "./types.ts";
import type { Tool } from "./types.ts";

const line = ({ id, title, text, at, repeat, paused, last }: Task) =>
  `#${id} ${title}: ${text}\n  ${paused ? "paused" : at === undefined ? "finished" : "next " + formatLocal(at)}${repeat ? ", " + repeat : ""}${last ? ", last run " + formatLocal(last.at) + " " + last.status : ""}`;

/** Unlike a reminder, a task is carried out by the agent itself when the time comes. */
export function taskTools(store: BuddyStore, clock = Date.now): Tool[] {
  const schedule = defineTool({
    name: "schedule_task",
    description: "Do something yourself later: at that time you receive text as a message in this chat and carry it out. Use in_minutes for relative times, otherwise at in local time (YYYY-MM-DDTHH:mm). Write text as complete instructions to yourself, since the user may be away. The user approves each task. Runs only while this app is open; a missed run happens once at the next start.",
    risk: "write",
    schema: z.strictObject({
      title: z.string().trim().min(1).max(40), text: z.string().trim().min(1).max(4000),
      at: z.string().optional(), in_minutes: z.int().min(1).max(527_040).optional(), repeat: z.enum(repeats).optional(),
    }),
    check(args) {
      const time = resolveTime(args, clock());
      if (typeof time !== "number") return time;
      return store.tasks().filter(task => task.at !== undefined).length >= MAX_TASKS ? failure("Too many tasks. Cancel some first.") : undefined;
    },
    preview(args) {
      const time = resolveTime(args, clock());
      return ["定时任务：" + args.title, "时间：" + (typeof time === "number" ? formatLocal(time, "zh-CN") : "无效") + (args.repeat ? "，重复：" + repeatNames[args.repeat] : ""), "要做的事：" + args.text].join("\n");
    },
    async execute({ title, text, repeat, ...when }) {
      const time = resolveTime({ repeat, ...when }, clock());
      if (typeof time !== "number") return time;
      return { content: "Scheduled " + line(store.add({ title, text, at: time, repeat })) };
    },
  });
  const list = defineTool({
    name: "list_tasks",
    description: "List your scheduled tasks with their ids, next times and last results.",
    risk: "read",
    schema: z.strictObject({}),
    async execute() {
      return { content: store.tasks().map(line).join("\n") || "No scheduled tasks" };
    },
  });
  const cancel = defineTool({
    name: "cancel_task",
    description: "Delete a scheduled task by id, including all its repeats.",
    risk: "write",
    schema: z.strictObject({ id: z.int().positive() }),
    check: ({ id }) => store.get(id) ? undefined : failure("No such task. Use list_tasks."),
    preview: ({ id }) => "删除定时任务：" + (store.get(id)?.title ?? "#" + id),
    async execute({ id }) {
      const removed = store.remove(id);
      return removed ? { content: "Deleted " + line(removed) } : failure("No such task.");
    },
  });
  return [schedule, list, cancel] as Tool[];
}
