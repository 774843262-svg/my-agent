import { z } from "zod";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite } from "../fs/atomic-write.ts";
import { withLock } from "../fs/lock.ts";
import { defineTool, failure } from "../tools/types.ts";
import type { Registry, Tool } from "../tools/types.ts";

/** How often the agent may continue toward a goal by itself. */
export const MAX_ROUNDS = 25;
/** The same obstacle must show up this many rounds in a row before the agent may give up. */
export const BLOCKED_ROUNDS = 3;

const goalSchema = z.strictObject({
  text: z.string().min(1).max(4000), status: z.enum(["active", "paused", "blocked", "done"]),
  round: z.int().nonnegative(), max: z.int().positive(), note: z.string().max(2000).optional(),
});
const modesSchema = z.strictObject({ plan: z.literal(true).optional(), goal: goalSchema.optional() });
export type Goal = z.infer<typeof goalSchema>;
export type Modes = z.infer<typeof modesSchema>;

/** Goals and plan mode per session. Like reminders, a goal is the user's own text and stays on this machine as written. */
export function modeStore(dataDir: string) {
  const path = join(dataDir, "session-modes.json");
  function all(): Record<string, Modes> {
    try {
      return z.record(z.string(), modesSchema).parse(JSON.parse(readFileSync(path, "utf8")));
    } catch {
      return {};
    }
  }
  return {
    get: (id: string): Modes => all()[id] ?? {},
    set(id: string, modes: Modes | undefined) {
      mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      withLock(path, () => {
        const { [id]: _, ...rest } = all();
        const next = modes && (modes.plan || modes.goal) ? { ...rest, [id]: modes } : rest;
        atomicWrite(path, Buffer.from(JSON.stringify(next, null, 2) + "\n"), 0o600, () => {});
      });
    },
  };
}

const planHeader = "[Plan mode]\nExplore and design first. Read files, search and ask, but change nothing: tools that write, run or operate something are switched off. When the design is complete, call exit_plan_mode with the whole plan.\n[/Plan mode]\n";
const goalHeader = /^\[Goal round (\d+)\/(\d+)\]\n[\s\S]*\n\[\/Goal round\]$/;

/** Tells the model that plan mode is on. The window shows the message without this. */
export const planned = (text: string) => planHeader + text;

export function goalRound({ text, max }: Goal, round: number) {
  return `[Goal round ${round}/${max}]\nObjective: ${JSON.stringify(text)}\n\n`
    + "Keep working toward the objective in this session. Trust the workspace and tool results over earlier descriptions, and inspect them. Make concrete progress and verify it. "
    + "Only when evidence shows that the whole objective is reached, call update_goal with complete. If work remains, just end your reply: the next round starts by itself. "
    + `If something outside your control stops you, try another way first. After ${BLOCKED_ROUNDS} rounds in a row with the same obstacle, call update_goal with blocked.\n[/Goal round]`;
}

/** Splits what these modes added from what the user wrote. */
export function unmarked(content: string): { text: string; plan?: true; goal?: { round: number; max: number } } {
  const goal = goalHeader.exec(content);
  if (goal) return { text: "", goal: { round: Number(goal[1]), max: Number(goal[2]) } };
  return content.startsWith(planHeader) ? { text: content.slice(planHeader.length), plan: true } : { text: content };
}

export const APPROVE_PLAN = "[approve]";

export interface ModeControl {
  modes(): Modes;
  /** The agent finished or got stuck. */
  settle(status: "done" | "blocked", note: string): void;
  leavePlan(): void;
}

/** What the agent itself may do about the modes. Only the user starts, edits or resumes them. */
export function modeTools({ modes, settle, leavePlan }: ModeControl): Tool[] {
  let blocked = { round: 0, count: 0 };
  const updateGoal = defineTool({
    name: "update_goal",
    description: "Only during a goal round. complete: the whole objective is reached and you checked it, with the evidence in note. blocked: the same obstacle stopped you for several rounds, described in note.",
    risk: "read",
    schema: z.strictObject({ status: z.enum(["complete", "blocked"]), note: z.string().trim().min(1).max(2000) }),
    check: () => modes().goal?.status === "active" ? undefined : failure("There is no active goal."),
    async execute({ status, note }) {
      const { round } = modes().goal!;
      if (status === "blocked") {
        if (blocked.round !== round) blocked = { round, count: blocked.round === round - 1 ? blocked.count + 1 : 1 };
        if (blocked.count < BLOCKED_ROUNDS) return failure(`Reported ${blocked.count} of ${BLOCKED_ROUNDS} rounds. Try another way in the next round.`);
      }
      settle(status === "complete" ? "done" : "blocked", note);
      return { content: status === "complete" ? "Goal complete. Tell the user the result and how you checked it." : "Goal stopped. Tell the user what is in the way and what you need." };
    },
  });
  const exitPlan = defineTool({
    name: "exit_plan_mode",
    description: "Only in plan mode: give the user the finished plan to review. Markdown that starts with a # heading, with the files to change, the steps in order and how to check the result.",
    risk: "read",
    schema: z.strictObject({ plan: z.string().trim().min(1).max(40_000) }),
    check: ({ plan }) => !modes().plan ? failure("Plan mode is off. Just carry on.") : plan.startsWith("#") ? undefined : failure("Start the plan with a # heading."),
    async execute({ plan }, ctx) {
      const answer = await ctx.ask?.({ question: "", plan }, ctx.signal);
      if (answer === undefined) return failure("Nobody can review the plan here. The user can leave plan mode with /plan off.");
      if (answer !== APPROVE_PLAN) return { content: "Keep planning. The user says: " + answer };
      leavePlan();
      return { content: "Approved. Plan mode is off. Carry out the plan now." };
    },
  });
  return [updateGoal, exitPlan] as Tool[];
}

/** In plan mode, tools that change something refuse before the user is even asked. Looking things up still works. */
export function guardedRegistry(registry: Registry, planning: () => boolean): Registry {
  return {
    specs: registry.specs,
    get(name) {
      const tool = registry.get(name);
      if (!tool || tool.risk === "read" || tool.risk === "external" && name !== "browser_action") return tool;
      return { ...tool, check: (args, ctx) => planning() ? failure("Plan mode is on, so nothing may be changed or run yet. Finish the plan and call exit_plan_mode.") : tool.check?.(args, ctx) };
    },
  };
}
