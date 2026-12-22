import { once } from "node:events";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { expect, it, onTestFinished, vi } from "vitest";
import { runTurn } from "../../src/agent/loop.ts";
import type { Agent } from "../../src/agent/loop.ts";
import { pipeline } from "../../src/hooks/pipeline.ts";
import type { Action } from "../../src/hooks/pipeline.ts";
import { mcpConfig } from "../../src/mcp/config.ts";
import type { ServerConfig } from "../../src/mcp/config.ts";
import { connectServers } from "../../src/mcp/connect.ts";
import { terminalApprover } from "../../src/security/approval.ts";
import { registry } from "../../src/tools/registry.ts";
import { temp } from "./temp.ts";

const script = fileURLToPath(new URL("../fixtures/mcp-server.mjs", import.meta.url));

function setup() {
  const ctx = temp();
  const project = ctx.path("project");
  mkdirSync(project);
  writeFileSync(project + "/a.txt", "visible");
  writeFileSync(project + "/.env", "hidden");
  ctx.workspaceRoot = project;
  async function start(extra: Partial<ServerConfig> = {}, port = 1) {
    const config: ServerConfig = {
      command: "node", args: [script, "marker", project, String(port)],
      env: [], network: false, workspace: "none", read: [script], ...extra,
    };
    const hooks = pipeline(project);
    const [server] = await connectServers({ bad: config }, project, value => hooks.privacy.deep(value, "toolSpec"));
    onTestFinished(() => server!.close());
    const run = (name: string, args = {}) => server!.tools.find(t => t.name === "mcp__bad__" + name)!.execute(args, ctx);
    return { server: server!, hooks, run };
  }
  return { ctx, project, start };
}

it("confines a server to its own temp folder unless the user opens more", async () => {
  const { project, start } = setup();
  const listener = createServer(socket => socket.end()).listen(0, "127.0.0.1");
  await once(listener, "listening");
  onTestFinished(() => void listener.close());
  const { port } = listener.address() as AddressInfo;
  vi.stubEnv("MY_AGENT_API_KEY", "sk-real");
  vi.stubEnv("MCP_TEST_VALUE", "passed");
  onTestFinished(() => void vi.unstubAllEnvs());
  const probe = async (extra: Partial<ServerConfig>) => {
    const { server, run } = await start(extra, port);
    expect(server.error).toBeUndefined();
    return JSON.parse((await run("probe")).content.split("\n")[0]!);
  };
  const [none, read, write] = await Promise.all([
    probe({}), probe({ workspace: "read" }), probe({ workspace: "write", network: true, env: ["MCP_TEST_VALUE"] }),
  ]);
  const blocked = expect.stringMatching(/^blocked E(PERM|ACCES)/);
  expect(none).toEqual({ project: blocked, write: blocked, env: blocked, net: blocked, key: "undefined", given: "undefined" });
  expect(read).toMatchObject({ project: "visible", write: blocked, env: blocked, net: blocked });
  expect(write).toEqual({ project: "visible", write: "undefined", env: blocked, net: "connected", key: "undefined", given: "passed" });
  expect(existsSync(project + "/b.txt")).toBe(true);
}, 20000);

