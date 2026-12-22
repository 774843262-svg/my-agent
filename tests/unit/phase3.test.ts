import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { runTurn } from "../../src/agent/loop.ts";
import type { Agent } from "../../src/agent/loop.ts";
import { projectNotes } from "../../src/agent/notes.ts";
import { display, renderer } from "../../src/cli/render.ts";
import { cap, estimate } from "../../src/context/budget.ts";
import { compact } from "../../src/context/compact.ts";
import { undo } from "../../src/fs/undo.ts";
import type { Edit } from "../../src/fs/undo.ts";
import { pipeline } from "../../src/hooks/pipeline.ts";
import { LLMError } from "../../src/llm/types.ts";
import type { ChatResponse, Message, ToolCall } from "../../src/llm/types.ts";
import { openSession } from "../../src/session/jsonl-store.ts";
import { registry } from "../../src/tools/registry.ts";
import { listFiles } from "../../src/tools/search.ts";
import { temp } from "./temp.ts";

function call(id: string, name: string, args: object): ToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function response(content: string, ...calls: ToolCall[]): ChatResponse {
  return { message: { role: "assistant", content, ...(calls.length && { tool_calls: calls }) }, finishReason: "stop" };
}

function setup() {
  const ctx = { ...temp(), edits: [] as Edit[] };
  const root = ctx.workspaceRoot;
  const data = temp();
  const store = openSession(data.workspaceRoot, root, "test");
  const approve = vi.fn(async () => ({ approved: true }));
  const agent: Agent = {
    hooks: pipeline(root), registry: registry(), contextTokens: 8000, history: [], store,
    client: { async chat() { return response("summary"); } }, approver: { approve },
    events: { reply() {}, tool() {}, length() {} },
  };
  const resume = () => openSession(data.workspaceRoot, root, "test",store.id).history;
  const log = () => readFileSync(data.path("sessions/" + store.id + ".jsonl"), "utf8");
  return { agent, ctx, approve, resume, log };
}

function validate(messages: Message[]) {
  let pending: string[] = [];
  for (const m of messages) {
    if (m.role === "tool") {
      expect(m.tool_call_id).toBe(pending.shift());
    } else {
      expect(pending).toEqual([]);
      if (m.role === "assistant") pending = m.tool_calls?.map(c => c.id) ?? [];
    }
  }
  expect(pending).toEqual([]);
}

it("compacts random paired batches without losing the latest request or exceeding budget", async () => {
  const { ctx, agent } = setup();
  let seed = 47;
  const next = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  const requests: Message[][] = [];
  agent.client.chat = async ({ messages }) => {
    requests.push(messages);
    return response("summary".repeat(2000));
  };
  for (let i = 0; i < 30; i++) {
    const task = "原始要求 " + i;
    agent.history = [{ role: "system", content: "system" }];
    const user = next(12);
    for (let j = 0; j < 12; j++) {
      if (user === j) agent.history.push({ role: "user", content: task });
      const tool_calls = Array.from({ length: next(3) + 1 }, (_, k) => call(j+"-"+k,"test",{}));
      agent.history.push({ role: "assistant", content: "x".repeat(next(3000)), tool_calls });
      for (const c of tool_calls) agent.history.push({ role: "tool", tool_call_id: c.id, content: "中".repeat(next(6000)) });
    }
    await compact(agent, ctx.signal);
    validate(agent.history);
    expect(estimate(agent.history, agent.registry.specs)).toBeLessThanOrEqual(8000);
    expect(JSON.stringify(agent.history).split(task)).toHaveLength(2);
  }
  expect(requests.length).toBeGreaterThan(0);
  for (const messages of requests) {
    validate(messages);
    expect(estimate(messages, agent.registry.specs)).toBeLessThanOrEqual(8000);
  }
});

