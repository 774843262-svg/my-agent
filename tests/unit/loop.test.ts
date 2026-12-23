import { expect, it, vi } from "vitest";
import { z } from "zod";
import { runTurn } from "../../src/agent/loop.ts";
import type { Agent, SessionEvent } from "../../src/agent/loop.ts";
import { pipeline } from "../../src/hooks/pipeline.ts";
import { LLMError } from "../../src/llm/types.ts";
import type { ToolCall } from "../../src/llm/types.ts";
import { registry } from "../../src/tools/registry.ts";
import type { Args } from "../../src/tools/types.ts";
import { temp } from "./temp.ts";

function call(id: string, args = JSON.stringify({ value: id }), name = "test"): ToolCall {
  return { id, type: "function", function: { name, arguments: args } };
}

function setup(calls: ToolCall[]) {
  const ctx = temp();
  const log: SessionEvent[] = [];
  const hooks = pipeline(ctx.workspaceRoot);
  const execute = vi.fn(async (args: Args) => {
    if (args.value === "throw") throw Error();
    if (args.value === "abort") ctx.controller.abort();
    return { content: "private" };
  });
  const approve = vi.fn(async ({ args }: { args: Args }) => ({ approved: args.value !== "reject", reason: "stop" }));
  let index = 0;
  const agent: Agent = {
    history: [], hooks, approver: { approve },
    store: { append: event => log.push(event) },
    registry: registry([{
      name: "test", description: "test", risk: "write", execute,
      schema: z.strictObject({ value: z.string(), nested: z.array(z.string()).optional() }),
    }]),
    client: {
      async chat() {
        return {
          message: { role: "assistant", content: null, tool_calls: index++ ? [] : calls },
          finishReason: "stop", usage: { promptTokens: 1, completionTokens: 2, totalTokens: 3 },
        };
      },
    },
    events: { reply: vi.fn(), length: vi.fn(), tool: vi.fn() },
  };
  const run = () => runTurn(agent, "original", ctx);
  return { agent, hooks, execute, approve, run, log };
}

it("pairs all calls serially through parsing, policy, hook and execution failures", async () => {
  const calls = [
    call("json", "{"), call("unknown", "{}", "other"), call("schema", "{}"),
    ...["invalid", "transform", "policy", "deny", "reject", "throw", "hide", "ok"].map(id => call(id)),
  ];
  const { agent, hooks, run, log, execute } = setup(calls);
  hooks.transformToolArgs.use(args => {
    if (args.value === "transform") throw Error();
    return args.value === "invalid" ? { value: 3 } : args;
  });
  hooks.beforeToolCall.use((policy, { args }) => {
    if (args.value === "policy") throw Error();
    return args.value === "deny" ? "deny" : policy;
  });
  const later = vi.fn((policy: "allow" | "deny" | "ask") => policy);
  hooks.beforeToolCall.use(later);
  let count = 0;
  hooks.afterToolCall.use(result => {
    if (++count === 10) throw Error();
    return result;
  });
  hooks.afterToolCall.use(result => ({ ...result, content: "filtered " + result.content }));
  expect(await run()).toEqual({ status: "done", tokens: 6 });
  const results = agent.history.filter(m => m.role === "tool");
  expect(results.map(m => m.tool_call_id)).toEqual(calls.map(c => c.id));
  expect(results.map(m => m.content)).toEqual([
    "filtered Invalid JSON", "filtered Unknown tool", expect.stringMatching(/^filtered Invalid arguments\. value: /),
    "filtered Invalid transformed arguments", "filtered Tool or hook failed", "filtered Tool or hook failed",
    "filtered Denied by policy: path is outside the workspace or protected", "filtered Denied by user: stop", "filtered Tool or hook failed",
    "[tool result withheld: hook failed]", "filtered private",
  ]);
  expect(count).toBe(11);
  expect(later).toHaveBeenCalledTimes(4);
  expect(execute.mock.calls.map(([args]) => args.value)).toEqual(["throw", "hide", "ok"]);
  expect(log.filter(e => e.type === "tool_result").map(e => e.content)).toEqual(results.map(m => m.content));
  expect(agent.history.at(-1)).not.toHaveProperty("tool_calls");
});

