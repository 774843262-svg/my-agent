import { readFileSync, statSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { runTurn } from "../../src/agent/loop.ts";
import type { Agent } from "../../src/agent/loop.ts";
import { auditLog } from "../../src/audit/log.ts";
import { pipeline } from "../../src/hooks/pipeline.ts";
import { LLMError } from "../../src/llm/types.ts";
import type { ToolCall } from "../../src/llm/types.ts";
import { openSession } from "../../src/session/jsonl-store.ts";
import { registry } from "../../src/tools/registry.ts";
import { shell } from "../../src/tools/shell.ts";
import { readFile } from "../../src/tools/read-file.ts";
import { editFile } from "../../src/tools/edit-file.ts";
import { search } from "../../src/tools/search.ts";
import { temp } from "./temp.ts";

function call(id: string, name: string, args: object | string): ToolCall {
  return { id, type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } };
}

it("keeps every request, event, session and audit free of canaries across tool batches and resume", async () => {
  const ctx = temp();
  const data = temp();
  const root = ctx.workspaceRoot;
  const store = openSession(data.workspaceRoot, root, "fake");
  const audit = auditLog(data.workspaceRoot,store.id);
  const input = "138"+"12345678";
  const key = "sk-"+"B7z".repeat(10);
  const body = "N7aB".repeat(16);
  const pem = ["-----BEGIN PRIVATE KEY-----",body,body,body,"-----END PRIVATE KEY-----"].join("\n");
  const pass = "unique"+"La.b+8";
  const output = "ghp_"+"b2".repeat(18);
  const email = "private+"+"q@company.cn";
  const detail = "error.canary"+"@company.cn";
  const arg = "gho_"+"C3".repeat(18);
  const requests: string[] = [];
  const events: string[] = [];
  const approvals: string[] = [];
  const masked = vi.fn();
  const execute = vi.fn(async () => ({ content: output+"\n"+email, isError: true }));
  writeFileSync(ctx.path("src.txt"), key+"\n"+pem+"\npassword="+pass);
  writeFileSync(ctx.path("echo.txt"), pass);
  writeFileSync(ctx.path("other.txt"), "safe");
  let secret = "";
  let step = 0;
  const agent: Agent = {
    hooks: pipeline(root,audit), store,
    history: [{ role: "system", content: email }],
    registry: registry([readFile,editFile,search,{ ...shell, execute }]),
    approver: { async approve(action) { approvals.push(JSON.stringify(action)); return { approved: true }; } },
    events: { reply: text => events.push(text), tool: (...args) => events.push(JSON.stringify(args)), length() {}, masked },
    client: { async chat(request) {
      requests.push(JSON.stringify(request));
      const calls: ToolCall[] = [];
      switch (step++) {
        case 0:
          calls.push(call("r","read_file",{ path: "src.txt" }),call("cmd","shell",{ command: "print" }),
            call("bad","shell",'{"command":"'+arg),call("nested","read_file",{ [arg]: [arg] }));
          break;
        case 1: {
          const result = request.messages.find(m => m.role === "tool" && m.tool_call_id === "r")!.content!;
          const keys = result.match(/\[\[api_key:\d+:\w{4}\]\]/g)!;
          secret = keys[0]!;
          const forged = secret.replace(/:\w{4}\]\]$/, secret.endsWith("0000]]") ? ":1111]]" : ":0000]]");
          calls.push(call("shell","shell",{ command: "echo "+secret }),call("path","read_file",{ path: secret }),
            call("glob","search",{ glob: secret, pattern: "." }),
            call("copy","edit_file",{ path: "other.txt", old_string: "safe", new_string: secret }),
            call("fake","search",{ pattern: forged }),
            call("local","edit_file",{ path: "src.txt", old_string: keys[1], new_string: "first\n"+keys[1] }),
            call("hit","search",{ pattern: keys[2], path: "echo.txt" }));
          break;
        }
        case 2: break;
        case 3: calls.push(call("expired","search",{ pattern: secret })); break;
        default: throw new LLMError("server",detail);
      }
      return { message: { role: "assistant", content: calls.length ? null : email, tool_calls: calls }, finishReason: "stop" };
    } },
  };
  expect((await runTurn(agent,input,ctx)).status).toBe("done");
  expect(execute).toHaveBeenCalledOnce();
  expect(approvals).toHaveLength(2);
  expect(approvals[1]).toContain(JSON.stringify(pem).slice(1,-1));
  expect(readFileSync(ctx.path("src.txt"),"utf8")).toContain("first\n"+pem);
  expect(readFileSync(ctx.path("other.txt"),"utf8")).toBe("safe");
  const results = Object.fromEntries(agent.history.flatMap(m => m.role === "tool" ? [[m.tool_call_id,m.content]] : []));
  for (const id of ["shell","path","glob","copy","fake"]) expect(results[id]).toMatch(/prohibited|already containing|expired/);
  expect(results.hit).toContain("[[api_key:");
  expect(masked).toHaveBeenCalledTimes(3);
  const resumed = openSession(data.workspaceRoot,root,"fake",store.id);
  const outcome = await runTurn({ ...agent, history: resumed.history, store: resumed, hooks: pipeline(root,audit) }, "continue", ctx);
  expect(outcome.status).toBe("error");
  expect(resumed.history.at(-1)?.content).toContain("expired");
  const session = readFileSync(data.path("sessions/"+store.id+".jsonl"),"utf8");
  const file = data.path("audit/"+store.id+".jsonl");
  const log = readFileSync(file,"utf8");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(statSync(data.path("audit")).mode & 0o777).toBe(0o700);
  expect(log).not.toMatch(/src.txt|echo.txt|args|digest|hash|\[\[/);
  for (const action of ["restored","masked","blocked","user_approved","deny"]) expect(log).toContain(action);
  for (const canary of [input,key,body,pass,output,email,detail,arg]) {
    expect(JSON.stringify([requests,events,session,log,outcome,agent.history])).not.toContain(canary);
  }
});

