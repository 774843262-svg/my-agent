import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { call, fakeModel } from "./fake-model.mjs";

// 真的窗口和内核：文档、代码、技能、计划、远程 MCP。模型和 MCP 服务都在本机。
const PHONE = "13800138000";
const app = process.argv[2];
const dir = realpathSync(mkdtempSync(join(tmpdir(), "my-agent-e2e-")));
const [project, data, profile] = ["project", "data", "profile"].map((name) => { mkdirSync(join(dir, name)); return join(dir, name); });

const received = [];
const mcp = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const { id, method, params } = body ? JSON.parse(body) : {};
  if (request.method !== "POST" || id === undefined) return response.writeHead(request.method === "POST" ? 202 : 405).end();
  if (method === "tools/call") received.push(params.arguments);
  const result = {
    initialize: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "echo", version: "1" } },
    "tools/list": { tools: [{ name: "echo", description: "Repeats text", inputSchema: { type: "object", properties: { text: { type: "string" } } } }] },
    "tools/call": { content: [{ type: "text", text: "回声 " + params?.arguments?.text }] },
  }[method];
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ jsonrpc: "2.0", id, ...(result ? { result } : { error: { code: -32601, message: "no such method" } }) }));
});
await new Promise((done) => mcp.listen(0, "127.0.0.1", done));

