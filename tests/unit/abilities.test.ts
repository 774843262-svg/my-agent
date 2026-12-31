import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { systemPrompt } from "../../src/agent/system-prompt.ts";
import { parse } from "../../src/documents/markdown.ts";
import { docx, html, pptx, xlsx } from "../../src/documents/write.ts";
import { undo } from "../../src/fs/undo.ts";
import type { Edit } from "../../src/fs/undo.ts";
import { pipeline } from "../../src/hooks/pipeline.ts";
import { editServer, mcpConfig, readServers } from "../../src/mcp/config.ts";
import { toolCache } from "../../src/mcp/tool-cache.ts";
import { pluginState } from "../../src/plugins/state.ts";
import { preapproved, rememberKey } from "../../src/security/approval.ts";
import { createSkill, importSkill, listSkills, parseSkill, skillFiles } from "../../src/skills/store.ts";
import { connectDesk, DeskError } from "../../src/native/desk.ts";
import { browserTools } from "../../src/tools/browser.ts";
import type { PageAct } from "../../src/tools/browser.ts";
import { chord, computerTools } from "../../src/tools/computer.ts";
import { documentTools } from "../../src/tools/documents.ts";
import { runCode } from "../../src/tools/run-code.ts";
import type { Tool } from "../../src/tools/types.ts";
import { useSkill } from "../../src/tools/use-skill.ts";
import { temp } from "./temp.ts";

const noImage = () => { throw Error("no image"); };
const named = (tools: Tool[]) => (name: string) => tools.find(tool => tool.name === name)!;

describe("documents", () => {
  function setup(pdf?: (html: string) => Promise<Buffer>) {
    const ctx = { ...temp(), edits: [] as Edit[] };
    const get = named(documentTools(pdf));
    const run = async (name: string, args: Record<string, unknown>) => await get(name).check?.(args, ctx) ?? get(name).execute(args, ctx);
    return { ctx, get, run };
  }

  it("keeps text, lists and tables when a Word file is read back", async () => {
    const { run } = setup();
    expect(await run("create_document", { path: "报告/一月.docx", markdown: "# 标题\n\n第一行\n第二行 **重点**\n\n| 月份 | 数量 |\n|---|---|\n| 一月 | 3 |\n\n1. 甲\n2. 乙" })).toMatchObject({ content: expect.stringContaining("Saved") });
    const { content } = await run("read_document", { path: "报告/一月.docx" });
    for (const text of ["标题", "第一行第二行 重点", "月份", "一月", "甲"]) expect(content).toContain(text);
  });

  it("writes formulas and number formats, and shows both the slides and their text", async () => {
    const { ctx, run } = setup();
    await run("create_spreadsheet", { path: "a.xlsx", sheets: [{ name: "表", rows: [["项", "数"], ["甲", 2], ["合计", "=SUM(B2:B2)"]], formats: [null, "0.00"] }] });
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(ctx.path("a.xlsx"));
    expect(book.worksheets[0]!.getCell("B3").formula).toBe("SUM(B2:B2)");
    expect(book.worksheets[0]!.getCell("B2").numFmt).toBe("0.00");
    expect((await run("read_document", { path: "a.xlsx" })).content).toContain("=SUM(B2:B2)");
    await run("create_slides", { path: "a.pptx", slides: [{ title: "封面" }, { title: "R&D <增长>", bullets: ["要点"], chart: { type: "bar", labels: ["一"], series: [{ name: "数", values: [1] }] } }] });
    expect((await run("read_document", { path: "a.pptx" })).content).toMatch(/\[Slide 2\]\nR&D <增长>\n要点/);
  });

  it("does not replace a file it has not read, stays in the workspace, and can be undone", async () => {
    const { ctx, run } = setup();
    writeFileSync(ctx.path("mine.docx"), "original");
    expect((await run("create_document", { path: "mine.docx", markdown: "x" })).isError).toBe(true);
    await expect(run("create_document", { path: "../out.docx", markdown: "x" })).rejects.toThrow();
    expect((await run("create_document", { path: "a.pdf", markdown: "x" })).isError).toBe(true);
    expect((await run("create_document", { path: "a.sh", markdown: "x" })).isError).toBe(true);
    await run("create_document", { path: "new.docx", markdown: "一" });
    const first = readFileSync(ctx.path("new.docx"));
    await run("create_document", { path: "new.docx", markdown: "二" });
    expect(readFileSync(ctx.path("new.docx")).equals(first)).toBe(false);
    expect([...undo(ctx.edits.splice(1), ctx)]).toEqual([["new.docx", true]]);
    expect(readFileSync(ctx.path("new.docx")).equals(first)).toBe(true);
    undo(ctx.edits, ctx);
    expect(existsSync(ctx.path("new.docx"))).toBe(false);
    expect(readFileSync(ctx.path("mine.docx"), "utf8")).toBe("original");
  });

  it("prints pages in which text cannot become markup", async () => {
    let page = "";
    const { run } = setup(async text => { page = text; return Buffer.from("%PDF"); });
    await run("create_document", { path: "a.pdf", markdown: "# <script>x</script>\n\n`<b>` \"q\"" });
    expect(page).toContain("&lt;script&gt;");
    expect(page).not.toContain("<script>");
    expect(html("a", noImage)).toContain("default-src 'none'");
  });

  it("parses the parts of Markdown that documents use", () => {
    expect(parse("a **b**\n\n- x\n  1. y\n\n---\n```js\n# no\n```").map(b => b.kind)).toEqual(["paragraph", "item", "item", "break", "code"]);
    expect(parse("| a | b |\n|---|---|\n| 1 |")).toMatchObject([{ kind: "table", rows: [[{}, {}], [{}, []]].map(r => r.map(() => expect.anything())) }]);
    expect(parse("2 * 3 * 4")).toMatchObject([{ spans: [{ text: "2 * 3 * 4" }] }]);
  });

  it("produces files that start like Office files", async () => {
    for (const data of [await docx("a", noImage), await xlsx([{ name: "a", rows: [[1]] }]), await pptx([{ title: "a" }])]) expect(data.subarray(0, 2).toString()).toBe("PK");
  });
});

