import { undoHistory } from "./undo.ts";
import { invoke } from "./invoke.ts";
import type { AssistantMessage, ChatResponse, LLMClient, Message, ToolCall } from "../llm/types.ts";
import type { Approver, Hooks } from "../hooks/pipeline.ts";
import type { Registry, ToolContext, ToolResult } from "../tools/types.ts";
import type { Decision } from "../audit/log.ts";
import { AuditFailure } from "../redact/hooks.ts";
import type { Counts } from "../redact/vault.ts";
import { LLMError } from "../llm/types.ts";
import { calibrate, compact } from "../context/compact.ts";
import { cap } from "../context/budget.ts";
import { streamReply } from "./stream.ts";

export type SessionEvent =
  | { type: "prune"; changes: { index: number; content: string }[] }
  | { type: "compaction"; count: number; content: string }
  | { type: "user"; content: string }
  | { type: "assistant"; message: AssistantMessage; usage?: ChatResponse["usage"] }
  | { type: "tool_call"; id: string; name: string; decision: Decision; argsRewritten: boolean }
  | { type: "tool_result"; id: string; content: string; isError: boolean; ms: number };

export interface Agent {
  client: LLMClient;
  undo?: ReturnType<typeof undoHistory>;
  contextTokens?: number;
  thinking?: "enabled" | "disabled";
  cachedTokens?: number;
  /** Requests in one turn, 100 unless set. */
  maxSteps?: number;
  registry: Registry;
  hooks: Hooks;
  approver: Approver;
  store: { append(event: SessionEvent): void };
  history: Message[];
  /**
   * Current leading system messages (date, project notes, memory). Must return the same array while nothing
   * changed, because replacing them costs the provider's prompt cache.
   */
  system?(): Message[];
  systemUsed?: Message[];
  events: {
    ask?: NonNullable<ToolContext["ask"]>;
    reply_delta?(text: string): void;
    replyEnd?(): void;
    thinking?(): void;
    restart?(): void;
    compacted?(stats: { before: number; after: number }): void;
    masked?(counts: Counts): void;
    reply(text: string): void;
    tool(call: ToolCall, result?: ToolResult): void;
    length(): void;
  };
}

export type Outcome = {
  status: "done" | "stuck" | "aborted" | "limit" | "rejected" | "length" | "error";
  tokens: number;
  error?: LLMError["code"];
  detail?: string;
};

export async function runTurn(agent: Agent, input: string, ctx: ToolContext): Promise<Outcome> {
  const edits = ctx.edits ?? [];
  const first = edits.length;
  try {
    agent.cachedTokens = 0;
    return await turn(agent, input, { ...ctx, edits, ...(agent.events.ask && { ask: agent.events.ask }) });
  } catch (error) {
    if (error instanceof AuditFailure) return { status: "rejected", tokens: 0 };
    throw error;
  } finally {
    if (edits.length > first) (agent.undo ??= undoHistory()).record(edits.slice(first));
    agent.hooks.privacy.flush(agent.events.masked);
  }
}

