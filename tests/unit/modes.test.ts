import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { createHost } from "../../desktop/main/host.ts";
import { calls } from "../../desktop/main/ipc.ts";
import type { AgentEvent, Modes } from "../../desktop/renderer/src/bridge/types.ts";
import { APPROVE_PLAN, goalRound, MAX_ROUNDS, planned, unmarked } from "../../src/agent/modes.ts";
import { LLMError } from "../../src/llm/types.ts";
import type { ChatRequest, ChatResponse } from "../../src/llm/types.ts";

const phone = "13800138000";
const tool = (name: string, args: object) => ({ tool_calls: [{ id: name + Math.random(), type: "function" as const, function: { name, arguments: JSON.stringify(args) } }] });
type Step = (request: ChatRequest) => Partial<ChatResponse["message"]> | Promise<Partial<ChatResponse["message"]>>;
const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

async function setup(steps: Step[], dirs?: { root: string; dataDir: string }) {
  const root = dirs?.root ?? realpathSync.native(mkdtempSync(join(tmpdir(), "modes-ws-")));
  const dataDir = dirs?.dataDir ?? realpathSync.native(mkdtempSync(join(tmpdir(), "modes-")));
  const events: AgentEvent[] = [];
  const requests: ChatRequest[] = [];
  let onQuestion = (_: Extract<AgentEvent, { type: "question_requested" }>): string => "";
  const host = createHost({
    access: () => "auto",
    config: () => ({ apiKey: "unused", baseURL: "http://127.0.0.1:1", model: "fake", contextTokens: 100_000, thinking: "disabled", dataDir }),
    emit(id, { event }) {
      events.push(event);
      if (event.type === "question_requested") void host.answerQuestion(id, event.callId, onQuestion(event));
    },
    client: {
      async chat(request) {
        requests.push(structuredClone({ ...request, signal: undefined, onDelta: undefined, onRestart: undefined }) as unknown as ChatRequest);
        const step = steps.shift();
        if (!step) throw new Error("没有更多回答");
        const message = await step(request);
        return { message: { role: "assistant", content: null, ...message }, finishReason: message.tool_calls ? "tool_calls" : "stop" } as ChatResponse;
      },
    },
  });
  closing.push(host.close);
  host.allow(root);
  const modes = () => events.findLast(event => event.type === "modes")?.modes as Modes | undefined;
  const results = () => requests.at(-1)!.messages.filter(message => message.role === "tool").map(message => message.content);
  return { root, dataDir, host, events, requests, modes, results, answer: (use: typeof onQuestion) => { onQuestion = use; } };
}

test("加给模型的说明能原样拆掉", () => {
  expect(unmarked(planned("你好\n[Plan mode]"))).toEqual({ text: "你好\n[Plan mode]", plan: true });
  expect(unmarked(goalRound({ text: "a\n[/Goal round]", status: "active", round: 1, max: 25 }, 2))).toEqual({ text: "", goal: { round: 2, max: 25 } });
  expect(unmarked("[Goal round 1/2] 我自己写的")).toEqual({ text: "[Goal round 1/2] 我自己写的" });
});

