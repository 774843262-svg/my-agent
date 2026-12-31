import { existsSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { createHost } from "../../desktop/main/host.ts";
import type { AgentEvent } from "../../desktop/renderer/src/bridge/types.ts";
import { branchStore, readOnly } from "../../src/agent/branches.ts";
import { LLMError } from "../../src/llm/types.ts";
import type { ChatRequest, ChatResponse } from "../../src/llm/types.ts";
import { pluginState } from "../../src/plugins/state.ts";
import { coreTools, registry } from "../../src/tools/registry.ts";
import type { Tool } from "../../src/tools/types.ts";

const phone = "13800138000";
type Reply = Partial<ChatResponse["message"]>;
const tool = (name: string, args: object): Reply => ({ tool_calls: [{ id: name + Math.random(), type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});
const isHelper = (request: ChatRequest) => request.messages[0]!.content!.startsWith("You are a helper");
const first = (request: ChatRequest) => request.messages.find(message => message.role === "user")!.content!;

async function setup(answer: (request: ChatRequest) => Reply | Promise<Reply>, dirs?: { root: string; dataDir: string }) {
  const root = dirs?.root ?? realpathSync.native(mkdtempSync(join(tmpdir(), "branch-ws-")));
  const dataDir = dirs?.dataDir ?? realpathSync.native(mkdtempSync(join(tmpdir(), "branch-")));
  const events: { id: string; event: AgentEvent }[] = [];
  const requests: ChatRequest[] = [];
  const host = createHost({
    config: () => ({ apiKey: "unused", baseURL: "http://127.0.0.1:1", model: "fake", contextTokens: 100_000, thinking: "disabled", dataDir }),
    emit: (id, { event }) => { events.push({ id, event }); },
    client: {
      async chat(request) {
        requests.push(structuredClone({ ...request, signal: undefined, onDelta: undefined, onRestart: undefined }) as unknown as ChatRequest);
        const message = await answer(request);
        return { message: { role: "assistant", content: null, ...message }, finishReason: message.tool_calls ? "tool_calls" : "stop", usage: { promptTokens: 90, completionTokens: 10, totalTokens: 100 } } as ChatResponse;
      },
    },
  });
  closing.push(host.close);
  host.allow(root);
  const { id } = await host.createSession(root);
  const branches = () => [...new Map(events.flatMap(({ event }) => event.type === "branch" ? [[event.branch.id, event.branch] as const] : [])).values()];
  return { root, dataDir, host, id, events, requests, branches };
}
const last = (request: ChatRequest) => request.messages.at(-1)!;

test("几个小助手同时干活，报告交回主线；它们只能读，隐私照样遮住", async () => {
  let working = 0;
  let most = 0;
  const t = await setup(async request => {
    if (!isHelper(request)) {
      return last(request).role === "tool" ? { content: "汇总好了" } : tool("delegate", { tasks: [{ title: "看甲", prompt: "读 a.txt，联系 " + /\[\[phone[^\]]+\]\]/.exec(first(request))![0] }, { title: "看乙", prompt: "改 b.txt" }] });
    }
    most = Math.max(most, ++working);
    await new Promise(done => setTimeout(done, 30));
    working--;
    if (last(request).role === "tool") return { content: "报告：" + last(request).content };
    return first(request).includes("a.txt") ? tool("read_file", { path: "a.txt" }) : tool("edit_file", { path: "b.txt", old_string: "", new_string: "x" });
  });
  writeFileSync(join(t.root, "a.txt"), "甲的电话 " + phone);
  await t.host.send(t.id, "分头看看，电话 " + phone);
  expect(most).toBe(2);
  expect(t.branches()).toMatchObject([{ title: "看甲", status: "done", steps: 1, tokens: 200, callId: "c1" }, { title: "看乙", status: "done" }]);
  expect(existsSync(join(t.root, "b.txt"))).toBe(false);
  const helper = t.requests.find(isHelper)!;
  expect(helper.tools!.map(item => item.function.name).toSorted()).toEqual(["list_files", "read_document", "read_file", "search", "use_skill"]);
  // 占位符在主线和分支里指同一个号码。
  const report = t.requests.findLast(request => !isHelper(request))!.messages.at(-1)!.content!;
  expect(report).toMatch(/## 看甲\nFinished\.\n报告：[\s\S]*\[\[phone:1:[\s\S]*## 看乙\nFinished\.\n报告：Unknown tool/);
  expect(JSON.stringify(t.requests)).not.toContain(phone);
  expect(JSON.stringify(t.events)).not.toContain(phone);

  // 过程能看：开着时和重开以后一样，普通任务列表里没有它们。
  const [one] = t.branches();
  const kinds = (events: { event: AgentEvent }[]) => events.map(({ event }) => event.type);
  const live = await t.host.loadBranch(t.id, one!.id);
  expect(kinds(live)).toEqual(["user", "tool_started", "tool_decided", "tool_finished", "reply", "turn_finished"]);
  const again = await setup(() => ({ content: "" }), t);
  expect(kinds(await again.host.loadBranch(t.id, one!.id))).toEqual(kinds(live));
  const stored = await again.host.loadSession(t.id);
  expect(stored.filter(({ event }) => event.type === "branch")).toMatchObject([{ event: { callId: "c1", turnId: "t1", branch: { title: "看甲" } } }, { event: { branch: { title: "看乙" } } }]);
  expect((await again.host.listSessions()).map(session => session.id).toSorted()).toEqual([t.id, again.id].toSorted());
  // 应用中途退出时还在跑的，重开后显示为停下。
  branchStore(t.dataDir, t.id).put({ ...one!, status: "running", doing: "search" });
  const cut = (await again.host.loadSession(t.id)).find(({ event }) => event.type === "branch")!.event;
  expect(cut).toMatchObject({ branch: { title: "看甲", status: "stopped" } });
  await expect(again.host.loadBranch(t.id, "1700000000000-000000000000")).rejects.toThrow("找不到这个分支");
  // 删除会话时一起带走。
  expect((await again.host.release(t.id)).some(path => path.endsWith("branches/" + t.id))).toBe(true);
});

test("能单独停一个，别的接着干；停整轮时全停", async () => {
  const hang = (request: ChatRequest) => new Promise<Reply>((_, fail) => { request.signal.addEventListener("abort", () => fail(new LLMError("aborted", "停"))); });
  const t = await setup(request => {
    if (!isHelper(request)) return last(request).role === "tool" ? { content: "好" } : tool("delegate", { tasks: [{ title: "慢", prompt: "慢" }, { title: "快", prompt: "快" }] });
    return first(request) === "快" ? { content: "快的报告" } : hang(request);
  });
  const turn = t.host.send(t.id, "去吧");
  const until = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i++) await new Promise(done => setTimeout(done, 10)); };
  await until(() => t.branches().some(branch => branch.status === "done"));
  await t.host.stopBranch(t.id, t.branches().find(branch => branch.title === "慢")!.id);
  await turn;
  expect(t.branches().map(branch => branch.status).toSorted()).toEqual(["done", "stopped"]);
  expect(t.requests.at(-1)!.messages.at(-1)!.content).toMatch(/## 慢\nStopped by the user[\s\S]*## 快\nFinished/);
  t.events.length = 0;
  const second = t.host.send(t.id, "再来");
  await until(() => t.branches().filter(branch => branch.status === "running").length > 0);
  await t.host.cancel(t.id);
  await second;
  expect(t.branches().find(branch => branch.title === "慢")!.status).toBe("stopped");
  expect(t.events.findLast(({ event }) => event.type === "turn_finished")!.event).toMatchObject({ status: "aborted" });
});

test("步数用完也要交报告", async () => {
  let looks = 0;
  const t = await setup(request => {
    if (!isHelper(request)) return last(request).role === "tool" ? { content: "好" } : tool("delegate", { tasks: [{ title: "查不完", prompt: "一直查" }] });
    return request.tools!.length ? (looks++, tool("list_files", { pattern: "*" + looks })) : { content: "先交这些" };
  });
  await t.host.send(t.id, "去");
  expect(looks).toBe(12);
  expect(t.branches()).toMatchObject([{ status: "done", steps: 12 }]);
  expect(t.requests.at(-1)!.messages.at(-1)!.content).toBe("## 查不完\nFinished.\n先交这些");
});

test("只留下查看用的工具和外部连接，原样交给审批", async () => {
  const outside: Tool = { name: "mcp__web__find", description: "", risk: "external", schema: { safeParse: (data: unknown) => ({ success: true, data }) } as never, parameters: {}, execute: async () => ({ content: "" }) };
  const kept = readOnly(registry([...coreTools, outside]));
  expect(kept.specs.map(spec => spec.function.name)).toEqual(["read_file", "search", "list_files", "mcp__web__find"]);
  expect(kept.get("shell")).toBeUndefined();
  expect(kept.get("mcp__web__find")).toBe(outside);
});

test("关掉开关就没有这个工具", async () => {
  const t = await setup(() => ({ content: "好" }));
  await t.host.send(t.id, "一");
  expect(t.requests[0]!.tools!.map(item => item.function.name)).toContain("delegate");
  pluginState(t.dataDir).set("agents", false);
  const { id } = await t.host.createSession(t.root);
  await t.host.send(id, "二");
  expect(t.requests[1]!.tools!.map(item => item.function.name)).not.toContain("delegate");
});