it("fails closed before dispatch on audit failure and leaves a resumable record", async () => {
  const ctx = temp();
  const root = ctx.workspaceRoot;
  const store = openSession(root,root,"fake");
  const hooks = pipeline(root,() => { throw Error("disk"); });
  const execute = vi.fn(shell.execute);
  const chat = vi.fn(async () => ({
    message: { role: "assistant" as const, content: null, tool_calls: [call("x","shell",{ command: "true" })] }, finishReason: "stop",
  }));
  const agent: Agent = { client: { chat }, store, hooks, history: [], registry: registry([{ ...shell, execute }]),
    approver: { async approve() { return { approved: true }; } }, events: { reply() {}, tool() {}, length() {} } };
  expect((await runTurn(agent,"13812345678",ctx)).status).toBe("rejected");
  expect(chat).not.toHaveBeenCalled();
  expect((await runTurn(agent,"ok",ctx)).status).toBe("rejected");
  expect(execute).not.toHaveBeenCalled();
  expect(openSession(root,root,"fake",store.id).history.at(-1)?.content).toBe("Interrupted");
});

it("filters JSON escapes and malformed calls, escapes search substitutions and leaves content placeholders opaque", async () => {
  const ctx = temp();
  const hooks = pipeline(ctx.workspaceRoot);
  const raw = "a+b.c@company.cn";
  const foreign = "[[phone:987:0000]]";
  const messages = await hooks.beforeModelRequest.run([
    { role: "assistant", content: foreign, tool_calls: [
      call("a","search",JSON.stringify({ pattern: raw }).replace("@","\\u0040")),
      call("b","shell",raw+"{"),
    ] },
  ]);
  const assistant = messages?.[0];
  if (assistant?.role !== "assistant") throw Error();
  expect(assistant.content).toBe(foreign);
  expect(JSON.stringify(messages)).not.toContain(raw);
  const parsed = JSON.parse(assistant.tool_calls![0]!.function.arguments);
  expect((await hooks.transformToolArgs.run(parsed,"search")).pattern).toBe("a\\+b\\.c@company\\.cn");
  await expect(hooks.transformToolArgs.run({ pattern: foreign },"search")).rejects.toThrow(/expired/);
});

it("shows provider errors with private values masked", async () => {
  const ctx = temp();
  const detail = "Model not found for canary"+"@company.cn";
  const agent: Agent = {
    hooks: pipeline(ctx.workspaceRoot), store: { append() {} }, history: [], registry: registry(),
    approver: { async approve() { return { approved: false }; } },
    client: { async chat() { throw new LLMError("server",detail); } },
    events: { reply() {}, tool() {}, length() {} },
  };
  const outcome = await runTurn(agent,"hi",ctx);
  expect(outcome.detail).toMatch(/^Model not found for \[\[email:1:/);
});

it("omits provider error bodies before constructing LLMError", async () => {
  const { createOpenAICompatClient } = await import("../../src/llm/openai-compat.ts");
  const canary = "provider"+"OnlySecret";
  const client = createOpenAICompatClient({
    model: "fake", baseURL: "https://provider.invalid", apiKey: "unused",
    fetch: async () => new Response("denied "+canary, { status: 401 }),
  });
  const error = await client.chat({ messages: [],signal: temp().signal }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(LLMError);
  expect(String(error)).not.toContain(canary);
});
