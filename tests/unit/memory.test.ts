import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { expect, it } from "vitest";
import { runTurn } from "../../src/agent/loop.ts";
import type { Agent } from "../../src/agent/loop.ts";
import { pipeline } from "../../src/hooks/pipeline.ts";
import { memoryMessage } from "../../src/memory/prompt.ts";
import { MAX_CHARS, memoryStore } from "../../src/memory/store.ts";
import type { Message } from "../../src/llm/types.ts";
import { memoryTools } from "../../src/tools/memory.ts";
import { registry } from "../../src/tools/registry.ts";
import { temp } from "./temp.ts";

const texts = (store: ReturnType<typeof memoryStore>) => store.all().map(m => m.id + ":" + m.text);

it("shares user memories between projects and keeps project memories apart", () => {
  const { workspaceRoot: dir } = temp();
  const a = memoryStore(dir, "/work/a/app");
  const b = memoryStore(dir, "/work/b/app");
  a.save("user", "likes short answers");
  a.save("project", "tests: node --test");
  expect(texts(b)).toEqual(["u1:likes short answers"]);
  expect(texts(memoryStore(dir, "/work/a/app"))).toEqual(["u1:likes short answers", "p1:tests: node --test"]);
  a.save("project", "tests: pnpm test", "p1");
  b.save("project", "other");
  expect(b.remove("u1")?.text).toBe("likes short answers");
  expect(b.remove("u1")).toBeUndefined();
  expect(texts(a)).toEqual(["p1:tests: pnpm test"]);
});

it("keeps hand edits, numbers new lines stably and never reuses an id for another line", () => {
  const { workspaceRoot: dir } = temp();
  const store = memoryStore(dir, "/w");
  mkdirSync(dirname(store.paths.user), { recursive: true });
  writeFileSync(store.paths.user, "# 我的笔记\n\n- by hand\n- [u4] four\n说明文字\n- [u4] copied\n- [p9] wrong scope\n");
  const ids = texts(store);
  expect(ids).toEqual(["u5:by hand", "u4:four", "u6:copied", "u7:wrong scope"]);
  expect(texts(store)).toEqual(ids);
  expect(store.save("user", "new").id).toBe("u8");
  expect(readFileSync(store.paths.user, "utf8")).toBe(
    "# 我的笔记\n\n- [u5] by hand\n- [u4] four\n说明文字\n- [u6] copied\n- [u7] wrong scope\n- [u8] new\n");
});

it("needs approval, stores real values locally, shows the model placeholders and refuses secrets", async () => {
  const ctx = temp();
  const store = memoryStore(ctx.path("data"), ctx.workspaceRoot);
  const phone = "139" + "87654321";
  const key = "sk-" + "Zz9".repeat(10);
  const sent: string[] = [];
  const previews: (string | undefined)[] = [];
  let approve = false;
  let step = 0;
  let current: Message[] = [];
  const agent: Agent = {
    hooks: pipeline(ctx.workspaceRoot), store: { append(e) { sent.push(JSON.stringify(e)); } }, history: [], registry: registry(memoryTools(store)),
    system() {
      const next = memoryMessage(store);
      if (next.content !== current[0]?.content) current = [next];
      return current;
    },
    approver: { async approve(action) { previews.push(action.preview); return { approved: approve }; } },
    events: { reply() {}, tool() {}, length() {} },
    client: {
      async chat({ messages }) {
        sent.push(JSON.stringify(messages));
        if (step++ % 2) return { message: { role: "assistant", content: "ok" }, finishReason: "stop" };
        const user = messages.findLast(m => m.role === "user")!.content!;
        const marks = user.match(/\[\[\w+:\d+:\w+\]\]/g)!;
        return {
          finishReason: "tool_calls",
          message: { role: "assistant", content: null, tool_calls: marks.map((mark, i) => ({
            id: "c" + step + i, type: "function" as const,
            function: { name: "remember", arguments: JSON.stringify({ text: "contact:\n" + mark, scope: "user" }) },
          })) },
        };
      },
    },
  };
  const input = `我的电话 ${phone}，密钥 ${key}`;
  await runTurn(agent, input, ctx);
  expect(store.all()).toEqual([]);
  approve = true;
  await runTurn(agent, input, ctx);
  expect(texts(store)).toEqual(["u1:contact: " + phone]);
  expect(previews).toEqual(Array(2).fill("记住（关于你，所有项目通用）：\n+ contact: " + phone));
  expect(agent.history.filter(m => m.role === "tool").at(-1)!.content).toContain("Secrets cannot be stored");
  await runTurn(agent, input, ctx);
  expect(agent.history.filter(m => m.role === "system")).toHaveLength(1);
  expect(agent.history[0]!.content).toMatch(/- \[u1\] contact: \[\[phone:1:/);
  expect(previews).toHaveLength(2);
  expect(sent.join()).not.toContain(phone);
  expect(sent.join()).not.toContain(key);
});

it("bounds the total size but allows replacing", async () => {
  const ctx = temp();
  const store = memoryStore(ctx.path("data"), ctx.workspaceRoot);
  for (let i = 0; i < MAX_CHARS / 500; i++) store.save("user", String(i % 10).repeat(498) + String(i).padStart(2, "0"));
  const [remember] = memoryTools(store);
  const check = (args: object) => remember!.check!({ scope: "user", ...args }, ctx);
  expect(await check({ text: "one more" })).toMatchObject({ content: expect.stringContaining("full") });
  expect(await check({ text: "smaller", replaces: "u1" })).toBeUndefined();
  expect(await check({ text: "x", replaces: "p1" })).toMatchObject({ isError: true });
  expect(await check({ text: "x", scope: "project" })).toBeUndefined();
});
