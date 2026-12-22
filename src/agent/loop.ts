import { isDeepStrictEqual } from "node:util";
import type { AssistantMessage, ChatResponse, LLMClient, Message, ToolCall } from "../llm/types.ts";
import type { Approver, Hooks } from "../hooks/pipeline.ts";
import type { Registry, ToolContext, ToolResult } from "../tools/types.ts";
import type { Decision } from "../audit/log.ts";
import { AuditFailure } from "../redact/hooks.ts";
import { Refusal } from "../redact/vault.ts";
import type { Counts } from "../redact/vault.ts";
import { LLMError } from "../llm/types.ts";

export type SessionEvent =
  | { type: "user"; content: string }
  | { type: "assistant"; message: AssistantMessage; usage?: ChatResponse["usage"] }
  | { type: "tool_call"; id: string; name: string; decision: Decision; argsRewritten: boolean }
  | { type: "tool_result"; id: string; content: string; isError: boolean; ms: number };

export interface Agent {
  client: LLMClient;
  registry: Registry;
  hooks: Hooks;
  approver: Approver;
  store: { append(event: SessionEvent): void };
  history: Message[];
  events: {
    masked?(counts: Counts): void;
    reply(text: string): void;
    tool(call: ToolCall, result?: ToolResult): void;
    length(): void;
  };
}

export type Outcome = {
  status: "done" | "aborted" | "limit" | "rejected" | "length" | "error";
  tokens: number;
  error?: LLMError["code"];
  detail?: string;
};

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) freeze(item);
  }
  return value;
}

function failure(content: string): ToolResult {
  return { content, isError: true };
}

async function invoke(agent: Agent, call: ToolCall, ctx: ToolContext) {
  const { hooks, registry, approver, store } = agent;
  const { id, function: { name, arguments: raw } } = call;
  let argsRewritten = false;
  let recorded = false;
  function record(decision: Decision) {
    hooks.privacy.record({ name, decision });
    store.append({ type: "tool_call", id, name, argsRewritten, decision });
    recorded = true;
  }
  async function execute(): Promise<ToolResult> {
    ctx.signal.throwIfAborted();
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      return failure("Invalid JSON");
    }
    const tool = registry.get(name);
    if (!tool) return failure("Unknown tool");
    const parsed = tool.schema.safeParse(input);
    if (!parsed.success) return failure("Invalid arguments");
    const transformed = await hooks.transformToolArgs.run(structuredClone(parsed.data), name);
    argsRewritten = !isDeepStrictEqual(parsed.data, transformed);
    const checked = tool.schema.safeParse(transformed);
    if (!checked.success) return failure("Invalid transformed arguments");
    const args = freeze(structuredClone(checked.data));
    const action = Object.freeze({ name, risk: tool.risk, args });
    const policy = await hooks.beforeToolCall.run("allow", action);
    ctx.signal.throwIfAborted();
    if (policy === "ask") {
      const answer = await approver.approve(action, ctx.signal);
      ctx.signal.throwIfAborted();
      record(answer.approved ? "user_approved" : "user_denied");
      if (!answer.approved) return failure("Denied by user" + (answer.reason ? ": " + answer.reason : ""));
    } else if (policy === "allow") {
      record("allow");
    } else {
      return failure("Denied by policy: path is outside the workspace or protected");
    }
    return tool.execute(args, ctx);
  }

  let result: ToolResult;
  try {
    result = await execute();
  } catch (error) {
    if (error instanceof AuditFailure) throw error;
    result = failure(error instanceof Refusal ? error.message : "Tool or hook failed");
  }
  if (!recorded) record("deny");
  if (ctx.signal.aborted) result = failure("Cancelled by user");
  try {
    return await hooks.afterToolCall.run(result, name);
  } catch (error) {
    if (error instanceof AuditFailure) throw error;
    return failure("[tool result withheld: hook failed]");
  }
}

export async function runTurn(agent: Agent, input: string, ctx: ToolContext): Promise<Outcome> {
  try {
    return await turn(agent, input, ctx);
  } catch (error) {
    if (error instanceof AuditFailure) return { status: "rejected", tokens: 0 };
    throw error;
  } finally {
    agent.hooks.privacy.flush(agent.events.masked);
  }
}

async function turn(agent: Agent, input: string, ctx: ToolContext): Promise<Outcome> {
  const { client, hooks, history, events, registry, store } = agent;
  const { signal } = ctx;
  let tokens = 0;
  if (signal.aborted) return { status: "aborted", tokens };
  const content = await hooks.onUserInput.run(input).catch(() => null);
  if (signal.aborted) return { status: "aborted", tokens };
  if (content === null) return { status: "rejected", tokens };
  store.append({ type: "user", content });
  history.push({ role: "user", content });

  for (let step = 0; step < 30; step++) {
    hooks.privacy.messages(history, "beforeModelRequest");
    const messages = await hooks.beforeModelRequest.run(structuredClone(history)).catch(() => null);
    if (signal.aborted) return { status: "aborted", tokens };
    if (!messages) return { status: "rejected", tokens };
    let response: ChatResponse;
    try {
      response = await client.chat({ messages, tools: registry.specs, signal });
    } catch (error) {
      const code = error instanceof LLMError ? error.code : "invalid_response";
      if (signal.aborted || code === "aborted") return { status: "aborted", tokens };
      const detail = error instanceof LLMError ? hooks.privacy.text(error.message) : undefined;
      return { status: "error", error: code, ...(detail && { detail }), tokens };
    }
    const { message, usage, finishReason } = response;
    tokens += usage?.totalTokens ?? 0;
    const assistant: AssistantMessage = message.tool_calls?.length
      ? structuredClone(message) : { role: "assistant", content: message.content };
    hooks.privacy.messages([assistant], "assistant");
    store.append({ type: "assistant", message: assistant, usage });
    history.push(assistant);
    // Reserve every result before UI callbacks or storage can interrupt the batch.
    const slots = (assistant.tool_calls ?? []).map(call => {
      const message = { role: "tool" as const, tool_call_id: call.id, content: "Interrupted" };
      history.push(message);
      return { call, message };
    });
    if (assistant.content) events.reply(assistant.content);
    if (finishReason === "length") events.length();
    for (const [index, { call, message: slot }] of slots.entries()) {
      const start = Date.now();
      events.tool(call);
      let result: ToolResult;
      try {
        result = await invoke(agent, call, ctx);
      } catch (error) {
        if (!(error instanceof AuditFailure)) throw error;
        for (const pending of slots.slice(index)) {
          store.append({ type: "tool_result", id: pending.call.id, content: "Interrupted", isError: true, ms: 0 });
        }
        return { status: "rejected", tokens };
      }
      slot.content = result.content;
      store.append({
        type: "tool_result", id: call.id, content: result.content,
        isError: !!result.isError, ms: Date.now() - start,
      });
      events.tool(call, result);
    }
    hooks.privacy.flush(events.masked);
    if (signal.aborted) return { status: "aborted", tokens };
    if (finishReason === "length") return { status: "length", tokens };
    if (!assistant.tool_calls) return { status: "done", tokens };
  }
  return { status: "limit", tokens };
}
