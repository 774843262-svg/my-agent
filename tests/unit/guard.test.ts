import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { createHost } from "../../desktop/main/host.ts";
import { loosens } from "../../desktop/main/settings.ts";
import type { AgentEvent } from "../../desktop/renderer/src/bridge/types.ts";
import type { ChatRequest, ChatResponse } from "../../src/llm/types.ts";
import { pipeline } from "../../src/hooks/pipeline.ts";
import { DEFAULT_GUARD } from "../../src/redact/guard.ts";
import type { Guard } from "../../src/redact/guard.ts";
import { nameFinder } from "../../src/redact/names.ts";

const phone = "13800138000";
const secret = "sk-9fK2mQ7xLp4TzR8vWc3N";
const closing: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closing.splice(0)) await close(); });

async function setup(guard: Partial<Guard>, answer: (request: ChatRequest) => Partial<ChatResponse["message"]> = () => ({ content: "好" })) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "guard-ws-")));
  const dataDir = realpathSync.native(mkdtempSync(join(tmpdir(), "guard-")));
  const state = { guard: { ...DEFAULT_GUARD, ...guard } };
  const events: AgentEvent[] = [];
  const sent: string[] = [];
  const host = createHost({
    config: () => ({ apiKey: "unused", baseURL: "http://127.0.0.1:1", model: "fake", contextTokens: 100_000, thinking: "disabled", dataDir, guard: state.guard }),
    access: () => "auto",
    emit: (_, { event }) => { events.push(event); },
    client: { async chat(request) {
      sent.push(JSON.stringify(request.messages));
      const message = answer(request);
      return { message: { role: "assistant", content: null, ...message }, finishReason: message.tool_calls ? "tool_calls" : "stop" } as ChatResponse;
    } },
  });
  closing.push(host.close);
  host.allow(root);
  const { id } = await host.createSession(root);
  return { root, host, id, state, events, sent };
}
const lastUser = (events: AgentEvent[]) => events.flatMap(event => event.type === "user" ? [event.content] : []).at(-1)!;

test("两个开关各管各的，总开关全关，改了马上生效", async () => {
  const text = `客户顾文清，电话 ${phone}，密钥 ${secret}`;
  const t = await setup({});
  const round = async (guard: Partial<Guard>) => {
    t.state.guard = { ...DEFAULT_GUARD, ...guard };
    const session = await t.host.createSession(t.root);
    await t.host.send(session.id, text);
    return [t.sent.at(-1)!.includes("顾文清"), t.sent.at(-1)!.includes(phone), t.sent.at(-1)!.includes(secret)];
  };
  expect(await round({})).toEqual([true, false, false]);
  expect(await round({ names: true })).toEqual([false, false, false]);
  expect(await round({ names: true, rules: false })).toEqual([false, true, true]);
  expect(await round({ skip: ["phone"] })).toEqual([true, true, false]);
  expect(await round({ on: false, names: true })).toEqual([true, true, true]);
});

test("人名：普通人遮，名人和代码不遮；在文件路径和命令里能还原", async () => {
  let step = 0;
  const call = (name: string, args: object) => ({ tool_calls: [{ id: "c" + step, type: "function" as const, function: { name, arguments: JSON.stringify(args) } }] });
  const t = await setup({ names: true }, ({ messages }) => {
    const mark = /\[\[name:1:\w+\]\]/.exec(JSON.stringify(messages))?.[0];
    return [call("read_file", { path: mark + "的合同.md" }), call("shell", { command: `cat ${mark}的合同.md` })][step++] ?? { content: "看完了" };
  });
  writeFileSync(join(t.root, "顾文清的合同.md"), "金额 300 万\n");
  await t.host.send(t.id, "看客户顾文清的合同，她喜欢诗人李白");
  expect(lastUser(t.events)).toMatch(/客户\[\[name:1:\w{4}\]\]的合同，她喜欢诗人李白/);
  expect(t.sent.join()).not.toContain("顾文清");
  expect(t.events.flatMap(event => event.type === "tool_finished" ? [event.isError] : [])).toEqual([false, false]);
  expect(t.sent.at(-1)!.match(/金额 300 万/g)).toHaveLength(2);
}, 20_000);

test("小眼睛：只露开头，点了给原文，别的会话和重启后都拿不到", async () => {
  const t = await setup({ names: true });
  await t.host.send(t.id, `客户顾文清，电话 ${phone}，密钥 ${secret}`);
  const tokens = lastUser(t.events).match(/\[\[\w+:\d+:\w+\]\]/g)!;
  expect(await t.host.peekMasked(t.id, tokens)).toEqual(["顾", "138", ""]);
  expect(await Promise.all(tokens.map(token => t.host.revealMasked(t.id, token)))).toEqual(["顾文清", phone, secret]);
  const other = await t.host.createSession(t.root);
  expect(await t.host.peekMasked(other.id, tokens)).toEqual([null, null, null]);
  expect(await t.host.revealMasked("nobody", tokens[0]!)).toBeNull();
});

test("人名模型不能用时不发出去", async () => {
  const finder = nameFinder();
  await finder.ready(["const a = 1;\nreturn a;"]);
  expect(finder.get("客户顾文清")).toEqual([]);
  await finder.ready(["第一行\n客户顾文清来了\ncode\n联系李晓明"]);
  const text = "第一行\n客户顾文清来了\ncode\n联系李晓明";
  expect(finder.get(text).map(({ start, end }) => text.slice(start, end))).toEqual(["顾文清", "李晓明"]);
  const hooks = pipeline(tmpdir(), () => {}, () => "ask", () => { throw Error("坏了"); });
  await expect(hooks.beforeModelRequest.run([{ role: "user", content: "客户顾文清" }])).rejects.toThrow("坏了");
});

test("关掉保护要先问，打开不用问", () => {
  const on = DEFAULT_GUARD;
  expect(loosens(on, { ...on, on: false })).toBe("all");
  expect(loosens(on, { ...on, rules: false })).toBe("all");
  expect(loosens(on, { ...on, skip: ["api_key"] })).toBe("secrets");
  expect(loosens(on, { ...on, skip: ["phone"], names: true })).toBeUndefined();
  expect(loosens({ ...on, on: false }, on)).toBeUndefined();
});