describe("目标", () => {
  test("一轮轮自己推进，完成就停；目标里的号码不给模型", async () => {
    const t = await setup([
      () => ({ content: "做了一半" }), () => tool("update_goal", { status: "complete", note: "测试通过" }), () => ({ content: "全部完成" }), () => ({ content: "不客气" }),
    ]);
    const { id } = await t.host.createSession(t.root);
    await t.host.setMode(id, { goal: "set", text: "修好测试，打给 " + phone });
    expect(t.modes()?.goal).toMatchObject({ status: "done", round: 2, note: "测试通过" });
    expect(t.events.filter(event => event.type === "user")).toMatchObject([{ content: "", trigger: { kind: "goal", round: 1, max: MAX_ROUNDS } }, { trigger: { round: 2 } }]);
    expect(t.requests[0]!.messages.at(-1)!.content).toMatch(/^\[Goal round 1\/25\][\s\S]*\[\[phone:1:/);
    expect(JSON.stringify(t.requests)).not.toContain(phone);
    // 完成以后，普通消息不会再触发下一轮。
    await t.host.send(id, "谢谢");
    expect(t.requests).toHaveLength(4);
    expect((await t.host.listSessions())[0]!.title).toContain("修好测试");
  });

  test("停下、出错就暂停，继续后接着原来的轮数；重开应用不会自己跑", async () => {
    let started = () => {};
    const running = new Promise<void>(done => { started = done; });
    const t = await setup([() => ({ content: "一" }), ({ signal }) => { started(); return new Promise((_, fail) => { signal.addEventListener("abort", () => fail(new LLMError("aborted", "停"))); }); }, () => { throw new Error("断网"); }]);
    const { id } = await t.host.createSession(t.root);
    const work = t.host.setMode(id, { goal: "set", text: "长任务" });
    await running;
    await t.host.setMode(id, { goal: "pause" });
    await work;
    expect(t.modes()!.goal).toMatchObject({ status: "paused", round: 2 });
    await t.host.setMode(id, { goal: "resume" });
    expect(t.modes()!.goal).toMatchObject({ status: "paused", round: 3 });
    const again = await setup([], t);
    const stored = await again.host.loadSession(id);
    expect(stored.at(-1)!.event).toMatchObject({ type: "modes", modes: { goal: { status: "paused", round: 3 } } });
    expect(again.requests).toEqual([]);
    await again.host.setMode(id, { goal: "clear" });
    expect(again.modes()).toEqual({ goal: undefined });
    await expect(again.host.setMode(id, { goal: "resume" })).rejects.toThrow("没有进行中的目标");
  });

  test("同一个障碍连着三轮才能放弃；次数用完也会停", async () => {
    const blocked = () => tool("update_goal", { status: "blocked", note: "没有权限" });
    const t = await setup([blocked, () => ({ content: "再试" }), blocked, () => ({ content: "再试" }), blocked, () => ({ content: "需要你开权限" })]);
    const { id } = await t.host.createSession(t.root);
    await t.host.setMode(id, { goal: "set", text: "部署" });
    expect(t.modes()!.goal).toMatchObject({ status: "blocked", round: 3, note: "没有权限" });
    const endless = await setup(Array.from({ length: 60 }, () => () => ({ content: "还没好" })));
    const { id: other } = await endless.host.createSession(endless.root);
    await endless.host.setMode(other, { goal: "set", text: "做不完的事" });
    expect(endless.modes()!.goal).toMatchObject({ status: "blocked", round: MAX_ROUNDS });
    expect(endless.requests).toHaveLength(MAX_ROUNDS);
  });
});

describe("计划模式", () => {
  test("“自动”时也不能改文件和跑命令；计划批准后才能动手", async () => {
    const edit = () => tool("edit_file", { path: "a.txt", old_string: "", new_string: "hi" });
    const t = await setup([
      edit, () => tool("shell", { command: "touch b.txt" }), () => tool("exit_plan_mode", { plan: "没有标题" }), () => tool("exit_plan_mode", { plan: "# 计划\n1. 建 a.txt" }),
      () => tool("exit_plan_mode", { plan: "# 计划二\n1. 建 a.txt" }), edit, () => ({ content: "做完了" }), () => ({ content: "好" }),
    ]);
    const asked: string[] = [];
    t.answer(event => { asked.push(event.plan!); return asked.length === 1 ? "加上测试" : APPROVE_PLAN; });
    const { id } = await t.host.createSession(t.root);
    await t.host.setMode(id, { plan: true });
    await t.host.send(id, "建个文件");
    expect(asked).toEqual(["# 计划\n1. 建 a.txt", "# 计划二\n1. 建 a.txt"]);
    const results = t.results();
    expect(results[0]).toContain("Plan mode is on");
    expect(results[1]).toContain("Plan mode is on");
    expect(results[2]).toContain("# heading");
    expect(results[3]).toBe("Keep planning. The user says: 加上测试");
    expect(results[4]).toContain("Approved");
    expect(readFileSync(join(t.root, "a.txt"), "utf8")).toBe("hi");
    expect(existsSync(join(t.root, "b.txt"))).toBe(false);
    expect(t.modes()).toEqual({ plan: undefined });
    expect(t.events.find(event => event.type === "user")).toMatchObject({ content: "建个文件", plan: true });
    await t.host.send(id, "再来");
    expect(t.requests.at(-1)!.messages.at(-1)!.content).toBe("再来");
  });
});

test("导出的 ZIP 里只有遮过的内容，参数检查拦下奇怪的输入", async () => {
  const t = await setup([() => tool("list_files", {}), () => ({ content: "记下了" })]);
  const { id } = await t.host.createSession(t.root);
  await t.host.setMode(id, { plan: true });
  await t.host.send(id, "电话 " + phone + "\n第二行");
  const zip = join(t.dataDir, "out.zip");
  await t.host.export(id, zip);
  const text = execFileSync("/usr/bin/unzip", ["-p", zip], { encoding: "utf8" });
  expect(execFileSync("/usr/bin/unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n")).toEqual(["conversation.md", "session.jsonl", "privacy.jsonl"]);
  expect(text).toMatch(/^# .*\n\n> 电话 \[\[phone:1:\w+\]\]\n> 第二行\n\n- `list_files`\n\n记下了\n/);
  expect(text).not.toContain(phone);
  for (const bad of [{ goal: "set" }, { goal: "set", text: " " }, { goal: "drop" }, { plan: 1 }, { plan: true, goal: "clear" }]) expect(calls.setMode.safeParse(["1700000000000-000000000000", bad]).success).toBe(false);
  writeFileSync(join(t.dataDir, "session-modes.json"), "{坏");
  expect((await t.host.loadSession(id)).length).toBeGreaterThan(0);
});
