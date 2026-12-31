import type { AgentEvent, Branch, Modes, ApprovalAction, Decision, OutcomeStatus, StoredEvent } from "../bridge/types";

export interface ToolCall {
  callId: string;
  turnId: string;
  name: string;
  args: Record<string, unknown>;
  approval?: ApprovalAction;
  decision?: { decision: Decision; reason?: string };
  finished?: { content: string; isError: boolean; ms: number };
  cancelled: boolean;
}

export interface PlanStep { title: string; status: "todo" | "doing" | "done" }

export type Item =
  | { kind: "user"; key: string; content: string; trigger?: Extract<AgentEvent, { type: "user" }>["trigger"]; plan?: true }
  | { kind: "reply"; key: string; content: string; /** 还在一个字一个字出来。 */ partial?: true }
  | { kind: "reads"; key: string; calls: ToolCall[] }
  | { kind: "call"; key: string; call: ToolCall }
  | { kind: "branches"; key: string; call: ToolCall; branches: Branch[] }
  | { kind: "plan"; key: string; intro?: string; steps: PlanStep[] }
  | { kind: "notice"; key: string; status: OutcomeStatus; error?: string }
  | { kind: "warning"; key: string; text: string }
  | { kind: "compacted"; key: string; before: number; after: number }
  | { kind: "undone"; key: string; files: { path: string; ok: boolean }[] };

export interface Turn { turnId: string; /** 开始的时间。 */ at: string; items: Item[] }

export interface PendingQuestion { callId: string; question: string; options?: string[]; plan?: string; pages?: { path: string; text: string }[] }
export interface PendingApproval { turnId: string; callId: string; action: ApprovalAction; /** 哪个子智能体在问。 */ branch?: string }

const READ_ONLY = new Set(["read_file", "read_document", "search"]);

// 后三个是旧会话里的写法。
const PLAN_STATUS: Record<string, PlanStep["status"]> = { pending: "todo", in_progress: "doing", completed: "done", todo: "todo", doing: "doing", done: "done" };

function planSteps(args: Record<string, unknown>): PlanStep[] {
  const steps: unknown[] = Array.isArray(args.steps) ? args.steps : [];
  return steps.flatMap((step) => {
    const { title, status } = (step ?? {}) as { title?: unknown; status?: unknown };
    const known = PLAN_STATUS[String(status)];
    return typeof title === "string" && known ? [{ title, status: known }] : [];
  });
}

function itemKey(turnId: string, items: Item[]): string {
  // 计划有自己的键，不计入编号。
  return turnId + "-" + items.filter((item) => item.kind !== "plan").length;
}

