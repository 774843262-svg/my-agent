import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { call, fakeModel } from "./fake-model.mjs";

// 内置浏览器：真的窗口打开本机的两个小网站。模型是假的，网页、点击和按键都是真的。
const app = process.argv[2];
const dir = realpathSync(mkdtempSync(join(tmpdir(), "my-agent-web-")));
const [project, data, profile] = ["project", "data", "profile"].map((name) => { mkdirSync(join(dir, name)); return join(dir, name); });
const site = async (page) => {
  const server = createServer((request, response) => {
    if (request.url === "/file") return response.writeHead(200, { "content-disposition": "attachment; filename=a.zip" }).end("zip");
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page());
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
};
const other = await site(() => "<title>别处</title><p>另一个网站的内容");
const shop = await site(() => `<!doctype html><title>小店</title><h1>订单</h1><p>电话 13800138000<p hidden>看不见的字
<form><label>收件人 <input id=who></label><label>密码 <input type=password id=pw value=hunter2></label>
<label>陷阱 <input id=trap onfocus="who.focus()"></label><label>日期 <input type=date id=day></label>
<select id=size aria-label=尺码><option>小<option>大</select><button type=button id=ok>提交</button></form><div id=out></div><shadow-box></shadow-box>
<p style="margin-top:1500px"><a href="${other.url}" target=_blank>去别处</a> <a href="/file">下载</a>
<script>ok.onclick = (event) => { out.textContent = "收到 " + who.value + " " + size.value + " " + day.value + " 真实点击 " + event.isTrusted; };
customElements.define("shadow-box", class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: "open" }).innerHTML = "<button>影子按钮</button>"; } });
window.sawAgent = () => "agentRefs" in window || "myAgent" in window || typeof require;</script>`);

const seen = () => JSON.parse(bodies.at(-1)).messages.filter((m) => m.role === "tool").map((m) => m.content);
const ref = (pattern) => new RegExp(`\\[(e\\d+)\\] ${pattern}`).exec(seen().findLast((text) => /小店/.test(text)))[1];
const steps = [
  () => call("browser_open", { url: shop.url }),
  () => call("browser_action", { action: "type", ref: ref('text box "收件人'), text: "小明" }),
  () => call("browser_action", { action: "type", ref: ref('text box "密码'), text: "x" }),
  () => call("browser_action", { action: "type", ref: ref('text box "陷阱'), text: "不该出现" }),
  () => call("browser_action", { action: "type", ref: ref('text box "日期'), text: "2027-01-02" }),
  () => call("browser_action", { action: "select", ref: ref('list "尺码'), text: "大" }),
  () => call("browser_action", { action: "click", ref: ref('button "提交') }),
  () => call("browser_action", { action: "click", ref: ref('link "去别处') }),
  () => call("browser_read", {}),
  () => ({ content: "网页办完了" }),
  () => call("edit_file", { path: "a.txt", old_string: "", new_string: "hi" }),
  () => call("exit_plan_mode", { plan: "# 建一个文件\n1. 写 `a.txt`" }),
  () => ({ content: "计划批准了" }),
  () => ({ content: "第一轮做了一半" }),
  () => call("update_goal", { status: "complete", note: "检查过了" }),
  () => ({ content: "目标达成" }),
];
const { model, bodies } = await fakeModel(steps);
const env = { ...process.env, MY_AGENT_PROFILE: profile, MY_AGENT_DATA_DIR: data, MY_AGENT_MODEL: "fake", MY_AGENT_BASE_URL: `http://127.0.0.1:${model.address().port}`, MY_AGENT_API_KEY: "test-key-from-env" };
const root = new URL("../..", import.meta.url).pathname;
const electron = await _electron.launch({ ...(app ? { executablePath: app } : { args: [join(root, "desktop/build/app")] }), env });
const limit = setTimeout(() => { console.log("超时"); electron.process().kill("SIGKILL"); process.exit(1); }, 80_000);
const button = (page, name) => page.getByRole("button", { name, exact: true });
/** 在网页那一层里看，应用自己的窗口看不到它。 */
const inPage = (code) => electron.evaluate(({ webContents }, source) => webContents.getAllWebContents().find((item) => /^http/.test(item.getURL())).executeJavaScript(source), code);
try {
  const page = await electron.firstWindow();
  page.setDefaultTimeout(15000);
  const box = page.getByRole("textbox", { name: "输入消息" });
  await box.waitFor();
  await electron.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); dialog.showMessageBox = async () => ({ response: 0 }); }, project);
  await button(page, "选择文件夹").click();
  await button(page, "打开其他文件夹…").click();
  await button(page, "文件夹：project").waitFor();
  await box.fill("去小店下单");
  await box.press("Enter");

  await page.getByText("需要你批准：打开网页").waitFor();
  assert.ok((await page.locator(".approval").innerText()).includes(shop.url));
  assert.equal(await page.getByRole("region", { name: "浏览器" }).count(), 0, "批准前不能打开");
  await page.getByRole("button", { name: /不再询问|一直允许|本次运行/ }).first().click();
  // 同一个网站只问一次；到了另一个网站要重新问，之前不给模型看。
  await page.getByText("需要你批准：读取网页").waitFor();
  assert.ok((await page.locator(".approval").innerText()).includes(other.url));
  const before = seen();
  assert.match(before[0], /# 订单[\s\S]*\[\[phone:1:[\s\S]*影子按钮/);
  assert.ok(!/看不见的字|hunter2|13800138000/.test(bodies.join("")), "隐藏内容、密码和号码都不该给模型");
  assert.match(before[2], /Password fields are off limits/);
  assert.match(before[3], /moved the cursor to another field/);
  assert.match(before[6], /收到 小明 大 2027-01-02 真实点击 true/);
  assert.match(before[7], /another site/);
  const numbers = [...before.join("").matchAll(/\[e(\d+)\] text box "收件人/g)].map((match) => match[1]);
  assert.equal(new Set(numbers).size, numbers.length, "每次读到的编号都要不同");
  assert.ok(!bodies.join("").includes("另一个网站的内容"));
  await button(page, "允许这一次").click();
  await page.getByText("网页办完了").waitFor();
  assert.match(seen()[8], /另一个网站的内容/);

  // 用户自己用：地址栏、后退、下载会被拦下，网页碰不到应用。
  const pane = page.getByRole("region", { name: "浏览器" });
  await button(pane, "后退").click();
  await electron.evaluate(async ({ webContents }) => { for (let i = 0; i < 60 && !webContents.getAllWebContents().some((item) => item.getTitle() === "小店"); i++) await new Promise((done) => setTimeout(done, 50)); });
  assert.equal(await inPage("sawAgent()"), "undefined");
  const layout = await electron.evaluate(({ BrowserWindow }) => { const [window] = BrowserWindow.getAllWindows(); return { views: window.contentView.children.map((view) => view.getBounds()), window: window.getContentBounds() }; });
  const area = layout.views.at(-1);
  assert.ok(layout.views.length === 1 && area.width > 300 && area.x > 500 && area.x + area.width <= layout.window.width, JSON.stringify(layout));
  if (process.env.SHOTS) {
    await page.screenshot({ path: join(process.env.SHOTS, "browser-app.png") });
    const image = await electron.evaluate(async ({ webContents }) => (await webContents.getAllWebContents().find((item) => /^http/.test(item.getURL())).capturePage()).toPNG().toString("base64"));
    (await import("node:fs")).writeFileSync(join(process.env.SHOTS, "browser-page.png"), Buffer.from(image, "base64"));
  }
  await inPage('document.querySelector("a[href=\'/file\']").click()');
  await page.getByText("网页想下载文件，已经拦下").waitFor();
  // 设置打开时网页要让开。
  const count = () => electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length);
  await button(page, "设置").click();
  await page.waitForTimeout(300);
  assert.equal(await count(), 0);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  assert.equal(await count(), 1);
  await pane.getByRole("textbox").fill(other.url);
  await pane.getByRole("textbox").press("Enter");
  await electron.evaluate(async ({ webContents }) => { for (let i = 0; i < 60 && !webContents.getAllWebContents().some((item) => item.getTitle() === "别处"); i++) await new Promise((done) => setTimeout(done, 50)); });
  assert.equal(await inPage("document.title"), "别处");
  await button(pane, "关闭浏览器").click();
  await pane.waitFor({ state: "detached" });
  assert.equal(await count(), 0);

  // 计划模式：真的不让改文件，批准后退出；目标：自己推进到完成；导出：存成 ZIP。
  await button(page, "添加和指令").click();
  await page.getByRole("option", { name: /^计划/ }).click();
  await button(page, "退出计划模式").waitFor();
  await box.fill("建个文件");
  await box.press("Enter");
  await page.getByRole("region", { name: "计划写好了，请你过目" }).getByRole("heading", { name: "建一个文件" }).waitFor();
  assert.match(seen().at(-1), /Plan mode is on/);
  assert.equal(existsSync(join(project, "a.txt")), false);
  await button(page, "批准并开始").click();
  await page.getByText("计划批准了").waitFor();
  await button(page, "退出计划模式").waitFor({ state: "detached" });
  await box.fill("/goal 把事情做完");
  await box.press("Enter");
  await page.getByText("目标达成").waitFor();
  await page.getByText("已完成 · 第 2/25 轮 · 检查过了").waitFor();
  const zip = join(dir, "out.zip");
  await electron.evaluate(({ dialog, shell }, path) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: path }); shell.showItemInFolder = (file) => { globalThis.shown = file; }; shell.openExternal = async (url) => { globalThis.external = url; }; }, zip);
  await box.fill("/export");
  await box.press("Enter");
  await electron.evaluate(async () => { for (let i = 0; i < 60 && !globalThis.shown; i++) await new Promise((done) => setTimeout(done, 50)); });
  assert.ok(existsSync(zip));
  await box.fill("/feedback 按钮太小\n第二行 & 符号");
  await box.press("Enter");
  await electron.evaluate(async () => { for (let i = 0; i < 60 && !globalThis.external; i++) await new Promise((done) => setTimeout(done, 50)); });
  const link = new URL(await electron.evaluate(() => globalThis.external));
  assert.deepEqual([link.host, link.searchParams.get("title"), link.searchParams.get("body")], ["github.com", "按钮太小", "按钮太小\n第二行 & 符号"]);
  console.log("内置浏览器、计划和目标端到端检查全部通过");
} catch (error) {
  console.log("失败\n" + (error.stack ?? error) + "\n" + bodies.at(-1)?.slice(-1500));
  if (process.env.SHOTS) await electron.windows()[0]?.screenshot({ path: join(process.env.SHOTS, "web-failed.png") }).catch(() => {});
  process.exitCode = 1;
} finally {
  await electron.close().catch(() => {});
  clearTimeout(limit);
  for (const server of [model, shop.server, other.server]) server.close();
}