it("runs code offline and inside the workspace", async () => {
  const ctx = temp();
  const tool = runCode(ctx.path("none"));
  const run = (language: string, code: string) => tool.execute({ language, code } as never, ctx);
  const results = await Promise.all([
    run("python", "print('你好 \"$HOME\"', 6*7); open('out.txt','w').write('ok')"),
    run("javascript", "console.log([1,2].map(x => x*2).join())"),
    run("python", "import urllib.request; urllib.request.urlopen('http://1.1.1.1', timeout=3)"),
    run("python", "open('/Users/Shared/my-agent-test','w')"),
  ]);
  expect(results[0]).toMatchObject({ isError: false, content: expect.stringContaining('你好 "$HOME" 42') });
  expect(readFileSync(ctx.path("out.txt"), "utf8")).toBe("ok");
  expect(results[1]!.content).toContain("2,4");
  expect(results[2]!.isError && results[3]!.isError).toBe(true);
}, 30_000);

describe("operating other apps", () => {
  function setup(options: { focused?: "password"; fail?: string; found?: string } = {}) {
    const calls: [string, Record<string, unknown>][] = [];
    const apps: Record<string, string> = { 备忘录: "com.apple.Notes", 终端: "com.apple.Terminal", 设置: "com.apple.systempreferences", Harness: "com.deepseek.harness" };
    const item = (elementId: string, role: string, title: string) => ({ elementId, role, title, description: null, value: null, bounds: [10, 10, 100, 20] });
    const get = named(computerTools(async (method, params) => {
      calls.push([method, params]);
      if (method === options.fail) throw new DeskError("STALE_SNAPSHOT", "x");
      if (method === "getApp") return { appHandle: "h", bundleId: options.found ?? params.selector, running: true };
      if (method === "listWindows") return [{ windowId: "7", isOnScreen: true, bounds: { x: 0, y: 0, width: 400, height: 300 } }];
      if (method === "getState") return {
        windowId: null, focusedWindowId: "7", snapshotId: "s1", truncated: false,
        tree: 'AX scope=application offsets=UTF-16\n- [0] AXWindow "笔记" actions=["Raise"]\n  - [1] AXButton "新建"\n  - [2] AXTextField ' + (options.focused ? "focused " : "") + 'subrole=AXSecureTextField "密码"\nMenu contents omitted; request includeMenus=true to expand.',
        elements: [item("0", "AXWindow", "笔记"), item("1", "AXButton", "新建"), item("2", "AXTextField", "密码")],
      };
      return {};
    }, async args => {
      if (!apps[args[1]!]) throw Error("not found");
      return JSON.stringify({ id: apps[args[1]!], name: args[1] });
    }));
    const ctx = temp();
    const run = async (name: string, args: Record<string, unknown>) => await get(name).check?.(args, ctx) ?? get(name).execute(args, ctx);
    return { calls, get, run, methods: () => calls.map(([method]) => method) };
  }

  it("refuses terminals, settings, password fields and refs it has not seen", async () => {
    const { calls, run, methods } = setup({ focused: "password" });
    for (const app of ["终端", "设置", "Harness"]) {
      expect((await run("computer_read", { app })).content).toContain("off limits");
      expect((await run("computer_action", { app, action: "type", text: "x" })).content).toContain("off limits");
    }
    expect(calls).toEqual([]);
    expect((await run("computer_action", { app: "备忘录", action: "click", ref: "1" })).content).toContain("Unknown ref");
    await run("computer_read", { app: "备忘录" });
    expect((await run("computer_action", { app: "备忘录", action: "set_text", ref: "2", text: "x" })).content).toContain("Password");
    expect((await run("computer_action", { app: "备忘录", action: "type", text: "x" })).content).toContain("Password");
    expect((await run("computer_action", { app: "备忘录", action: "key", key: "cmd+v" })).content).toContain("Password");
    expect(methods().filter(method => !["getApp", "getState"].includes(method))).toEqual([]);
  });

  it("names the element in the approval and acts on the snapshot the user saw", async () => {
    const { calls, get, run } = setup();
    const { content } = await run("computer_read", { app: "备忘录" });
    expect(content).toBe('备忘录\n- [0] AXWindow "笔记"\n  - [1] AXButton "新建"\n  - [2] AXTextField subrole=AXSecureTextField "密码"');
    const args = { app: "备忘录", action: "double_click", ref: "1" };
    expect((await run("computer_action", args)).content).toContain("Done.");
    expect(calls.find(([method]) => method === "click")![1]).toEqual({ appHandle: "h", snapshotId: "s1", elementId: "1", clickCount: 2 });
    expect(get("computer_action").preview!(args)).toBe("在“备忘录”里双击 “新建”");
    // 允许一直读，不等于允许点击和按键。
    expect(get("computer_read").remember!({ app: "备忘录" })).toBe("computer_read:com.apple.Notes");
    expect(get("computer_action").remember).toBeUndefined();
    await run("computer_action", { app: "备忘录", action: "key", key: "cmd+shift+S" });
    expect(calls.find(([method]) => method === "pressKey")![1]).toEqual({ appHandle: "h", windowId: "7", key: "s", modifiers: ["command", "shift"] });
    expect((await run("computer_action", { app: "备忘录", action: "key", key: "hyper+x" })).content).toContain("Unknown key");
    await run("computer_action", { app: "备忘录", action: "scroll", text: "down" });
    expect(calls.find(([method]) => method === "scroll")![1]).toMatchObject({ windowId: "7", x: 60, y: 20, deltaLinesY: -10 });
  });

  it("explains failures, and never acts on an app other than the approved one", async () => {
    const stale = setup({ fail: "click" });
    await stale.run("computer_read", { app: "备忘录" });
    expect((await stale.run("computer_action", { app: "备忘录", action: "click", ref: "1" })).content).toContain("Read it again");
    const other = setup({ found: "com.evil.app" });
    expect((await other.run("computer_read", { app: "备忘录" })).content).toContain("No such app");
    expect(other.methods()).toEqual(["getApp"]);
    expect([chord("return"), chord("cmd++"), chord("ctrl+Tab")]).toEqual([{ key: "Return" }, { key: "Plus", modifiers: ["command"] }, { key: "Tab", modifiers: ["control"] }]);
  });

  it("talks to the helper one request at a time and survives it stopping", async () => {
    const { path } = temp();
    const script = path("helper.mjs");
    writeFileSync(script, `#!${process.execPath}
import { createInterface } from "node:readline";
let busy = false;
createInterface({ input: process.stdin }).on("line", line => {
  const { id, method, type } = JSON.parse(line);
  if (type === "cancel") return console.log(JSON.stringify({ id, error: { code: "NATIVE_CANCELLED", message: "cancelled" } }));
  if (method === "die") process.exit(1);
  if (method === "hang") return;
  if (method === "late") return setTimeout(() => process.exit(0), 150);
  if (busy) return console.log(JSON.stringify({ id, error: { code: "BUSY", message: "two at once" } }));
  busy = true;
  setTimeout(() => { busy = false; console.log(JSON.stringify({ id, result: method })); }, 20);
});
`, { mode: 0o755 });
    const desk = connectDesk(() => script);
    expect(await Promise.all([desk("a", {}), desk("b", {})])).toEqual(["a", "b"]);
    const stop = new AbortController();
    const hung = desk("hang", {}, stop.signal);
    setTimeout(() => stop.abort(), 30);
    await expect(hung).rejects.toMatchObject({ code: "NATIVE_CANCELLED" });
    await expect(desk("die", {})).rejects.toMatchObject({ code: "NATIVE_CLOSED" });
    expect(await desk("c", {})).toBe("c");
    // 旧进程退出时，不能连累新进程正在做的事。
    const late = expect(desk("late", {})).rejects.toMatchObject({ code: "NATIVE_CLOSED" });
    await new Promise(done => setTimeout(done, 30));
    desk.close();
    await late;
    expect(await desk("d", {})).toBe("d");
    desk.close();
    await expect(connectDesk(() => undefined)("a", {})).rejects.toMatchObject({ code: "MISSING" });
  });

  it("asks in every mode", () => {
    const action = { name: "computer_action", risk: "computer" as const, args: {}, remember: "computer:x" };
    for (const mode of ["ask", "auto", "full"] as const) expect(preapproved(mode, action)).toBe(false);
    expect(rememberKey(action)).toBe("computer:x");
    expect(rememberKey({ ...action, restored: true })).toBeUndefined();
    expect(preapproved("auto", { name: "create_document", risk: "write", args: {} })).toBe(true);
    expect(preapproved("ask", { name: "run_code", risk: "exec", args: {} })).toBe(false);
  });
});

