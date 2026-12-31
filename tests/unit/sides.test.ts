import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { createHost } from "../../desktop/main/host.ts";
import { pasteable } from "../../desktop/main/terminal-text.ts";
import type { AgentEvent, Branch } from "../../desktop/renderer/src/bridge/types.ts";
import { branchDir, branchStore, settled } from "../../src/agent/branches.ts";
import type { ChatRequest, ChatResponse, Message } from "../../src/llm/types.ts";

type Reply = Partial<ChatResponse["message"]>;
const phone = "13800138000";
const closing: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closing.splice(0)) await close(); });
const until = async (check: () => boolean) => { for (let i = 0; i < 300 && !check(); i++) await new Promise(done => setTimeout(done, 10)); if (!check()) throw Error("等不到"); };

async function setup(answer: (request: ChatRequest) => Reply | Promise<Reply>, dirs?: { root: string; dataDir: string }) {
  const root = dirs?.root ?? realpathSync.native(mkdtempSync(join(tmpdir(), "side-ws-")));
  const dataDir = dirs?.dataDir ?? realpathSync.native(mkdtempSync(join(tmpdir(), "side-")));
  const events: { id: string; event: AgentEvent }[] = [];
  const requests: ChatRequest[] = [];
  const settings: { thinking: "enabled" | "disabled" } = { thinking: "disabled" };
  const host = createHost({
    config: () => ({ apiKey: "unused", baseURL: "http://127.0.0.1:1", model: "fake", contextTokens: 100_000, ...settings, dataDir }),
    emit: (id, { event }) => { events.push({ id, event }); },
    client: { async chat(request) {
      requests.push(structuredClone({ messages: request.messages, tools: request.tools, thinking: request.thinking }) as unknown as ChatRequest);
      const message = await answer(request);
      return { message: { role: "assistant", content: null, ...message }, finishReason: message.tool_calls ? "tool_calls" : "stop", usage: { promptTokens: 90, completionTokens: 10, totalTokens: 100 } } as ChatResponse;
    } },
  });
  closing.push(host.close);
  host.allow(root);
  const { id } = await host.createSession(root);
  const sides = () => [...new Map(events.flatMap(({ event }) => event.type === "side" ? [[event.branch.id, event.branch] as const] : [])).values()] as Branch[];
  return { root, dataDir, settings, host, id, events, requests, sides };
}
const words = (messages: Message[]) => messages.filter(message => message.role !== "system").map(message => message.content);

test("支线知道主线聊过什么，能接着问，主线里不留痕迹，重开后还在", async () => {
  const t = await setup(request => ({ content: "答：" + request.messages.at(-1)!.content }));
  await t.host.send(t.id, "电话是 " + phone);
  const side = await t.host.askSide(t.id, null, "> 电话\n\n为什么问这个");
  await until(() => t.sides()[0]?.status === "done");
  expect(t.sides()).toMatchObject([{ id: side, title: "为什么问这个", kind: "side" }]);
  const [, first] = t.requests;
  expect(words(first!.messages)).toEqual([expect.stringMatching(/^电话是 \[\[phone:1/), expect.stringMatching(/^答：电话是/), "> 电话\n\n为什么问这个"]);
  expect(first!.tools!.map(item => item.function.name)).not.toContain("shell");
  await t.host.askSide(t.id, side, "还有呢");
  await until(() => t.requests.length === 3 && t.sides()[0]!.status === "done");
  expect(words(t.requests[2]!.messages).slice(2)).toEqual(["> 电话\n\n为什么问这个", "答：> 电话\n\n为什么问这个", "还有呢"]);
  await t.host.send(t.id, "继续主线");
  expect(words(t.requests[3]!.messages)).toHaveLength(3);
  expect(JSON.stringify([t.requests, t.events])).not.toContain(phone);

  const shape = (events: { event: AgentEvent }[]) => events.map(({ event }) => [event.turnId, event.type]);
  const live = await t.host.loadBranch(t.id, side);
  expect(shape(live)).toEqual([["t1", "user"], ["t1", "reply"], ["t1", "turn_finished"], ["t2", "user"], ["t2", "reply"], ["t2", "turn_finished"]]);
  const again = await setup(request => ({ content: "再答：" + request.messages.at(-1)!.content }), t);
  expect((await again.host.loadSession(t.id)).filter(({ event }) => event.type === "side")).toHaveLength(1);
  expect(shape(await again.host.loadBranch(t.id, side)).filter(([, type]) => type !== "turn_finished")).toEqual(shape(live).filter(([, type]) => type !== "turn_finished"));
  await again.host.askSide(t.id, side, "第三问");
  await until(() => again.sides()[0]?.status === "done");
  expect(words(again.requests[0]!.messages)).toHaveLength(4 + 4 + 1);
});

test("主线还在忙时也能问支线，停主线不影响支线的记录", async () => {
  let release = () => {};
  const gate = new Promise<void>(done => { release = done; });
  const t = await setup(async request => {
    if (request.messages.at(-1)!.content === "慢慢做") await gate;
    return { content: "好" };
  });
  const turn = t.host.send(t.id, "慢慢做");
  await until(() => t.requests.length === 1);
  await t.host.askSide(t.id, null, "在做什么");
  await until(() => t.sides()[0]?.status === "done");
  expect(words(t.requests[1]!.messages)).toEqual(["慢慢做", "在做什么"]);
  release();
  await turn;
});

test("支线用刚改过的设置，应用中途退出的支线不会一直显示在进行，删除会话后不留文件", async () => {
  const t = await setup(async request => {
    if (request.messages.at(-1)!.content === "慢") await new Promise((_, fail) => request.signal.addEventListener("abort", () => fail(Error("停"))));
    return { content: "好" };
  });
  await t.host.send(t.id, "开始");
  t.settings.thinking = "enabled";
  await t.host.askSide(t.id, null, "快");
  await until(() => t.sides()[0]?.status === "done");
  expect(t.requests.map(request => request.thinking)).toEqual(["disabled", "enabled"]);

  const store = branchStore(t.dataDir, t.id);
  store.put({ ...t.sides()[0]!, id: "cut-off", status: "running" });
  expect((await t.host.loadSession(t.id)).flatMap(({ event }) => event.type === "side" ? [event.branch.status] : [])).toEqual(["done", "stopped"]);

  await t.host.askSide(t.id, null, "慢");
  await until(() => t.requests.length === 3);
  const files = await t.host.release(t.id);
  expect(files).toContain(branchDir(t.dataDir, t.id));
  for (const file of files) rmSync(file, { recursive: true });
  await new Promise(done => setTimeout(done, 50));
  expect(files.filter(existsSync)).toEqual([]);
});

test("没做完的工具调用不带进支线", () => {
  const call = (id: string): Message => ({ role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name: "x", arguments: "{}" } }] });
  const user: Message = { role: "user", content: "a" };
  const done: Message[] = [{ role: "system", content: "s" }, user, call("1"), { role: "tool", tool_call_id: "1", content: "r" }];
  expect(settled(done)).toEqual(done.slice(1));
  expect(settled([...done, call("2")])).toEqual(done.slice(1));
  expect(settled([{ role: "system", content: "s" }])).toEqual([]);
});