it("validates every long-task request, masks streamed replies, notes, answers, reasoning and compacted sessions", async () => {
  const { ctx, agent, resume, log } = setup();
  const secret = "private@company.cn";
  const task = "Keep working until verified.";
  writeFileSync(ctx.path("AGENTS.md"), "project-only " + secret);
  agent.history = projectNotes(ctx.workspaceRoot, agent.hooks);
  const output: string[] = [];
  agent.events.reply_delta = value => output.push(value);
  agent.events.ask = async question => {
    output.push(JSON.stringify(question));
    return secret + " answer".repeat(70);
  };
  let steps = 0;
  let summaries = 0;
  const requests: Message[][] = [];
  agent.client.chat = async ({ messages, toolChoice, thinking, onDelta }) => {
    requests.push(messages);
    if (toolChoice === "none") {
      summaries++;
      output.push(String(thinking), typeof onDelta);
      return { ...response(secret + " progress"), usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10, cachedTokens: 2 } };
    }
    if (++steps > 27) return response("done");
    onDelta?.({ reasoning: true });
    onDelta?.({ content: "private@" });
    onDelta?.({ content: "company.cn\n" });
    const result = response(secret + "\n", call(String(steps), "ask_user", {
      question: "Q " + steps + " " + secret, options: ["[[phone:1:abcd]]", secret],
    }));
    result.message.reasoning_content = secret + "想".repeat(1500);
    return result;
  };
  const result = await runTurn(agent, task, ctx);
  expect(result).toEqual({ status: "done", tokens: summaries * 10 });
  expect(agent.cachedTokens).toBe(summaries * 2);
  expect(steps).toBe(28);
  expect(summaries).toBeGreaterThanOrEqual(2);
  expect(output).toContain("disabled");
  expect(output).toContain("undefined");
  expect(output.join("")).toContain("[[phone:1:abcd]]");
  for (const messages of requests) {
    validate(messages);
    expect(estimate(messages, agent.registry.specs)).toBeLessThanOrEqual(8000);
  }
  expect(JSON.stringify(requests[1])).toContain("reasoning_content");
  expect(JSON.stringify([log(), output, requests])).not.toContain(secret);
  expect(log()).toContain('"prune"');
  expect(log()).toContain('"compaction"');
  expect(log()).not.toContain("project-only");
  expect(resume()).toEqual(agent.history.slice(1));
  expect(JSON.stringify(agent.history)).toContain(task);
});

it("retains pruned pairs on summary failure and cancels without dispatching a normal step", async () => {
  const { agent, ctx } = setup();
  agent.history = [
    { role: "assistant", content: null, tool_calls: [call("x","test",{})] },
    { role: "tool", tool_call_id: "x", content: "z".repeat(40000) },
    { role: "assistant", content: "a".repeat(20000) },
  ];
  agent.client.chat = async () => { throw Error(); };
  await compact(agent, ctx.signal);
  expect(agent.history[1]?.content).toContain("omitted");
  validate(agent.history);
  const chat = vi.fn(async () => { ctx.controller.abort(); throw Error(); });
  agent.client.chat = chat;
  expect((await runTurn(agent,"x".repeat(4000),ctx)).status).toBe("aborted");
  expect(chat).toHaveBeenCalledOnce();
});

it("forces one summary after a context 400 and never executes truncated calls", async () => {
  const { agent, ctx, approve, resume } = setup();
  let n = 0;
  agent.client.chat = async ({ toolChoice }) => {
    if (toolChoice) return response("summary");
    if (!n++) throw new LLMError("bad_request", "maximum context length", 400);
    if (n === 2) return {
      ...response("",call("x","edit_file",{ path: "a", old_string: "", new_string: "oops" })), finishReason: "length",
    };
    return response("ok");
  };
  expect((await runTurn(agent,"task",ctx)).status).toBe("done");
  expect(approve).not.toHaveBeenCalled();
  expect(resume()).toEqual(agent.history);
  expect(agent.history[0]?.content).toContain("summary");
  expect(agent.history[2]?.content).toContain("cut off");
});

it("records the entire stuck batch with a reminder on occurrence three", async () => {
  const { agent, ctx, resume } = setup();
  let n = 0;
  agent.client.chat = async () => response("",call(String(++n),"bad",{}),call("other","bad",{ n }));
  expect((await runTurn(agent,"task",ctx)).status).toBe("stuck");
  expect(n).toBe(6);
  expect(agent.history[8]?.content).toContain("different approach");
  expect(resume()).toEqual(agent.history);
  validate(agent.history);
});

it("preflights before approval and undoes edits in reverse, skipping external changes", async () => {
  const { agent, ctx, approve, log } = setup();
  const edit = (path: string, old_string: string, new_string: string) =>
    call(path + new_string,"edit_file",{ path, old_string, new_string });
  writeFileSync(ctx.path("x"), "aaa", { mode: 0o700 });
  const batch = [
    edit("x","aaa","before"), call("read","read_file",{ path: "x" }), edit("x","aa","multiple"),
    edit("x","missing","absent"), edit("x","","exists"), edit("x","aaa","b"), edit("x","b","c"),
    edit("new","","created"), edit("other","","created"),
  ];
  let n = 0;
  agent.client.chat = async () => n++ ? response("ok") : response("",...batch);
  await runTurn(agent,"task",ctx);
  expect(approve).toHaveBeenCalledTimes(4);
  writeFileSync(ctx.path("other"), "external");
  const files = undo(ctx.edits, ctx);
  expect(files.get("other")).toBe(false);
  expect(readFileSync(ctx.path("other"),"utf8")).toBe("external");
  expect(existsSync(ctx.path("new"))).toBe(false);
  expect(readFileSync(ctx.path("x"),"utf8")).toBe("aaa");
  expect(statSync(ctx.path("x")).mode & 0o777).toBe(0o700);
  expect(log()).not.toContain("digest");
});