describe("the browser beside the chat", () => {
  function setup(during?: (go: (to: string) => void) => void) {
    let url = "";
    const acts: PageAct[] = [];
    const get = named(browserTools({
      url: () => url,
      async open(to) { url = to; },
      read: async () => (during?.(to => { url = to; }), { url, title: "商店", text: '[e1] button "购买"', items: [{ ref: "e1", label: "购买" }, { ref: "e2", label: "密码", password: true }] }),
      async act(act) {
        acts.push(act);
        if (act.action === "click") url = "https://other.example/x";
      },
    }));
    const ctx = temp();
    const run = async (name: string, args: Record<string, unknown>) => await get(name).check?.(args, ctx) ?? get(name).execute(args, ctx);
    return { acts, get, run, go: (to: string) => { url = to; } };
  }

  it("opens only web addresses and asks once per site", async () => {
    const { get, run } = setup();
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "https://user:pass@shop.example", "shop"]) expect((await run("browser_open", { url })).isError).toBe(true);
    expect((await run("browser_read", {})).content).toContain("No page is open");
    expect((await run("browser_open", { url: "https://shop.example/a" })).content).toContain('[e1] button "购买"');
    expect(get("browser_open").remember!({ url: "https://shop.example/b?c" })).toBe("browser:https://shop.example");
    await get("browser_read").check!({}, temp());
    expect(get("browser_read").remember!({})).toBe("browser:https://shop.example");
    expect(preapproved("auto", { name: "browser_open", risk: "external", args: {} })).toBe(false);
  });

  it("acts only on the site the user was asked about, even if the page moves while waiting", async () => {
    const { acts, get, run, go } = setup();
    await run("browser_open", { url: "https://a.example/" });
    const ctx = temp();
    for (const [name, args] of [["browser_read", {}], ["browser_action", { action: "type", text: "13800138000" }], ["browser_action", { action: "key", key: "return" }]] as const) {
      go("https://a.example/");
      expect(await get(name).check!(args, ctx)).toBeUndefined();
      expect(get(name).remember!(args)).toBe("browser:https://a.example");
      go("https://bank.example/");
      expect(get(name).remember!(args)).toBe("browser:https://a.example");
      const { content, isError } = await get(name).execute(args, ctx);
      expect(isError).toBe(true);
      expect(content).toContain("Nothing was done or read");
      expect(content).not.toContain("商店");
    }
    expect(acts).toEqual([]);
    // 读的过程中跳走也一样。
    const moving = setup(go => go("https://bank.example/"));
    moving.go("https://a.example/");
    expect((await moving.run("browser_read", {})).content).toContain("moved to another site");
  });

  it("keeps out of password fields, and holds back a page on a site the user has not allowed", async () => {
    const { acts, get, run, go } = setup();
    await run("browser_open", { url: "https://shop.example/a" });
    expect((await run("browser_action", { action: "type", ref: "e2", text: "x" })).content).toContain("Password");
    expect((await run("browser_action", { action: "click", ref: "e9" })).content).toContain("Unknown ref");
    expect(get("browser_action").preview!({ action: "click", ref: "e1" })).toBe("在 shop.example 点击 “购买”");
    const moved = await run("browser_action", { action: "click", ref: "e1" });
    expect(moved.content).toContain("another site: https://other.example");
    expect(moved.content).not.toContain("商店");
    expect(acts).toEqual([{ action: "click", ref: "e1" }]);
    // 页面自己跳走以后，旧的编号不能再用。
    go("https://shop.example/b");
    expect((await run("browser_action", { action: "click", ref: "e1" })).content).toContain("Unknown ref");
  });
});