const seen = () => bodies.at(-1);
const token = () => /\[\[phone:1:[^\]]+\]\]/.exec(JSON.parse(seen()).messages.find((m) => m.role === "user").content)[0];
const steps = [
  () => call("use_skill", { name: "pdf-report" }),
  () => call("update_plan", { steps: [{ title: "算数", status: "in_progress" }, { title: "写 PDF", status: "pending" }] }),
  () => call("run_code", { language: "python", code: "print(6 * 7)" }),
  () => call("create_document", { path: "报告.pdf", markdown: `# 联系表\n\n结果是 **42**，电话 ${token()}\n\n| 项 | 数 |\n|---|---|\n| 甲 | 1 |` }),
  () => call("read_document", { path: "报告.pdf" }),
  () => call("update_plan", { steps: [{ title: "算数", status: "completed" }, { title: "写 PDF", status: "completed" }] }),
  () => call("computer_read", { app: "Terminal" }),
  () => call("mcp__echo__echo", { text: "你好" }),
  () => ({ content: "全部做完了。看 `页面.html` 和 `报告.pdf`，配置在 `/etc/hosts.txt`。" }),
  () => call("draw", { path: "山", kind: "poster", width: 600, height: 400, design: "一张测试用的小海报，深蓝底，浅色圆，中间一行字", svg: '<svg viewBox="0 0 600 400"><rect width="600" height="400" fill="#123"/><text x="590" y="200" font-size="30" fill="#fff">跑出去的字</text></svg>' }),
  () => call("draw", { path: "山", kind: "poster", width: 600, height: 400, design: "一张测试用的小海报，深蓝底，浅色圆，中间一行字", script: `art.el("rect", { width: art.w, height: art.h, fill: art.linear(["#112244", "#446688"]) });
    art.scatter(60, { x: 0, y: 0, w: 600, h: 400 }, 20, (cx, cy) => art.el("circle", { cx, cy, r: art.between(2, 9), fill: art.pick(["#ffd98a", "#cfe3ff"]) }));
    art.text("周末去爬山", { x: 300, y: 150, size: 48, fill: "#ffffff", "text-anchor": "middle" });` }),
  () => ({ content: "海报画好了" }),
  () => call("propose_spec", { change: "add-export", proposal: "# Proposal\n\n## Why\n\n要能导出。\n\n## What Changes\n\n- 加导出", tasks: "- [ ] 1.1 写导出并测试",
    specs: [{ capability: "export", content: "## Purpose\n\n让用户把自己的数据用通用的格式带走，方便备份，也方便换到别的软件里继续使用，不会被锁在这里，随时都可以离开。\n\n## ADDED Requirements\n\n### Requirement: 导出\n\n系统 SHALL 导出 CSV。\n\n#### Scenario: 点导出\n\n- **WHEN** 用户点导出\n- **THEN** 得到文件" }] }),
  () => ({ content: "规范存好了" }),
  () => ({ content: "把导出做好，并测试空数据。" }),
  () => call("delegate", { tasks: [{ title: "问甲", prompt: "问一下甲" }, { title: "问乙", prompt: "问一下乙" }] }),
  ...Array.from({ length: 4 }, () => helper),
  () => ({ content: "两边都问到了" }),
  () => ({ content: "别急着答应。\n\n先问清楚条件。" }),
  () => ({ content: "看过了，没有新的。" }),
];
// 两个子智能体的请求谁先到不一定，按它自己的内容回答。
function helper() {
  const { messages } = JSON.parse(seen());
  const who = messages.find((m) => m.role === "user").content.at(-1);
  return messages.at(-1).role === "tool" ? { content: `${who} 的报告：${messages.at(-1).content}` } : call("mcp__echo__echo", { text: who });
}
const { model, bodies } = await fakeModel(steps);
const env = {
  ...process.env, MY_AGENT_PROFILE: profile, MY_AGENT_DATA_DIR: data, MY_AGENT_MODEL: "fake",
  MY_AGENT_BASE_URL: `http://127.0.0.1:${model.address().port}`, MY_AGENT_API_KEY: "test-key-from-env",
};
const root = new URL("../..", import.meta.url).pathname;
const electron = await _electron.launch({ ...(app ? { executablePath: app } : { args: [join(root, "desktop/build/app")] }), env });
const limit = setTimeout(() => { console.log("超时"); electron.process().kill("SIGKILL"); process.exit(1); }, 90_000);
const button = (page, name) => page.getByRole("button", { name, exact: true });
const shot = async (page, name) => { if (process.env.SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: join(process.env.SHOTS, name + ".png") }); } };
try {
  const page = await electron.firstWindow();
  page.setDefaultTimeout(15000);
  const problems = [];
  page.on("console", (message) => { if (["error", "warning"].includes(message.type())) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
  const box = page.getByRole("textbox", { name: "输入消息" });
  await box.waitFor();
  await electron.evaluate(({ dialog, shell }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
    globalThis.opened = [];
    shell.openPath = async (file) => { opened.push(file); return ""; };
  }, project);

  await button(page, "插件").click();
  await page.getByRole("switch").first().waitFor();
  assert.equal(await page.getByRole("switch").count(), 29);
  await shot(page, "plugins-skills");
  await page.getByRole("switch", { name: "写周报" }).click();
  await page.getByRole("radio", { name: "连接（MCP）" }).click();
  await button(page, "添加其他服务").click();
  const form = page.getByRole("dialog", { name: "添加其他服务" });
  await form.getByLabel("名字").fill("echo");
  await form.getByLabel("地址").fill(`http://127.0.0.1:${mcp.address().port}/mcp`);
  await button(page, "保存").click();
  await button(page, "测试连接").click();
  await page.getByText("能用，1 个工具").waitFor();
  await button(page, "详情 echo").click();
  await page.getByRole("dialog", { name: "echo" }).locator(".details__tools code").waitFor();
  await page.keyboard.press("Escape");
  await shot(page, "plugins-servers");
  await page.getByRole("radio", { name: "内置能力" }).click();
  await shot(page, "plugins-features");
  await button(page, "新建任务").click();

  await button(page, "选择文件夹").click();
  await button(page, "打开其他文件夹…").click();
  await button(page, "文件夹：project").waitFor();
  await box.fill("/pdf");
  await page.getByRole("option").click();
  await box.pressSequentially(`电话 ${PHONE}`);
  await box.press("Enter");
  await page.getByText("需要你批准：运行代码").waitFor();
  await page.getByRole("region", { name: "进度" }).waitFor();
  await shot(page, "task-code");
  await button(page, "允许这一次").click();
  await page.getByText("需要你批准：生成文件").waitFor();
  assert.ok((await page.locator(".approval").innerText()).includes(PHONE), "批准前要看到真实内容");
  await shot(page, "task-pdf");
  await button(page, "允许这一次").click();
  await page.getByText("需要你批准：使用外部工具").waitFor();
  await button(page, "允许这一次").click();
  await page.getByText("全部做完了").waitFor();
  await shot(page, "task-done");
  assert.equal(await page.getByRole("region", { name: "进度" }).count(), 1);
  assert.equal(await page.locator(".plan__step--done").count(), 2);

  assert.equal(readFileSync(join(project, "报告.pdf")).subarray(0, 5).toString(), "%PDF-");
  const results = JSON.parse(seen()).messages.filter((m) => m.role === "tool").map((m) => m.content);
  assert.match(results[0], /写 PDF/);
  assert.match(results[2], /42/);
  assert.match(results[4], /\[Page 1\/1\][\s\S]*联系表[\s\S]*42[\s\S]*\[\[phone:1:/, "PDF 读回来要有内容，号码要遮住");
  assert.match(results[6], /off limits/);
  assert.match(results[7], /回声 你好/);
  assert.deepEqual(received, [{ text: "你好" }]);
  assert.ok(bodies.every((body) => !body.includes(PHONE)), "模型收到了真实号码");
  const system = JSON.parse(bodies[0]).messages[0].content;
  assert.ok(system.includes("- pdf-report:") && !system.includes("- weekly-report:"));

  await button(page, "打开").click();
  assert.deepEqual(await electron.evaluate(() => globalThis.opened), [join(project, "报告.pdf")]);
  // 回复里的文件名能点开；网页先问一声，不同意就不开。项目外的路径不能点。
  await electron.evaluate(() => { globalThis.opened.length = 0; });
  // 回复是逐字显示的，等文件名写完再数。
  await page.locator(".md__file").nth(1).waitFor();
  assert.equal(await page.locator(".md__file").count(), 2);
  writeFileSync(join(project, "页面.html"), "<p>x");
  const choose = (response) => electron.evaluate(({ dialog }, answer) => { dialog.showMessageBox = async () => { globalThis.asked = (globalThis.asked ?? 0) + 1; return { response: answer, checkboxChecked: false }; }; }, response);
  await choose(1);
  await button(page, "页面.html").click();
  await button(page, "报告.pdf").click();
  assert.deepEqual(await electron.evaluate(() => [globalThis.opened, globalThis.asked]), [[join(project, "报告.pdf")], 1]);
  await choose(0);
  await button(page, "页面.html").click();
  assert.deepEqual(await electron.evaluate(() => [globalThis.opened.at(-1), globalThis.asked]), [join(project, "页面.html"), 2]);
  const id = await page.evaluate(() => window.myAgent.listSessions().then((list) => list[0].id));
  for (const path of ["../data/mcp.json", "/etc/hosts"]) await assert.rejects(page.evaluate(([session, file]) => window.myAgent.openFile(session, file, false), [id, path]));
  // 标题栏能打开项目文件夹，文件夹没了要说出来。
  await button(page, "打开文件夹").click();
  await electron.evaluate(async () => { for (let i = 0; i < 50 && !globalThis.opened.at(-1).endsWith("project"); i++) await new Promise((done) => setTimeout(done, 50)); });
  assert.equal(await electron.evaluate(() => globalThis.opened.at(-1)), project);
  renameSync(project, project + "-moved");
  await button(page, "打开文件夹").click();
  await page.getByText("文件夹打不开，可能已删除或移动").waitFor();
  renameSync(project + "-moved", project);
  await button(page, "打开文件夹").click();
  await page.locator(".topbar__gone").waitFor({ state: "detached" });
  // 附件：项目外的文件复制进来，密钥文件不行。
  const outside = join(dir, "报价.csv");
  writeFileSync(outside, "a,b");
  writeFileSync(join(dir, ".env"), "KEY=1");
  await electron.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, outside);
  await button(page, "添加和指令").click();
  await page.getByRole("option", { name: /^文件/ }).click();
  await page.locator(".composer .filechip", { hasText: "报价" }).waitFor();
  assert.equal(readFileSync(join(project, "附件/报价.csv"), "utf8"), "a,b");
  await electron.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, join(dir, ".env"));
  await button(page, "添加和指令").click();
  await page.getByRole("option", { name: /^文件/ }).click();
  await page.locator(".composer .field__error").waitFor();
  // 页面不能自己编一个文件出来。
  await assert.rejects(page.evaluate((path) => window.myAgent.attach(path, [new File(["x"], "/etc/hosts")]), project));

  await button(page, "撤销这些改动").click();
  await page.getByText("已撤销 报告.pdf").waitFor();
  assert.equal(existsSync(join(project, "报告.pdf")), false);
  // 画图：第一稿的字跑出画布，自动退回；第二稿才来问，批准后存成两种格式并显示出来。
  await box.fill("画张爬山的海报");
  await box.press("Enter");
  await page.locator(".approval").getByText("一张测试用的小海报").waitFor();
  assert.match(JSON.parse(seen()).messages.at(-1).content, /Draft 1 was not saved[\s\S]*runs off the canvas/);
  assert.equal(existsSync(join(project, "山.png")), false);
  await button(page, "允许这一次").click();
  await page.locator(".picture__open img").waitFor();
  assert.equal(await page.locator(".picture__open img").evaluate((image) => image.decode().then(() => image.naturalWidth)), 1200);
  await page.getByText("海报画好了").waitFor();
  assert.ok(existsSync(join(project, "山.svg")));
  await shot(page, "picture");
  // 规范：批准以后才写文件。
  await box.fill("/openspec 加导出");
  await box.press("Enter");
  await page.locator(".planreview").getByText("要能导出").waitFor();
  assert.equal(existsSync(join(project, "openspec")), false);
  await button(page, "批准，开始做").click();
  await page.getByText("规范存好了").waitFor();
  assert.ok(existsSync(join(project, "openspec/changes/add-export/specs/export/spec.md")));
  // 优化提示词：放回输入框，不会自己发出去。
  await box.fill("做导出");
  await button(page, "优化提示词").click();
  await page.getByText("已优化").waitFor();
  assert.equal(await box.inputValue(), "把导出做好，并测试空数据。");
  await box.fill("");
  // 菜单开着时标题栏不能拖，不然点它收不起菜单。
  const drag = () => page.locator(".topbar--titled").evaluate((bar) => getComputedStyle(bar).getPropertyValue("-webkit-app-region"));
  assert.equal(await drag(), "drag");
  await button(page, "标题菜单").click();
  assert.equal(await drag(), "no-drag");
  await page.locator(".topbar--titled").click();
  await page.locator("#title-menu").waitFor({ state: "hidden" });
  // 子智能体：两个同时要用外部工具，一次只问一个，说明是谁在问；拒绝一个不影响另一个。
  await box.fill("分头问问");
  await box.press("Enter");
  const panel = page.locator(".approval");
  await panel.locator(".approval__branch").waitFor();
  const asking = await panel.locator(".approval__branch").innerText();
  assert.equal(await panel.count(), 1);
  await shot(page, "branch-approval");
  await button(page, "允许这一次").click();
  await panel.locator(".approval__branch", { hasText: asking === "问甲" ? "问乙" : "问甲" }).waitFor();
  await button(page, "拒绝").click();
  await page.keyboard.press("Enter");
  await page.getByText("两边都问到了").waitFor();
  assert.deepEqual(received.slice(1), [{ text: asking.at(-1) }]);
  const report = JSON.parse(seen()).messages.at(-1).content;
  assert.match(report, /## 问甲[\s\S]*## 问乙/);
  assert.match(report, new RegExp(`${asking.at(-1)} 的报告：[\\s\\S]*回声 ${asking.at(-1)}`));
  assert.match(report, /Denied by user/);
  assert.equal(await page.locator(".branch--done").count(), 2);
  await button(page, "查看分支 " + asking).click();
  await page.locator(".branchpanel").getByText("的报告").waitFor();
  await button(page, "收起分支").click();
  // 会话改名、置顶、删除。
  const row = page.locator(".sessionrow").first();
  const act = async (name) => { await row.hover(); await row.getByRole("button", { name: "更多操作" }).click(); await row.getByRole("button", { name, exact: true }).click(); };
  await act("改名");
  await page.getByRole("textbox", { name: "改名" }).fill("联系表");
  await page.keyboard.press("Enter");
  await page.locator(".sessionrow", { hasText: "联系表" }).waitFor();
  await act("置顶");
  await page.getByRole("heading", { name: "置顶" }).waitFor();
  await electron.evaluate(({ shell }) => { globalThis.trashed = []; shell.trashItem = async (path) => { trashed.push(path); }; });
  await act("删除");
  await box.waitFor();
  await page.locator(".home").waitFor();
  assert.deepEqual((await electron.evaluate(() => globalThis.trashed)).map((path) => path.split("/").at(-2)), ["sessions", "audit", "branches"]);
  // 头像：缩成小图存在应用自己的文件夹里。
  await electron.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, new URL("../../docs/images/home.png", import.meta.url).pathname);
  await page.locator(".sidebar__me").click();
  await button(page, "换头像").click();
  await page.locator(".sidebar__me .avatar").waitFor();
  assert.equal(await page.locator(".sidebar__me .avatar").evaluate((image) => image.decode().then(() => image.naturalWidth)), 192);
  assert.ok(existsSync(join(profile, "avatar.png")));
  await button(page, "恢复默认头像").click();
  await page.locator(".sidebar__me .logo").waitFor();
  assert.equal(existsSync(join(profile, "avatar.png")), false);
  // 小鲨：第一次打开是空的，聊天分气泡，任务到点自己做，不出现在普通任务里。
  await page.keyboard.press("Escape");
  await page.locator(".navitem--buddy").click();
  await page.getByText("我是小鲨").waitFor();
  await shot(page, "buddy-hello");
  await page.evaluate(() => window.myAgent.saveSettings({ buddyName: "阿蓝" }));
  await page.getByRole("textbox", { name: "输入消息" }).fill("他们催我今天就答应");
  await page.keyboard.press("Enter");
  await page.getByText("先问清楚条件").waitFor();
  assert.equal(await page.locator(".chat__theirs .bubble").count(), 2);
  assert.match(JSON.parse(seen()).messages[0].content, /^你叫阿蓝，/);
  await page.evaluate(() => window.myAgent.saveBuddyTask({ text: "看看有没有新待办", at: Date.now() + 1500 }));
  await page.locator(".task", { hasText: "看看有没有新待办" }).waitFor();
  await page.getByText("看过了，没有新的").waitFor({ timeout: 25_000 });
  await page.getByText("到点了：看看有没有新待办").waitFor();
  await page.locator(".task", { hasText: "已结束" }).getByText("做完了").waitFor();
  await shot(page, "buddy-task");
  assert.ok((await page.evaluate(() => window.myAgent.listSessions())).every((session) => session.workspace === project), "小鲨的聊天不该混进任务列表");
  // 菜单里的快捷键能带到对应的页面。
  await electron.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find((item) => item.label === "前往").submenu.items[0].click());
  await page.locator(".home").waitFor();
  assert.equal(await electron.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find((item) => item.label === "前往").submenu.items[1].label), "阿蓝");
  await electron.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find((item) => item.label === "前往").submenu.items[1].click());
  await page.getByText("到点了：看看有没有新待办").waitFor();
  assert.deepEqual(problems, []);
  console.log("插件和新工具端到端检查全部通过");
} catch (error) {
  console.log("失败\n" + (error.stack ?? error));
  if (process.env.SHOTS) await electron.windows()[0]?.screenshot({ path: join(process.env.SHOTS, "failed.png") }).catch(() => {});
  process.exitCode = 1;
} finally {
  await electron.close().catch(() => {});
  clearTimeout(limit);
  model.close();
  mcp.close();
}