// 把内核事件整理成界面要画的块。连续只读的调用合并成一组，避免刷屏。
export function buildTimeline(events: StoredEvent[]): Turn[] {
  const turns = new Map<string, Turn>();
  const calls = new Map<string, ToolCall>();
  const finishedTurns = new Set<string>();

  for (const { ts, event } of events) {
    // 这几种不属于哪一轮。
    if (event.type === "side" || event.type === "queue" || event.type === "origins") continue;
    let turn = turns.get(event.turnId);
    if (!turn) {
      turn = { turnId: event.turnId, at: ts, items: [] };
      turns.set(event.turnId, turn);
    }

    switch (event.type) {
      case "user":
        turn.items.push({ kind: "user", key: itemKey(event.turnId, turn.items), content: event.content, ...(event.trigger && { trigger: event.trigger }), ...(event.plan && { plan: event.plan }) });
        break;
      case "reply":
      case "reply_partial":
        if (event.content) turn.items.push({ kind: "reply", key: itemKey(event.turnId, turn.items), content: event.content, ...(event.type === "reply_partial" && { partial: true }) });
        break;
      case "tool_started": {
        const call: ToolCall = {
          callId: event.callId,
          turnId: event.turnId,
          name: event.name,
          args: event.args,
          cancelled: false,
        };
        const steps = event.name === "update_plan" ? planSteps(event.args) : [];
        if (steps.length > 0) {
          // 一轮只留一份计划，留在原来的位置，只换内容。
          const key = event.turnId + "-plan";
          const old = turn.items.find((item) => item.key === key);
          // 后面的更新可以不再重复那句说明。
          const intro = typeof event.args.intro === "string" && event.args.intro.trim() || (old?.kind === "plan" && old.intro);
          const plan: Item = { kind: "plan", key, steps, ...(intro && { intro }) };
          if (old) turn.items[turn.items.indexOf(old)] = plan;
          else turn.items.push(plan);
          break;
        }
        calls.set(event.callId, call);
        if (event.name === "delegate") {
          turn.items.push({ kind: "branches", key: itemKey(event.turnId, turn.items), call, branches: [] });
          break;
        }
        const last = turn.items[turn.items.length - 1];
        if (READ_ONLY.has(event.name) && last && last.kind === "reads") {
          last.calls.push(call);
        } else if (READ_ONLY.has(event.name)) {
          turn.items.push({ kind: "reads", key: itemKey(event.turnId, turn.items), calls: [call] });
        } else {
          turn.items.push({ kind: "call", key: itemKey(event.turnId, turn.items), call });
        }
        break;
      }
      case "approval_requested": {
        const call = calls.get(event.callId);
        if (call) call.approval = event.action;
        break;
      }
      case "warning":
        turn.items.push({ kind: "warning", key: itemKey(event.turnId, turn.items), text: event.text });
        break;
      case "compacted":
        turn.items.push({ kind: "compacted", key: itemKey(event.turnId, turn.items), before: event.before, after: event.after });
        break;
      case "undone":
        turn.items.push({ kind: "undone", key: itemKey(event.turnId, turn.items), files: event.files });
        break;
      case "tool_decided": {
        const call = calls.get(event.callId);
        if (call) {
          call.decision = {
            decision: event.decision,
            ...(event.reason !== undefined ? { reason: event.reason } : {}),
          };
        }
        break;
      }
      case "tool_finished": {
        const call = calls.get(event.callId);
        if (call) call.finished = { content: event.content, isError: event.isError, ms: event.ms };
        break;
      }
      case "turn_finished":
        finishedTurns.add(event.turnId);
        if (event.status !== "done") {
          turn.items.push({
            kind: "notice",
            key: itemKey(event.turnId, turn.items),
            status: event.status,
            ...(event.error !== undefined ? { error: event.error } : {}),
          });
        }
        break;
      case "branch": {
        const item = turn.items.find((entry) => entry.kind === "branches" && entry.call.callId === event.callId);
        if (item?.kind !== "branches") break;
        const at = item.branches.findIndex(({ id }) => id === event.branch.id);
        if (at < 0) item.branches.push(event.branch);
        else item.branches[at] = event.branch;
        break;
      }
      case "modes":
      case "question_requested":
      case "redacted":
        break;
    }
  }

  // 这一轮已经结束，但没有结果也没被拒绝的调用，就是中途停下的。
  for (const call of calls.values()) {
    const refused = call.decision?.decision === "deny" || call.decision?.decision === "user_denied";
    if (!call.finished && !refused && finishedTurns.has(call.turnId)) call.cancelled = true;
  }

  return [...turns.values()];
}

export function isRunning(events: StoredEvent[]): boolean {
  const open = new Set<string>();
  for (const { event } of events) {
    if (event.type === "user") open.add(event.turnId);
    else if (event.type === "turn_finished") open.delete(event.turnId);
  }
  return open.size > 0;
}

export function pendingApproval(events: StoredEvent[]): PendingApproval | null {
  const requested = new Map<string, PendingApproval>();
  const decided = new Set<string>();
  const finished = new Set<string>();
  for (const { event } of events) {
    if (event.type === "approval_requested") {
      requested.set(event.callId, { turnId: event.turnId, callId: event.callId, action: event.action, ...(event.branch && { branch: event.branch }) });
    } else if (event.type === "tool_decided") {
      decided.add(event.callId);
    } else if (event.type === "turn_finished") {
      finished.add(event.turnId);
    }
  }
  let pending: PendingApproval | null = null;
  for (const item of requested.values()) {
    if (!decided.has(item.callId) && !finished.has(item.turnId)) pending = item;
  }
  return pending;
}

export function pendingQuestion(events: StoredEvent[]): PendingQuestion | null {
  let pending: PendingQuestion | null = null;
  for (const { event } of events) {
    if (event.type === "question_requested") pending = event;
    else if (event.type === "turn_finished" || (event.type === "tool_finished" && event.callId === pending?.callId)) pending = null;
  }
  return pending;
}

// 最后一轮改过文件而且还没有撤销，才能撤销。返回改过的文件数。
export function undoable(events: StoredEvent[]): number {
  let files = 0;
  for (const { event } of events) {
    if (event.type === "turn_finished") files = event.edits ?? 0;
    else if (event.type === "undone" || event.type === "user") files = 0;
  }
  return files;
}

export function lastUserText(events: StoredEvent[]): string {
  let text = "";
  for (const { event } of events) {
    if (event.type === "user") text = event.content;
  }
  return text;
}

export function targetOf(name: string, args: Record<string, unknown>): string {
  for (const key of ["command", "path", "pattern", "text", "question"]) {
    const value = args[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return name;
}

/** 现在的目标和计划模式。 */
export const currentModes = (events: StoredEvent[]): Modes => events.flatMap(({ event }) => event.type === "modes" ? [event.modes] : []).at(-1) ?? {};
