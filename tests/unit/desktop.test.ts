import { DEFAULTS } from "../../desktop/renderer/src/lib/prefs.ts";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { createHost } from "../../desktop/main/host.ts";
import { calls } from "../../desktop/main/ipc.ts";
import { settingsStore } from "../../desktop/main/settings.ts";
import { loadShellEnv } from "../../desktop/main/shell-env.ts";
import type { AgentEvent, StoredEvent } from "../../desktop/renderer/src/bridge/types.ts";
import { preapproved } from "../../src/security/approval.ts";
import type { Access } from "../../src/security/approval.ts";
import type { ChatRequest, ChatResponse } from "../../src/llm/types.ts";

type Step = (request: ChatRequest) => Partial<ChatResponse["message"]> | Promise<Partial<ChatResponse["message"]>>;

const phone = "13800138000";
const tool = (name: string, args: object, id = name) =>
  ({ tool_calls: [{ id, type: "function" as const, function: { name, arguments: JSON.stringify(args) } }] });

const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

function setup(steps: Step[], dirs?: { root: string; dataDir: string }, access?: () => Access) {
  const root = dirs?.root ?? realpathSync.native(mkdtempSync(join(tmpdir(), "desk-ws-")));
  const dataDir = dirs?.dataDir ?? mkdtempSync(join(tmpdir(), "desk-data-"));
  const events: StoredEvent[] = [];
  const requests: ChatRequest[] = [];
  const waiting: { match(event: AgentEvent): boolean; done(event: never): void }[] = [];
  const host = createHost({
    ...(access && { access }),
    config: () => ({ apiKey: "unused", baseURL: "http://127.0.0.1:1", model: "fake", contextTokens: 100_000, thinking: "disabled", dataDir }),
    emit(_, stored) {
      events.push(stored);
      for (const item of [...waiting]) {
        if (!item.match(stored.event)) continue;
        waiting.splice(waiting.indexOf(item), 1);
        item.done(stored.event as never);
      }
    },
    client: {
      async chat(request) {
        requests.push(structuredClone({ ...request, signal: undefined, onDelta: undefined, onRestart: undefined }) as unknown as ChatRequest);
        const message = await steps.shift()!(request);
        return { message: { role: "assistant", content: null, ...message }, finishReason: message.tool_calls ? "tool_calls" : "stop" } as ChatResponse;
      },
    },
  });
  closing.push(host.close);
  const next = <T extends AgentEvent["type"]>(type: T) => new Promise<Extract<AgentEvent, { type: T }>>(done => {
    waiting.push({ match: event => event.type === type, done });
  });
  const types = () => events.map(e => e.event.type);
  const of = <T extends AgentEvent["type"]>(type: T) => events.flatMap(({ event }) => event.type === type ? [event as Extract<AgentEvent, { type: T }>] : []);
  return { root, dataDir, host, events, requests, next, types, of };
}