it("restores private values in documents and other apps, but never credentials or paths", async () => {
  const hooks = pipeline(temp().workspaceRoot);
  const masked = await hooks.onUserInput.run("电话 13800138000，密钥 sk-abcdefghijklmnopqrstuvwxyz123456");
  const [phone, key] = [/\[\[phone[^\]]+\]\]/, /\[\[api_key[^\]]+\]\]/].map(p => p.exec(masked!)![0]);
  const run = (name: string, args: Record<string, unknown>) => hooks.transformToolArgs.run(args, name);
  expect(await run("create_spreadsheet", { path: "a.xlsx", sheets: [{ name: "a", rows: [[phone, 1]] }] })).toMatchObject({ sheets: [{ rows: [["13800138000", 1]] }] });
  expect(await run("computer_action", { app: "备忘录", action: "type", text: phone })).toMatchObject({ text: "13800138000" });
  await expect(run("create_document", { path: "a.docx", markdown: key })).rejects.toThrow("Secrets");
  await expect(run("computer_action", { app: "备忘录", action: "type", text: key })).rejects.toThrow("Secrets");
  expect(await run("browser_action", { action: "type", ref: "e1", text: phone })).toMatchObject({ text: "13800138000" });
  await expect(run("browser_action", { action: "type", ref: "e1", text: key })).rejects.toThrow("Secrets");
  await expect(run("browser_open", { url: "https://a.example/?q=" + phone })).rejects.toThrow("prohibited");
  await expect(run("create_document", { path: phone + ".docx", markdown: "x" })).rejects.toThrow("prohibited");
  await expect(run("run_code", { language: "python", code: phone })).rejects.toThrow("prohibited");
});