it("lists sorted relative dotfiles while honoring ignores and sensitive exclusions", async () => {
  const ctx = temp();
  mkdirSync(ctx.path(".git"));
  writeFileSync(ctx.path(".gitignore"),"ignored.js\n");
  for (const name of [".git/a", ".env", "a.PEM", ".hidden", "ignored.js", "b.js", "a.js"]) writeFileSync(ctx.path(name), "");
  expect((await listFiles.execute({},ctx)).content).toBe(".gitignore\n.hidden\na.js\nb.js\n[4 total files]");
  expect((await listFiles.execute({ glob: "*.js" },ctx)).content).toBe("a.js\nb.js\n[2 total files]");
});

it("renders every split safely and caps bytes without breaking placeholders or emoji", () => {
  const source = "前[[phone:1:abcd]]😀\x1b[2J后";
  for (let i = 0; i <= source.length; i++) {
    let result = "";
    const stream = renderer(s => { result += s; });
    stream.push(source.slice(0,i));
    stream.push(source.slice(i));
    stream.end();
    expect(result).toBe(display(source));
  }
  const text = cap("😀[[phone:1:abcd]]".repeat(5000));
  expect(Buffer.byteLength(text)).toBeLessThanOrEqual(48 * 1024);
  expect(text.replaceAll("[[phone:1:abcd]]","")).toMatch(/^😀*\n\[\d+ bytes omitted\]\n😀*$/u);
});

it("masks reverted paths in reports, the next request and the append-only log", async () => {
  const { undoHistory } = await import("../../src/agent/undo.ts");
  const { ctx, agent, log } = setup();
  const name = "user@company.cn";
  const file = ctx.path(name);
  const { hash } = await import("../../src/fs/file-state.ts");
  writeFileSync(file, "edited");
  agent.undo = undoHistory();
  agent.undo.record([{ path: file, digest: hash(Buffer.from("edited")) }]);
  const report = agent.undo.revert(agent, ctx);
  expect(report[0]?.ok).toBe(true);
  const requests: Message[][] = [];
  agent.client.chat = async ({ messages }) => {
    requests.push(messages);
    return response("ok");
  };
  await runTurn(agent,"continue",ctx);
  await runTurn(agent,"again",ctx);
  expect(requests[0]?.[0]?.content).toContain("[[email:");
  expect(requests[1]?.at(-1)?.content).toBe("again");
  expect(JSON.stringify([report, requests, log()])).not.toContain(name);
});

it("masks before cutting oversized answers and retains a bounded head and tail", async () => {
  const { agent, ctx, log, resume } = setup();
  const secret = "sk-" + "x9".repeat(20000);
  agent.events.ask = async () => "start " + "a".repeat(22000) + " " + secret + " " + "中".repeat(20000) + " end";
  let n = 0;
  agent.client.chat = async () => n++ ? response("ok") : response("",call("q","ask_user",{ question: "why" }));
  await runTurn(agent,"task",ctx);
  const content = agent.history[2]?.content ?? "";
  expect(content).toMatch(/^start .*bytes omitted.* end$/s);
  expect(log()).not.toContain("x9".repeat(20));
  expect(resume()).toEqual(agent.history);
  expect(estimate(agent.history, agent.registry.specs)).toBeLessThan(8000);
});

it("returns a useful failure when ask_user has no terminal", async () => {
  const { agent, ctx } = setup();
  const result = await agent.registry.get("ask_user")!.execute({ question: "choose" },ctx);
  expect(result.isError).toBe(true);
  expect(result.content).toContain("stated assumptions");
});

it("preserves the latest request in the tail exactly once, including after repeated summaries", async () => {
  const { agent, ctx } = setup();
  const task = "原话\n[Latest request]\nincluding whitespace  ";
  agent.history = [{ role: "assistant", content: "a".repeat(18000) }, { role: "user", content: task }];
  await compact(agent,ctx.signal,true);
  expect(agent.history.at(-1)?.content).toBe(task);
  expect(agent.history[0]?.content).not.toContain(task);
  for (let i = 0; i < 2; i++) {
    agent.history.push({ role: "assistant", content: "b".repeat(18000) });
    await compact(agent,ctx.signal,true);
    expect(agent.history[0]?.content).toContain(task);
  }
});