describe("桌面版会话", () => {
  test("真实号码只出现在待批准的内容里，不进事件记录、存档和模型请求", async () => {
    const t = setup([
      () => tool("read_file", { path: "a.txt" }),
      request => {
        const masked = /\[\[phone:1:\w+\]\]/.exec(request.messages.at(-1)!.content!)![0];
        return tool("edit_file", { path: "a.txt", old_string: masked, new_string: masked + " ok" });
      },
      () => ({ content: "改好了" }),
    ]);
    writeFileSync(join(t.root, "a.txt"), "电话 " + phone);
    t.host.allow(t.root);
    const { id } = await t.host.createSession(t.root);
    const asked = t.next("approval_requested");
    const turn = t.host.send(id, "改一下，打 " + phone);
    const { action, callId } = await asked;
    expect(action).toMatchObject({ kind: "edit", oldText: phone, startLine: 1 });
    await t.host.resolveApproval(id, callId, true);
    await turn;
    expect(readFileSync(join(t.root, "a.txt"), "utf8")).toBe("电话 " + phone + " ok");
    expect(t.of("turn_finished")).toMatchObject([{ status: "done", edits: 1 }]);
    expect(JSON.stringify(await t.host.loadSession(id))).not.toContain(phone);
    expect(JSON.stringify(t.requests)).not.toContain(phone);
    for (const dir of ["sessions", "audit"]) {
      for (const file of readdirSync(join(t.dataDir, dir))) expect(readFileSync(join(t.dataDir, dir, file), "utf8")).not.toContain(phone);
    }
    expect((await t.host.listSessions())[0]!.title).toMatch(/^改一下，打 \[\[phone:1:\w+\]\]$/);

    await t.host.undo(id);
    expect(readFileSync(join(t.root, "a.txt"), "utf8")).toBe("电话 " + phone);
    expect(t.of("undone")[0]!.files).toEqual([{ path: "a.txt", ok: true }]);
  });

  test("重新打开后看到的内容和当时一样，还能接着聊", async () => {
    const t = setup([() => tool("list_files", {}), () => ({ content: "第一轮" })]);
    t.host.allow(t.root);
    const { id } = await t.host.createSession(t.root);
    await t.host.send(id, "你好");
    const shape = (events: StoredEvent[]) => events.flatMap(({ event }) => event.type === "redacted" ? [] : [event.type + ":" + event.turnId]);
    const before = shape(await t.host.loadSession(id));

    const again = setup([() => ({ content: "第二轮" })], t);
    expect(shape(await again.host.loadSession(id))).toEqual(before);
    await again.host.send(id, "继续");
    expect(again.of("user")).toMatchObject([{ turnId: "t2", content: "继续" }]);
    expect(shape(await again.host.loadSession(id))).toEqual([...before, "user:t2", "reply:t2", "turn_finished:t2"]);
    expect(JSON.stringify(again.requests[0]!.messages)).toContain("第一轮");
  });

  test("拒绝带理由；记住的命令不再问；联网命令每次都问", async () => {
    const run = (network?: boolean) => () => tool("shell", { command: "echo hi", ...(network && { network }) });
    const t = setup([run(), run(), run(), run(true), run(true), () => ({ content: "完" })]);
    t.host.allow(t.root);
    const { id } = await t.host.createSession(t.root);
    let asked = t.next("approval_requested");
    const turn = t.host.send(id, "跑");
    await t.host.resolveApproval(id, (await asked).callId, false, "先别跑");
    asked = t.next("approval_requested");
    let request = await asked;
    expect(request.action).toMatchObject({ network: false, canRemember: true });
    asked = t.next("approval_requested");
    await t.host.resolveApproval(id, request.callId, true, undefined, true);
    for (const last of [false, true]) {
      request = await asked;
      expect(request.action).toMatchObject({ network: true, canRemember: false });
      if (!last) asked = t.next("approval_requested");
      await t.host.resolveApproval(id, request.callId, false, undefined, true);
    }
    await turn;
    expect(t.of("tool_decided").map(e => [e.decision, e.reason])).toEqual([
      ["user_denied", "先别跑"], ["user_approved", undefined], ["user_approved", undefined], ["user_denied", undefined], ["user_denied", undefined],
    ]);
    await expect(t.host.resolveApproval(id, request.callId, true)).rejects.toThrow("失效");
  });

  test("等批准时取消：不执行，不显示成被拦截", async () => {
    const t = setup([() => tool("shell", { command: "touch x" })]);
    t.host.allow(t.root);
    const { id } = await t.host.createSession(t.root);
    const asked = t.next("approval_requested");
    const turn = t.host.send(id, "跑");
    await asked;
    await t.host.cancel(id);
    await turn;
    expect(t.types()).not.toContain("tool_decided");
    expect(t.of("turn_finished")[0]!.status).toBe("aborted");
    expect(readdirSync(t.root)).toEqual([]);
  });

  test("参数不对算出错，越界路径才算被拦截", async () => {
    const t = setup([() => tool("read_file", { nope: 1 }), () => tool("read_file", { path: "/etc/hosts" }), () => ({ content: "完" })]);
    t.host.allow(t.root);
    const { id } = await t.host.createSession(t.root);
    await t.host.send(id, "读");
    expect(t.of("tool_finished")).toMatchObject([{ isError: true, content: expect.stringMatching(/^Invalid arguments\. \w+: /) }]);
    expect(t.of("tool_decided")).toMatchObject([{ decision: "deny", reason: "path is outside the workspace or protected" }]);
  });

  test("流式文字、提问和切换会话", async () => {
    const t = setup([
      async ({ onDelta }) => {
        onDelta?.({ content: "先看" });
        await new Promise(done => setTimeout(done, 80));
        onDelta?.({ content: "一下" });
        return { content: "先看一下", ...tool("ask_user", { question: "用哪个？", options: ["甲", "乙"] }) };
      },
      () => ({ content: "好" }),
    ]);
    t.host.allow(t.root);
    const { id } = await t.host.createSession(t.root);
    const asked = t.next("question_requested");
    const turn = t.host.send(id, "做");
    const question = await asked;
    expect(question).toMatchObject({ question: "用哪个？", options: ["甲", "乙"] });
    expect(t.of("reply_partial")[0]!.content).toBe("先看");
    expect((await t.host.loadSession(id)).at(-1)!.event).toEqual(question);
    await expect(t.host.send(id, "插队")).rejects.toThrow("还没有结束");
    await t.host.answerQuestion(id, question.callId, "乙");
    await turn;
    expect(t.of("tool_finished")[0]!.content).toBe("乙");
    expect((await t.host.loadSession(id)).some(e => e.event.type === "reply_partial" || e.event.type === "question_requested")).toBe(false);
  });

  test("项目内自动：改文件和离线命令不问，联网和提醒仍问；收紧后立刻生效", async () => {
    let mode: Access = "auto";
    const t = setup([
      () => tool("edit_file", { path: "b.txt", old_string: "", new_string: "一" }),
      () => tool("shell", { command: "cat b.txt" }),
      () => tool("edit_file", { path: "../out.txt", old_string: "", new_string: "x" }),
      () => tool("shell", { command: "true", network: true }),
      () => tool("set_reminder", { text: "交周报", in_minutes: 5 }),
      () => tool("shell", { command: "echo 2" }),
      () => ({ content: "好了" }),
    ], undefined, () => mode);
    t.host.allow(t.root);
    const { id } = await t.host.createSession(t.root);
    let asked = t.next("approval_requested");
    const turn = t.host.send(id, "开始");
    let request = await asked;
    expect(request.action).toMatchObject({ kind: "shell", network: true });
    expect(readFileSync(join(t.root, "b.txt"), "utf8")).toBe("一");
    expect(t.of("tool_decided").map(e => e.decision)).toEqual(["allow", "allow", "deny"]);
    asked = t.next("approval_requested");
    await t.host.resolveApproval(id, request.callId, false);
    request = await asked;
    expect(request.action).toMatchObject({ kind: "tool", name: "set_reminder" });
    mode = "ask";
    asked = t.next("approval_requested");
    await t.host.resolveApproval(id, request.callId, false);
    request = await asked;
    expect(request.action).toMatchObject({ kind: "shell", command: "echo 2" });
    await t.host.resolveApproval(id, request.callId, true);
    await turn;
  });

  test("全部自动：都不问，但越界路径和受保护文件仍被拦下", async () => {
    const t = setup([
      () => tool("set_reminder", { text: "交周报", in_minutes: 5 }),
      () => tool("shell", { command: "echo ok; echo x > ../out.txt", network: true }),
      () => tool("edit_file", { path: "../out.txt", old_string: "", new_string: "x" }),
      () => tool("edit_file", { path: ".env", old_string: "", new_string: "x" }),
      () => ({ content: "好了" }),
    ], undefined, () => "full");
    t.host.allow(t.root);
    const { id } = await t.host.createSession(t.root);
    await t.host.send(id, "开始");
    expect(t.types()).not.toContain("approval_requested");
    expect(t.of("tool_decided").map(e => e.decision)).toEqual(["allow", "allow", "deny", "deny"]);
    expect(t.of("tool_finished")[1]!.content).toMatch(/ok[\s\S]*not permitted/);
  });

  test("真实隐私交给外部工具时，全部自动也要问", () => {
    const action = { name: "mcp__a__b", risk: "external" as const, args: {} };
    expect(preapproved("full", action)).toBe(true);
    expect(preapproved("full", { ...action, restored: true })).toBe(false);
    expect(preapproved("auto", action)).toBe(false);
  });

  test("没有选过的文件夹打不开", async () => {
    const t = setup([]);
    await expect(t.host.createSession(t.root)).rejects.toThrow("选择文件夹");
    await expect(t.host.getNotebook(t.root)).rejects.toThrow("选择文件夹");
  });

  test("能看上下文占用，手动压缩后变小并留下记录", async () => {
    const t = setup([() => ({ content: "很长的回答。".repeat(3000) }), () => ({ content: "再答一次。".repeat(1500) }), () => ({ content: "摘要：聊过两件事" })]);
    t.host.allow(t.root);
    const { id } = await t.host.createSession(t.root);
    await t.host.send(id, "第一句，电话 " + phone);
    await t.host.send(id, "第二句");
    const before = await t.host.getContext(id);
    expect(before).toMatchObject({ max: 100_000, compactAt: 80_000 });
    const total = Object.values(before.parts!).reduce((a, b) => a + b, 0);
    expect(Math.abs(total - before.used)).toBeLessThan(10);
    for (const part of ["messages", "tools", "system", "skills", "memory"] as const) expect(before.parts![part]).toBeGreaterThan(0);
    expect(before.parts!.mcp).toBe(0);
    await t.host.compactSession(id);
    const after = await t.host.getContext(id);
    expect(after.used).toBeLessThan(before.used / 2);
    expect(t.of("compacted")).toHaveLength(1);
    expect(t.of("compacted")[0]!.after).toBeLessThan(t.of("compacted")[0]!.before);
    expect(JSON.stringify(t.requests)).not.toContain(phone);

    // 没打开过的会话只给总数，要明细时才打开。
    const again = setup([], t);
    expect((await again.host.getContext(id)).parts).toBeUndefined();
    expect((await again.host.getContext(id, true)).parts!.messages).toBeGreaterThan(0);
    await expect(again.host.getContext("1700000000000-000000000000")).rejects.toThrow("找不到");
  });

  test("选过的文件夹被换成指向别处的链接后，要重新选", async () => {
    const t = setup([]);
    const project = join(t.root, "demo");
    const other = join(t.root, "docs");
    mkdirSync(project);
    mkdirSync(other);
    t.host.allow(project);
    await t.host.createSession(project);
    rmSync(project, { recursive: true });
    symlinkSync(other, project);
    await expect(t.host.createSession(project)).rejects.toThrow("请先用");
    t.host.allow(other);
    await t.host.createSession(project);
  });

  test("会话可以改名、置顶和删除，正在运行的不能删", async () => {
    const t = setup([request => new Promise((_, fail) => { request.signal!.addEventListener("abort", () => fail(request.signal!.reason)); })]);
    t.host.allow(t.root);
    const { id } = await t.host.createSession(t.root);
    void t.host.send(id, "第一句，电话 " + phone);
    await t.next("user");
    await expect(t.host.release(id)).rejects.toThrow("正在运行");
    await t.host.cancel(id);
    await expect.poll(() => t.types()).toContain("turn_finished");
    await t.host.renameSession(id, " 报价 ");
    await t.host.pinSession(id, true);
    expect(await t.host.listSessions()).toMatchObject([{ id, title: "报价", pinned: true }]);
    await expect(t.host.renameSession("1700000000000-000000000000", "x")).rejects.toThrow("找不到");
    const files = await t.host.release(id);
    expect(files.map(file => file.split("/").at(-2))).toEqual(["sessions", "audit"]);
    writeFileSync(join(t.root, "a.txt"), "x");
    expect(t.host.attach(t.root, [join(t.root, "a.txt")])).toEqual(["a.txt"]);
    expect(() => t.host.attach(tmpdir(), [])).toThrow("选择文件夹");
  });
});