async function turn(agent: Agent, input: string, ctx: ToolContext): Promise<Outcome> {
  const { client, hooks, history, events, registry, store } = agent;
  const { signal } = ctx;
  let tokens = 0;
  if (signal.aborted) return { status: "aborted", tokens };
  const system = agent.system?.();
  if (system && system !== agent.systemUsed) {
    history.splice(0, history.findIndex(m => m.role !== "system") >>> 0, ...structuredClone(system));
    agent.systemUsed = system;
  }
  hooks.origins.typed(input);
  const content = await hooks.onUserInput.run((agent.undo?.note() ?? "") + input).catch(() => null);
  if (signal.aborted) return { status: "aborted", tokens };
  if (content === null) return { status: "rejected", tokens };
  store.append({ type: "user", content });
  history.push({ role: "user", content });
  agent.undo?.acknowledged();

  const seen = new Map<string, number>();
  let previousLength = false;
  let forced = false;
  let stuck = false;
  function account(usage: ChatResponse["usage"]) {
    tokens += usage?.totalTokens ?? 0;
    agent.cachedTokens = (agent.cachedTokens ?? 0) + (usage?.cachedTokens ?? 0);
  }
  for (let step = 0; step < (agent.maxSteps ?? 100); step++) {
    try {
      account(await compact(agent, signal, forced));
    } catch (error) {
      if (signal.aborted || error instanceof LLMError && error.code === "aborted") return { status: "aborted", tokens };
      throw error;
    }
    hooks.privacy.messages(history, "beforeModelRequest");
    const messages = await hooks.beforeModelRequest.run(structuredClone(history)).catch(() => null);
    if (signal.aborted) return { status: "aborted", tokens };
    if (!messages) return { status: "rejected", tokens };
    const stream = streamReply(agent);
    let response: ChatResponse;
    try {
      response = await client.chat({
        messages, tools: registry.specs, signal, ...(agent.thinking && { thinking: agent.thinking }),
        onDelta: stream.delta, onRestart: stream.restart,
      });
      forced = false;
    } catch (error) {
      stream.end();
      if (error instanceof AuditFailure) throw error;
      if (!forced && error instanceof LLMError && error.status === 400 && /context.{0,30}(length|limit|window|exceed)|too many tokens/i.test(error.message)) {
        forced = true;
        step--;
        continue;
      }
      const code = error instanceof LLMError ? error.code : "invalid_response";
      if (signal.aborted || code === "aborted") return { status: "aborted", tokens };
      const detail = error instanceof LLMError ? hooks.privacy.text(error.message) : undefined;
      return { status: "error", error: code, ...(detail && { detail }), tokens };
    }
    if (signal.aborted) {
      stream.end();
      return { status: "aborted", tokens };
    }
    const { message, usage, finishReason } = response;
    account(usage);
    const assistant = structuredClone(message);
    if (!assistant.tool_calls?.length) delete assistant.tool_calls;
    hooks.privacy.messages([assistant], "assistant");
    store.append({ type: "assistant", message: assistant, usage });
    history.push(assistant);
    calibrate(history, usage);
    // Reserve every result before UI callbacks or storage can interrupt the batch.
    const slots = (assistant.tool_calls ?? []).map(call => {
      const message = { role: "tool" as const, tool_call_id: call.id, content: "Interrupted" };
      history.push(message);
      return { call, message };
    });
    stream.end(assistant.content);
    if (finishReason === "length") events.length();
    for (const [index, { call, message: slot }] of slots.entries()) {
      const start = Date.now();
      events.tool(call);
      let result: ToolResult;
      try {
        result = await invoke(agent, call, ctx, finishReason === "length");
      } catch (error) {
        if (!(error instanceof AuditFailure)) throw error;
        for (const pending of slots.slice(index)) {
          store.append({ type: "tool_result", id: pending.call.id, content: "Interrupted", isError: true, ms: 0 });
        }
        return { status: "rejected", tokens };
      }
      const raw = message.tool_calls![index]!.function;
      const key = JSON.stringify([raw.name, raw.arguments, result.content]);
      const count = (seen.get(key) ?? 0) + 1;
      seen.set(key, count);
      const reminder = count === 3 ? "\nRepeated identical result. Try a different approach." : "";
      if (count >= 6) stuck = true;
      result = { ...result, content: cap(result.content, 48 * 1024 - reminder.length) + reminder };
      slot.content = result.content;
      store.append({
        type: "tool_result", id: call.id, content: result.content,
        isError: !!result.isError, ms: Date.now() - start,
      });
      events.tool(call, result);
    }
    hooks.privacy.flush(events.masked);
    if (signal.aborted) return { status: "aborted", tokens };
    if (stuck) return { status: "stuck", tokens };
    if (finishReason === "length") {
      if (previousLength) return { status: "length", tokens };
      previousLength = true;
      continue;
    }
    previousLength = false;
    if (!assistant.tool_calls) return { status: "done", tokens };
  }
  return { status: "limit", tokens };
}