it("freezes the transformed clone, approves that exact object, and logs only safe stages", async () => {
  const { agent, hooks, approve, execute, run, log } = setup([call("masked")]);
  hooks.onUserInput.use(() => "safe");
  hooks.onUserInput.use(text => text + "!");
  hooks.beforeModelRequest.use(messages => {
    if (messages?.[0]) messages[0].content = "outgoing";
    return messages;
  });
  const chat = vi.spyOn(agent.client, "chat");
  hooks.transformToolArgs.use(() => ({ value: "real", nested: ["secret"] }));
  hooks.transformToolArgs.use(args => ({ ...args, value: args.value + "!" }));
  hooks.afterToolCall.use(() => ({ content: "filtered" }));
  await run();
  const approved = approve.mock.calls[0]?.[0].args;
  expect(approved).toEqual({ value: "real!", nested: ["secret"] });
  expect(Object.isFrozen(approved)).toBe(true);
  expect(Object.isFrozen(approved?.nested)).toBe(true);
  expect(execute.mock.calls[0]?.[0]).toBe(approved);
  expect(agent.history[0]?.content).toBe("safe!");
  expect(chat.mock.calls[0]?.[0].messages[0]?.content).toBe("outgoing");
  expect(JSON.stringify(log)).not.toMatch(/secret|real!|private|original|outgoing/);
  expect(log[2]).toEqual({ type: "tool_call", name: "test", id: "masked", argsRewritten: true, decision: "user_approved" });
});

it("denies transformed sensitive paths before asking", async () => {
  const { agent, hooks, run, approve } = setup([call("bad")]);
  agent.registry = registry([{
    name: "test", description: "", risk: "write", schema: z.strictObject({ value: z.string(), path: z.string().optional() }),
    execute: async () => ({ content: "oops" }),
  }]);
  hooks.transformToolArgs.use(args => ({ ...args, path: ".ENV" }));
  await run();
  expect(approve).not.toHaveBeenCalled();
  expect(agent.history[2]?.content).toMatch(/Denied/);
});

it("pairs pending calls on cancellation and can continue with a fresh signal", async () => {
  const { agent, run, execute } = setup([call("abort"), call("other")]);
  expect((await run()).status).toBe("aborted");
  expect(execute).toHaveBeenCalledTimes(1);
  expect(agent.history.slice(2)).toEqual(["abort", "other"].map(tool_call_id =>
    ({ role: "tool", tool_call_id, content: "Cancelled by user" })));
  expect((await runTurn(agent, "next", temp())).status).toBe("done");
});

it("rejects input and request failures without sending", async () => {
  for (const point of ["onUserInput", "beforeModelRequest"] as const) {
    for (const throws of [true, false]) {
      const { agent, hooks, run } = setup([]);
      hooks[point].use(() => {
        if (throws) throw Error();
        return null;
      });
      const chat = vi.spyOn(agent.client, "chat");
      expect((await run()).status).toBe("rejected");
      expect(chat).not.toHaveBeenCalled();
      expect(agent.history.length).toBe(point === "onUserInput" ? 0 : 1);
    }
  }
});

it("handles model errors, length and the 100-request cap without dangling calls", async () => {
  const { agent, run } = setup([]);
  const chat = vi.spyOn(agent.client, "chat");
  chat.mockRejectedValueOnce(new LLMError("auth", "denied"));
  expect(await run()).toMatchObject({ status: "error", error: "auth" });
  chat.mockResolvedValueOnce({ message: { role: "assistant", content: "partial" }, finishReason: "length" });
  chat.mockResolvedValueOnce({ message: { role: "assistant", content: "partial" }, finishReason: "length" });
  expect((await run()).status).toBe("length");
  expect(agent.events.length).toHaveBeenCalledTimes(2);
  let step = 0;
  chat.mockClear().mockImplementation(async () => ({
    message: { role: "assistant", content: null, tool_calls: [call(String(step++))] }, finishReason: "tool_calls",
  }));
  expect((await run()).status).toBe("limit");
  expect(chat).toHaveBeenCalledTimes(100);
  expect(agent.history.at(-1)?.role).toBe("tool");
});

it("cannot downgrade an ask and keeps history paired when an observer fails", async () => {
  const { agent, hooks, run, approve } = setup([call("one"), call("two")]);
  hooks.beforeToolCall.use(() => "allow");
  agent.events.tool = (_, result) => {
    if (result) throw Error("UI failed");
  };
  await expect(run()).rejects.toThrow("UI failed");
  expect(approve).toHaveBeenCalledOnce();
  expect(agent.history.slice(2)).toEqual([
    { role: "tool", tool_call_id: "one", content: "private" },
    { role: "tool", tool_call_id: "two", content: "Interrupted" },
  ]);
});

it("withholds results when a filter throws and never logs unfiltered text", async () => {
  const { agent, hooks, run, log } = setup([call("one")]);
  hooks.afterToolCall.use(() => { throw Error("private"); });
  await run();
  expect(JSON.stringify(log)).not.toContain("private");
  expect(agent.history[2]?.content).toBe("[tool result withheld: hook failed]");
});