describe("桌面版设置", () => {
  const cipher = { encrypt: (text: string) => Buffer.from(text).map(b => b ^ 1) as Buffer, decrypt: (bytes: Buffer) => Buffer.from(bytes.map(b => b ^ 1)).toString() };

  test("应用里保存的优先于环境变量，密钥不写明文也不返回", () => {
    const dir = mkdtempSync(join(tmpdir(), "desk-set-"));
    const env = { MY_AGENT_API_KEY: "from-env", MY_AGENT_MODEL: "env-model", MY_AGENT_DATA_DIR: dir };
    const store = settingsStore(dir, cipher, env);
    expect(store.get()).toMatchObject({ model: "env-model", hasApiKey: true, keyFromEnv: true });
    store.save({ model: "mine" });
    store.saveKey(" secret-key ");
    expect(() => store.saveKey("two words")).toThrow();
    expect(store.get()).toMatchObject(DEFAULTS);
    store.save({ uiSize: 16, sendWith: "mod", instructions: " 先说结论 " });
    expect(() => store.save({ codeSize: 99 })).toThrow();
    const again = settingsStore(dir, cipher, env);
    expect(again.get()).toMatchObject({ uiSize: 16, codeSize: DEFAULTS.codeSize, sendWith: "mod", instructions: "先说结论" });
    expect(again.config().instructions).toBe("先说结论");
    expect(again.config()).toMatchObject({ apiKey: "secret-key", model: "mine" });
    expect(again.get()).toMatchObject({ keyFromEnv: false });
    expect(JSON.stringify(again.get())).not.toContain("secret-key");
    for (const file of readdirSync(dir)) expect(readFileSync(join(dir, file), "utf8")).not.toContain("secret-key");
  });

  test("权限会保存，但全部自动只到退出应用为止", () => {
    const dir = mkdtempSync(join(tmpdir(), "desk-set-"));
    const open = () => settingsStore(dir, { encrypt: text => Buffer.from(text), decrypt: bytes => String(bytes) }, {});
    const store = open();
    expect(store.access()).toBe("ask");
    store.save({ access: "auto" });
    expect(open().access()).toBe("auto");
    store.save({ access: "full" });
    expect(store.access()).toBe("full");
    expect(open().access()).toBe("ask");
  });

  test("设置文件坏了也能启动", () => {
    const dir = mkdtempSync(join(tmpdir(), "desk-set-"));
    writeFileSync(join(dir, "settings.json"), "{oops");
    expect(settingsStore(dir, cipher, {}).get().hasApiKey).toBe(false);
  });

  test("只从登录 shell 取需要的变量", () => {
    const home = mkdtempSync(join(tmpdir(), "desk-home-"));
    mkdirSync(join(home, "bin"));
    writeFileSync(join(home, ".zshrc"), `echo noise\nexport PATH="${home}/bin:$PATH" MY_AGENT_MODEL='a b' OTHER_SECRET=1\n`);
    const env: NodeJS.ProcessEnv = { HOME: home, ZDOTDIR: home, PATH: "/usr/bin:/bin" };
    loadShellEnv(env, "/bin/zsh");
    expect(env.PATH).toContain(home + "/bin");
    expect(env.MY_AGENT_MODEL).toBe("a b");
    expect(env.OTHER_SECRET).toBeUndefined();
  });

  test("界面传来的参数会检查", () => {
    expect(calls.loadSession.safeParse(["../../etc"]).success).toBe(false);
    expect(calls.saveSettings.safeParse([{ dataDir: "/tmp" }]).success).toBe(false);
    expect(calls.saveSettings.safeParse([{ baseURL: "file:///x" }]).success).toBe(false);
    expect(calls.saveSettings.safeParse([{ baseURL: "https://api.example.com" }]).success).toBe(true);
    expect(calls.resolveApproval.safeParse(["1234567890123-abcdefabcdef", "c", "yes"]).success).toBe(false);
  });
});