it("uses provider calibration and limits the latest request without splitting a surrogate pair", async () => {
  const { calibrate, contextSize } = await import("../../src/context/compact.ts");
  const { agent, ctx } = setup();
  agent.history = [{ role: "assistant", content: "x" }];
  calibrate(agent.history, { promptTokens: 6500, completionTokens: 20, totalTokens: 6520 });
  agent.history.push({ role: "user", content: "new" });
  expect(contextSize(agent)).toBe(6520 + estimate(agent.history.slice(1)));
  agent.history = [{ role: "user", content: "中".repeat(7999) + "😀".repeat(20000) }];
  await compact(agent,ctx.signal);
  expect(agent.history[0]?.content?.endsWith("中".repeat(7999))).toBe(true);
  expect(estimate(agent.history,agent.registry.specs)).toBeLessThan(8000);
});

it("shows text as it arrives and announces a restart", async () => {
  const { agent, ctx } = setup();
  const output: string[] = [];
  agent.events.reply_delta = text => output.push(text);
  agent.events.restart = () => output.push("restart");
  agent.events.thinking = () => output.push("thinking");
  agent.client.chat = async ({ onDelta, onRestart }) => {
    onDelta?.({ reasoning: true });
    onDelta?.({ reasoning: true });
    onDelta?.({ content: "先检查" });
    if (output.at(-1) !== "先检查") throw Error();
    onDelta?.({ content: "private@" });
    onRestart?.();
    onDelta?.({ content: "完成" });
    return response("完成");
  };
  expect((await runTurn(agent,"task",ctx)).status).toBe("done");
  expect(output).toEqual(["thinking","先检查","private@","restart","完成"]);
});

it("reads only regular UTF-8 project notes and marks truncation at a split character", async () => {
  const { ctx, agent } = setup();
  const file = ctx.path("AGENTS.md");
  writeFileSync(file,Buffer.from([255]));
  expect(projectNotes(ctx.workspaceRoot,agent.hooks)).toEqual([]);
  writeFileSync(file,"中".repeat(6000));
  const notes = projectNotes(ctx.workspaceRoot,agent.hooks);
  expect(notes[0]?.content).toContain("truncated");
  expect(notes[0]?.content).not.toContain("�");
});

it("reloads notes on resume and handles local commands without sending a model request", async () => {
  const { spawnSync } = await import("node:child_process");
  const { ctx } = setup();
  const data = temp();
  const run = (...args: string[]) => spawnSync(process.execPath,
    ["src/main.ts","--workspace",ctx.workspaceRoot,...args], {
      input: "/unknown\n/think on\n/think off\n/undo\n/exit\n", encoding: "utf8", timeout: 3000,
      env: { PATH: process.env.PATH, MY_AGENT_API_KEY: "unused", MY_AGENT_DATA_DIR: data.workspaceRoot,
        MY_AGENT_BASE_URL: "invalid:" },
    });
  const first = run();
  expect(first.status).toBe(0);
  const id = first.stdout.match(/会话：(\S+)/)?.[1] ?? "";
  writeFileSync(ctx.path("AGENTS.md"),"project notes");
  const second = run("--resume",id);
  expect(second.status).toBe(0);
  expect(second.stdout).toContain("已读取 AGENTS.md");
  expect(second.stdout).toContain("未知命令");
  expect(second.stdout).toContain("已开启思考模式");
  expect(second.stdout).toContain("已关闭思考模式");
  expect(readFileSync(data.path("sessions/" + id + ".jsonl"),"utf8").trim().split("\n")).toHaveLength(1);
});

it("rejects an edit changed since read without opening approval", async () => {
  const { agent, ctx, approve } = setup();
  const path = "file";
  writeFileSync(ctx.path(path),"old");
  let step = 0;
  agent.client.chat = async () => {
    if (!step++) return response("",call("r","read_file",{ path }));
    if (step === 2) {
      writeFileSync(ctx.path(path),"external");
      return response("",call("e","edit_file",{ path,old_string: "old",new_string: "new" }));
    }
    return response("done");
  };
  await runTurn(agent,"edit",ctx);
  expect(approve).not.toHaveBeenCalled();
  expect(agent.history.at(-2)?.content).toContain("changed");
  expect(readFileSync(ctx.path(path),"utf8")).toBe("external");
});
