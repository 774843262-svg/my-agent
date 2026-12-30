import { unmarked } from "../../src/agent/modes.ts";
import { unstamp } from "../../src/buddy/prompt.ts";
import type { AuditedMask } from "../../src/audit/log.ts";
import type { StoredSessionEvent } from "../../src/session/jsonl-store.ts";
import type { ToolCall } from "../../src/llm/types.ts";
import type { AgentEvent, HookPoint, StoredEvent } from "../renderer/src/bridge/types.ts";

// The privacy hooks refuse with these messages.
const refusalText = /^(Unknown (or expired )?placeholder|Secrets cannot|Placeholders are|A secret may)/;
const points: Record<string, HookPoint> = {
  onUserInput: "user_input", projectNotes: "model_request", beforeModelRequest: "model_request",
  assistant: "model_reply", transformToolArgs: "tool_args", afterToolCall: "tool_result", toolSpec: "tool_spec", error: "tool_result",
};

export function fromMask({ ts, point, type, count, action }: AuditedMask, turnId: string): StoredEvent {
  return { ts, event: { type: "redacted", turnId, at: points[point] ?? "model_request", action, items: [{ type, count }] } };
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/** Turns stored session events into what the window shows. Live turns and old files go through the same code. */
export function converter(emit: (stored: StoredEvent) => void) {
  let turn = 0;
  let open = false;
  let tokens = 0;
  let answered = false;
  let calls = 0;
  /** Some services reuse call ids, so the window gets its own numbers. */
  const shown = new Map<string, string>();
  const waiting = new Map<string, ToolCall>();
  const decided = new Map<string, number>();
  const refused = new Map<string, "deny" | "user_denied">();
  const callId = (id: string) => shown.get(id) ?? id;
  const turnId = () => "t" + Math.max(1, turn);
  const put = (ts: string, event: AgentEvent) => emit({ ts, event });

  function start(call: ToolCall, ts: string) {
    if (!waiting.delete(call.id)) return;
    shown.set(call.id, "c" + ++calls);
    decided.delete(call.id);
    refused.delete(call.id);
    put(ts, { type: "tool_started", turnId: turnId(), callId: callId(call.id), name: call.function.name, args: parseArgs(call.function.arguments) });
  }
  function finish(ts: string, event: Omit<Extract<AgentEvent, { type: "turn_finished" }>, "type" | "turnId" | "tokens"> & { tokens?: number }) {
    if (!open) return;
    open = false;
    put(ts, { type: "turn_finished", turnId: turnId(), tokens, ...event });
  }
  return {
    turnId, callId, start, finish,
    nextTurnId: () => "t" + (turn + 1),
    /** Files do not record how a turn ended, so an unanswered one counts as interrupted. */
    settle: (ts: string) => finish(ts, { status: answered ? "done" : "aborted" }),
    add(stored: StoredSessionEvent) {
      const { ts } = stored;
      if (stored.type === "user") {
        this.settle(ts);
        turn++;
        open = true;
        answered = false;
        tokens = 0;
        waiting.clear();
        const { text, trigger } = unstamp(stored.content.replace(/^\[User undid edits to [^\n]*\. Read again\.\]\n/, ""));
        const { text: said, plan, goal } = unmarked(text);
        put(ts, { type: "user", turnId: turnId(), content: said, ...(trigger ? { trigger } : goal && { trigger: { kind: "goal", ...goal } }), ...(plan && { plan }) });
      } else if (stored.type === "assistant") {
        const { content, tool_calls = [] } = stored.message;
        tokens += stored.usage?.totalTokens ?? 0;
        if (content) put(ts, { type: "reply", turnId: turnId(), content });
        for (const call of tool_calls) waiting.set(call.id, call);
        answered = !tool_calls.length;
      } else if (stored.type === "tool_call") {
        const call = waiting.get(stored.id);
        if (call) start(call, ts);
        decided.set(stored.id, Date.parse(ts));
        // The result explains a refusal, so it is shown once that arrives.
        if (stored.decision === "deny" || stored.decision === "user_denied") refused.set(stored.id, stored.decision);
        else put(ts, { type: "tool_decided", turnId: turnId(), callId: callId(stored.id), decision: stored.decision });
      } else if (stored.type === "tool_result") {
        const { id, content, isError } = stored;
        const call = waiting.get(id);
        if (call) start(call, ts);
        // Left without a result, the call shows as cancelled when the turn ends.
        if (isError && (content === "Interrupted" || content.startsWith("Cancelled by user"))) return;
        const refusal = refused.get(id);
        const reason = /^Denied by (?:user|policy)(?:: (.+))?/.exec(content);
        // The kernel also records "deny" for calls that failed validation. Those are plain errors.
        if (refusal === "user_denied" || (refusal && (reason || refusalText.test(content)))) {
          put(ts, { type: "tool_decided", turnId: turnId(), callId: callId(id), decision: refusal, ...(reason ? reason[1] && { reason: reason[1] } : { reason: content }) });
          return;
        }
        // The recorded time includes waiting for approval.
        const since = decided.get(id);
        const ms = since === undefined ? stored.ms : Math.max(0, Date.parse(ts) - since);
        put(ts, { type: "tool_finished", turnId: turnId(), callId: callId(id), content, isError, ms });
      }
    },
  };
}

export function history(events: StoredSessionEvent[], masks: AuditedMask[]) {
  const result: StoredEvent[] = [];
  let target: (stored: StoredEvent) => void = stored => { result.push(stored); };
  const convert = converter(stored => target(stored));
  let next = 0;
  for (const event of events) {
    for (let mask = masks[next]; mask && mask.ts <= event.ts; mask = masks[++next]) result.push(fromMask(mask, convert.turnId()));
    convert.add(event);
  }
  for (const mask of masks.slice(next)) result.push(fromMask(mask, convert.turnId()));
  convert.settle(events.at(-1)?.ts ?? new Date().toISOString());
  return { events: result, convert, redirect(next: typeof target) { target = next; } };
}