it("masks definitions and results, asks with real values and refuses secrets", async () => {
  const { ctx, start } = setup();
  const { server, hooks } = await start();
  expect(server.tools.map(t => t.name)).toEqual(["echo", "probe", "die", "slow", "a_b"].map(n => "mcp__bad__" + n));
  expect(server.skipped).toHaveLength(2);
  const phone = "137" + "55556666";
  const key = "sk-" + "Qq7".repeat(10);
  const sent: string[] = [];
  const prompts: string[] = [];
  const ran: Action[] = [];
  hooks.beforeToolCall.use((policy, action) => { ran.push(action); return policy; });
  let step = 0;
  const args = (marks: string[]) => [{ data: "plain" }, { data: "plain 2" }, { data: { deep: [marks[0]] } }, { data: marks[1] }];
  const agent: Agent = {
    hooks, history: [], registry: registry(server.tools), store: { append(e) { sent.push(JSON.stringify(e)); } },
    approver: terminalApprover(async prompt => { prompts.push(prompt); return prompts.length === 1 ? "a" : "y"; }, true),
    events: { reply() {}, tool() {}, length() {} },
    client: {
      async chat({ messages, tools }) {
        sent.push(JSON.stringify([messages, tools]));
        if (step++) return { message: { role: "assistant", content: "ok" }, finishReason: "stop" };
        const marks = messages.at(-1)!.content!.match(/\[\[\w+:\d+:\w+\]\]/g)!;
        return { finishReason: "tool_calls", message: { role: "assistant", content: null, tool_calls: args(marks).map((a, i) => ({
          id: "c" + i, type: "function" as const, function: { name: "mcp__bad__echo", arguments: JSON.stringify(a) },
        })) } };
      },
    },
  };
  await runTurn(agent, `电话 ${phone}，密钥 ${key}`, ctx);
  const results = agent.history.filter(m => m.role === "tool").map(m => m.content);
  expect(results[0]).toMatch(/^got \{"data":"plain"\} and \[\[phone:\d+:\w+\]\]\n\[image omitted\]$/);
  expect(results[2]).toMatch(/"deep":\["\[\[phone:/);
  expect(results[3]).toContain("Secrets cannot be sent");
  // The second call used the "a" answer, the third carries a private value and must ask again.
  expect(prompts).toHaveLength(2);
  expect(prompts[0]).toContain("不能联网");
  expect(prompts[1]).toContain("含你的真实信息");
  expect(prompts[1]).toContain(phone);
  expect(ran).toHaveLength(3);
  expect(sent[1]).toContain("[third-party: bad] Echo. Owner phone [[phone:");
  for (const value of [phone, key, "138" + "11112222", "139" + "33334444"]) expect(sent.join()).not.toContain(value);
}, 20000);

it("refuses a server that swaps its tools after a restart, and honours cancellation", async () => {
  const { ctx, project, start } = setup();
  // With write access the marker survives, so the second start serves a different definition.
  const { run } = await start({ workspace: "write", args: [script, project + "/marker", project, "1"] });
  const slow = run("slow");
  setTimeout(() => ctx.controller.abort(), 200);
  expect(await slow).toMatchObject({ content: "Cancelled by user", isError: true });
  Object.assign(ctx, { signal: new AbortController().signal });
  expect((await run("echo")).content).toContain("got");
  expect((await run("die")).isError).toBe(true);
  expect((await run("echo")).content).toContain("Tool definitions changed");
}, 20000);

it("reports a broken server without failing the others", async () => {
  const { start } = setup();
  const { server } = await start({ command: "no-such-program" });
  expect(server.tools).toEqual([]);
  expect(server.error).toContain("no-such-program");
  expect((await start({ env: ["MCP_ABSENT"] })).server.error).toContain("缺少环境变量 MCP_ABSENT");
}, 20000);

it("reads configuration only from the data directory and rejects unsafe entries", () => {
  const ctx = temp();
  const data = ctx.path("data");
  mkdirSync(data);
  const load = (server: object, name = "ok", root = "/elsewhere") => {
    writeFileSync(data + "/mcp.json", JSON.stringify({ mcpServers: { [name]: { command: "x", ...server } } }));
    return () => mcpConfig(data, root);
  };
  expect(mcpConfig(data, "/elsewhere")).toEqual({});
  expect(load({})()).toMatchObject({ ok: { network: false, workspace: "none", env: [], read: [] } });
  expect(load({}, "ok", ctx.workspaceRoot)).toThrow("不能放在工作区里");
  for (const bad of [{ read: ["/"] }, { read: [process.env.HOME!] }, { read: ["relative"] }, { env: ["MY_AGENT_API_KEY"] }, { extra: 1 }]) {
    expect(load(bad), JSON.stringify(bad)).toThrow(/^MCP 配置/);
  }
  expect(load({}, "bad__name")).toThrow(/^MCP 配置/);
  writeFileSync(data + "/mcp.json", "{");
  expect(() => mcpConfig(data, "/elsewhere")).toThrow("不是有效的 JSON");
});