test("排队的消息一条条发，停下以后剩的等用户", async () => {
  const t = await setup(async request => {
    const text = request.messages.at(-1)!.content!;
    if (text === "一") await new Promise(done => setTimeout(done, 60));
    if (text === "三") await new Promise((_, fail) => request.signal.addEventListener("abort", () => fail(Error("停"))));
    return { content: "好" };
  });
  const turn = t.host.send(t.id, "一");
  await until(() => t.requests.length === 1);
  await t.host.queueMessages(t.id, ["二", "三", "四", "五"], true);
  await until(() => t.requests.length === 3);
  expect(t.requests.map(request => request.messages.at(-1)!.content)).toEqual(["一", "二", "三"]);
  await t.host.cancel(t.id);
  await turn;
  const left = () => t.events.findLast(({ event }) => event.type === "queue")!.event;
  expect(left()).toMatchObject({ items: ["四", "五"] });
  expect((await t.host.loadSession(t.id)).some(({ event }) => event.type === "queue")).toBe(true);
  // 只是删掉一条，剩下的不能自己发出去。
  await t.host.queueMessages(t.id, ["四"], false);
  expect(left()).toMatchObject({ items: ["四"] });
  expect(t.requests).toHaveLength(3);
  await t.host.queueMessages(t.id, ["四"], true);
  expect(left()).toMatchObject({ items: [] });
  expect(t.requests.at(-1)!.messages.at(-1)!.content).toBe("四");
});

test("运行代码：结果是真的，只能动项目，能停", async () => {
  const t = await setup(() => ({ content: "好" }));
  writeFileSync(join(t.root, "a.txt"), "电话 " + phone);
  expect(await t.host.runCode(t.id, "python", "print(open('a.txt').read())")).toMatchObject({ output: "电话 " + phone, ok: true });
  expect(await t.host.runCode(t.id, "bash", "echo hi; exit 3")).toMatchObject({ output: "Exit code 3\nhi", ok: false });
  expect((await t.host.runCode(t.id, "bash", "echo x > ~/side-test-outside")).ok).toBe(false);
  const running = t.host.runCode(t.id, "javascript", "setInterval(() => {}, 1000)");
  await expect(t.host.runCode(t.id, "bash", "echo 1")).rejects.toThrow("还在运行");
  await t.host.stopCode(t.id);
  expect(await running).toMatchObject({ ok: false, output: expect.stringContaining("Cancelled") });
});

test("放进终端的文字不能自己按回车，也不藏东西", () => {
  expect(pasteable("echo 1\r\necho 2\n\n")).toBe("echo 1\necho 2");
  expect(pasteable("ls\x1b[201~\rrm -rf x\r")).toBe("ls[201~rm -rf x");
  expect(pasteable("a\u202eb\u200bc\u0007\u0085d")).toBe("abcd");
  expect(pasteable("echo 你好 👩‍💻\tx")).toContain("你好");
});

test("关掉提问就停下这一轮，agent 不会自己接着做", async () => {
  const t = await setup(() => ({ tool_calls: [{ id: "q", type: "function", function: { name: "ask_user", arguments: JSON.stringify({ question: "做什么？", options: ["甲", "乙"] }) } }] }));
  const turn = t.host.send(t.id, "/openspec");
  await until(() => t.events.some(({ event }) => event.type === "question_requested"));
  await t.host.cancel(t.id);
  await turn;
  expect(t.requests).toHaveLength(1);
  expect(t.events.at(-1)!.event).toMatchObject({ type: "turn_finished", status: "aborted" });
});

test("长期要求每次都带上，支线也听，里面的号码照样遮住", async () => {
  const t = await setup(() => ({ content: "好" }));
  await t.host.send(t.id, "一");
  Object.assign(t.settings, { instructions: "回答先说结论，有事打 " + phone });
  await t.host.send(t.id, "二");
  await t.host.askSide(t.id, null, "三");
  await until(() => t.sides()[0]?.status === "done");
  const wishes = t.requests.map(({ messages }) => messages.filter(message => message.role === "system" && message.content!.includes("回答先说结论")).length);
  expect(wishes).toEqual([0, 1, 1]);
  expect(JSON.stringify(t.requests)).not.toContain(phone);
});
