import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, it } from "vitest";
import { attach } from "../../src/fs/attach.ts";
import { connectServers } from "../../src/mcp/connect.ts";
import { toolCache } from "../../src/mcp/tool-cache.ts";
import { sessionLabels } from "../../src/session/labels.ts";
import { createSkill, importSkill, listSkills, skillFiles, updateSkill } from "../../src/skills/store.ts";
import { temp } from "./temp.ts";

it("copies outside files into the project and never over another one", () => {
  const { workspaceRoot: root } = temp();
  const { path: outside, workspaceRoot: other } = temp();
  writeFileSync(outside("报价.xlsx"), "一");
  writeFileSync(outside(".env"), "SECRET=1");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.ts"), "x");
  expect(attach(root, [outside("报价.xlsx"), join(root, "src/a.ts")])).toEqual(["附件/报价.xlsx", "src/a.ts"]);
  writeFileSync(outside("报价.xlsx"), "二");
  expect(attach(root, [outside("报价.xlsx")])).toEqual(["附件/报价 2.xlsx"]);
  expect(readFileSync(join(root, "附件/报价.xlsx"), "utf8")).toBe("一");
  expect(() => attach(root, [outside(".env")])).toThrow();
  expect(() => attach(root, [other])).toThrow("文件夹");
  expect(existsSync(join(root, "附件/.env"))).toBe(false);
});

it("remembers names and pins, and survives a damaged file", () => {
  const { path } = temp();
  const labels = sessionLabels(path("data"));
  labels.set("a", { title: "新名字" });
  labels.set("a", { pinned: true });
  labels.set("b", { pinned: true });
  labels.set("b", { pinned: false });
  expect(sessionLabels(path("data")).all()).toEqual({ a: { title: "新名字", pinned: true } });
  labels.set("a", undefined);
  expect(labels.all()).toEqual({});
  writeFileSync(path("data/session-labels.json"), "{");
  expect(labels.all()).toEqual({});
});

it("saves any description, edits a skill in place, and refuses what it could not load again", () => {
  const { path } = temp();
  const data = path("data");
  for (const [name, description] of [["pipe", "|"], ["quote", 'say "hi": now'], ["hash", "a # b"]] as const) {
    createSkill(data, { name, description, body: "# T" });
    expect(listSkills(data).find(skill => skill.name === name)!.description).toBe(description);
  }
  updateSkill(data, { name: "pipe", description: "新的说明", body: "# 新标题\n\n正文" });
  expect(listSkills(data).find(skill => skill.name === "pipe")).toMatchObject({ title: "新标题", description: "新的说明" });
  expect(() => updateSkill(data, { name: "word-report", description: "x", body: "x" })).toThrow();
  expect(() => createSkill(data, { name: "big", description: "x", body: "a".repeat(210 * 1024) })).toThrow("200 KB");
  createSkill(data, { name: "big", description: "x", body: "small" });

  mkdirSync(path("linked"));
  writeFileSync(path("real.md"), "---\nname: linked\ndescription: d\n---\nx");
  symlinkSync(path("real.md"), path("linked/SKILL.md"));
  expect(() => importSkill(data, path("linked"))).toThrow("普通文件");
  mkdirSync(path("ok/.hidden"), { recursive: true });
  writeFileSync(path("ok/SKILL.md"), "---\nname: ok\ndescription: d\n---\nx");
  writeFileSync(path("ok/.hidden/a.txt"), "x");
  symlinkSync(path("ok"), path("alias"));
  expect(importSkill(data, path("alias"))).toBe("ok");
  const skill = listSkills(data).find(item => item.name === "ok")!;
  mkdirSync(join(skill.dir, ".later"));
  writeFileSync(join(skill.dir, ".later/b.txt"), "x");
  expect(skillFiles(skill)).toEqual([]);
});

it("connects again after a remote server restarted", async () => {
  let session = "first";
  let calls = 0;
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const { id, method, params } = body ? JSON.parse(body) : {};
    if (request.method !== "POST") return response.writeHead(405).end();
    if (method !== "initialize" && request.headers["mcp-session-id"] !== session) return response.writeHead(404).end("Session not found");
    if (id === undefined) return response.writeHead(202).end();
    if (method === "tools/call") calls++;
    const result = {
      initialize: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "s", version: "1" } },
      "tools/list": { tools: [{ name: "echo", inputSchema: { type: "object" } }] },
      "tools/call": { content: [{ type: "text", text: session + params?.arguments?.text }] },
    }[method as string];
    response.writeHead(200, { "content-type": "application/json", "mcp-session-id": session });
    response.end(JSON.stringify({ jsonrpc: "2.0", id, ...(result ? { result } : { error: { code: -32601, message: "no" } }) }));
  });
  const listen = (port = 0) => new Promise<void>(done => { server.listen(port, "127.0.0.1", done); });
  await listen();
  const { port } = server.address() as AddressInfo;
  const ctx = temp();
  const [remote] = await connectServers({ s: { url: `http://127.0.0.1:${port}/mcp` } }, ctx.workspaceRoot, value => value);
  const run = () => remote!.tools[0]!.execute({ text: "!" }, ctx);
  try {
    expect(await run()).toEqual({ content: "first!" });
    session = "second";
    expect(await run()).toEqual({ content: "second!" });
    expect(calls).toBe(2);
    server.closeAllConnections();
    await new Promise(done => { server.close(done); });
    expect(await run()).toMatchObject({ isError: true });
    session = "third";
    await listen(port);
    expect(await run()).toEqual({ content: "third!" });
  } finally {
    await remote!.close();
    server.closeAllConnections();
    server.close();
  }
});

it("asks servers again when the saved tool list is not usable", () => {
  const { path } = temp();
  mkdirSync(path("data"));
  writeFileSync(path("data/mcp-tools.json"), "null");
  const cache = toolCache(path("data"));
  expect(cache.get("a", "u")).toBeUndefined();
  cache.set("a", "u", []);
  expect(cache.get("a", "u")).toEqual([]);
});