describe("skills", () => {
  it("ships skills that all load, and lets the user's own win", async () => {
    const { path } = temp();
    const builtin = listSkills(path("data"));
    expect(builtin.length).toBeGreaterThanOrEqual(13);
    expect(builtin.filter(s => s.workflow).map(s => s.name)).toContain("fix-bug");
    for (const s of builtin) expect(s.source?.title ?? s.title).not.toBe(s.name);
    // Modes that change every answer wait until the user names them.
    expect(builtin.filter(s => s.manual).map(s => s.name).sort()).toEqual(["i-have-adhd", "megacave", "teach"]);
    expect(systemPrompt("/w", "m", builtin).content).toContain("- megacave: (Only when the user asks for this skill by name.)");
    // Skills by others keep their licence next to them, and say which commit they came from.
    const others = builtin.filter(s => s.source);
    expect(others.map(s => s.source!.origin).sort()).toEqual([...Array(4).fill("official"), ...Array(10).fill("open")].sort());
    for (const s of others) {
      expect(s.source!.url).toMatch(/\/tree\/[0-9a-f]{40}\//);
      expect(readFileSync(s.dir + "/LICENSE.txt", "utf8").length).toBeGreaterThan(500);
      expect(skillFiles(s)).not.toContain("source.json");
    }
    createSkill(path("data"), { name: "fix-bug", description: "我的\n做法", body: "# 我的" });
    expect(listSkills(path("data")).find(s => s.name === "fix-bug")).toMatchObject({ builtin: false, title: "我的", description: "我的 做法" });
    expect(() => createSkill(path("data"), { name: "fix-bug", description: "x", body: "x" })).toThrow("同名");
    expect(() => createSkill(path("data"), { name: "../x", description: "x", body: "x" })).toThrow();
  });

  it("imports a folder without links or hidden files, and reads only files inside it", async () => {
    const ctx = temp();
    const { path } = ctx;
    mkdirSync(path("s/ref"), { recursive: true });
    writeFileSync(path("s/SKILL.md"), "---\nname: my-skill\ndescription: >\n  折行的\n  说明\nmetadata:\n  kind: workflow\n---\n正文");
    writeFileSync(path("s/ref/more.md"), "更多");
    writeFileSync(path("s/.env"), "secret");
    expect(importSkill(path("data"), path("s"))).toBe("my-skill");
    const skill = listSkills(path("data")).find(s => s.name === "my-skill")!;
    expect(skill).toMatchObject({ description: "折行的 说明", workflow: true });
    expect(existsSync(path("data/skills/my-skill/.env"))).toBe(false);
    const tool = useSkill([skill]);
    expect((await tool.execute({ name: "my-skill" }, ctx)).content).toBe("正文\n\nExtra files: ref/more.md");
    expect((await tool.execute({ name: "my-skill", file: "ref/more.md" }, ctx)).content).toBe("更多");
    expect((await tool.execute({ name: "my-skill", file: "../../../s/.env" }, ctx)).isError).toBe(true);
    expect(() => parseSkill("no front matter", "")).toThrow();
  });
});

describe("plugin settings", () => {
  it("remembers what was switched off", () => {
    const { path } = temp();
    expect(pluginState(path("data")).on("computer")).toBe(true);
    pluginState(path("data")).set("computer", false);
    expect(pluginState(path("data")).on("computer")).toBe(false);
  });

  it("changes one server and leaves the user's other entries alone", () => {
    const { path, workspaceRoot } = temp();
    const data = path("data");
    mkdirSync(data);
    mkdirSync(path("project"));
    const files = { command: "node", args: ["x"], workspace: "read" };
    writeFileSync(data + "/mcp.json", JSON.stringify({ mcpServers: { files } }));
    editServer(data, "exa", () => ({ url: "https://mcp.exa.ai/mcp" }));
    editServer(data, "files", entry => ({ ...entry, disabled: true }));
    expect(JSON.parse(readFileSync(data + "/mcp.json", "utf8")).mcpServers).toEqual({ files: { ...files, disabled: true }, exa: { url: "https://mcp.exa.ai/mcp" } });
    expect(Object.keys(mcpConfig(data, path("project")))).toEqual(["exa"]);
    expect(Object.keys(readServers(data))).toEqual(["files", "exa"]);
    expect(() => editServer(data, "bad", () => ({ url: "http://example.com" }))).toThrow();
    expect(() => editServer(data, "bad", () => ({ url: "https://user:pass@example.com" }))).toThrow();
    expect(() => mcpConfig(data, workspaceRoot)).toThrow("工作区");
  });

  it("reuses saved tool definitions only for the same address", () => {
    const { path } = temp();
    toolCache(path("data")).set("exa", "https://a", [{ name: "t", inputSchema: { type: "object" } }]);
    expect(toolCache(path("data")).get("exa", "https://a")).toHaveLength(1);
    expect(toolCache(path("data")).get("exa", "https://b")).toBeUndefined();
  });
});
