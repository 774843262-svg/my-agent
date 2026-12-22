import { cpSync } from "node:fs";
import { expect, it } from "vitest";
import { runTurn } from "../../src/agent/loop.ts";
import { systemPrompt } from "../../src/agent/system-prompt.ts";
import { pipeline } from "../../src/hooks/pipeline.ts";
import type { Message, ToolCall } from "../../src/llm/types.ts";
import { openSession } from "../../src/session/jsonl-store.ts";
import { registry } from "../../src/tools/registry.ts";
import { temp } from "./temp.ts";

it("runs the four tools against a disposable demo and replays the transcript", async () => {
  const ctx = temp();
  const root = ctx.workspaceRoot;
  cpSync("tests/fixtures/demo-repo", root, { recursive: true });
  const data = temp().workspaceRoot;
  const store = openSession(data, root, "scripted");
  const history: Message[] = [systemPrompt(root, "test-model")];
  const approved: string[] = [];
  function call(name: string, args: object): ToolCall {
    return { id: name, type: "function", function: { name, arguments: JSON.stringify(args) } };
  }
  const calls = [
    call("search", { pattern: "discountPercent" }),
    call("read_file", { path: "cart.js" }),
    call("edit_file", { path: "cart.js", old_string: "* discountPercent)", new_string: "* discountPercent / 100)" }),
    call("shell", { command: "node --test" }),
  ];
  const result = await runTurn({
    store, history, registry: registry(), hooks: pipeline(root),
    approver: { async approve({ name }) {
      approved.push(name);
      return { approved: true };
    } },
    events: { reply() {}, length() {}, tool() {} },
    client: { async chat() {
      const next = calls.shift();
      if (!next) return { message: { role: "assistant", content: "done" }, finishReason: "stop" };
      return { message: { role: "assistant", content: null, tool_calls: [next] }, finishReason: "tool_calls" };
    } },
  }, "Fix the discount", ctx);
  expect(result.status).toBe("done");
  expect(approved).toEqual(["edit_file", "shell"]);
  const results = history.filter(m => m.role === "tool");
  expect(results[0]?.content).toContain("cart.js");
  expect(results[1]?.content).toContain("1\texport");
  expect(results[2]?.content).toContain("Saved");
  expect(results[3]?.content).toContain("Exit code 0");
  expect(openSession(data, root, "scripted", store.id).history).toEqual(history.slice(1));
});
