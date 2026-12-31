import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { fakeModel } from "./fake-model.mjs";

// 真应用里的终端、运行代码和支线对话。shell 用一个空的主目录，不碰用户自己的配置。
const app = process.argv[2];
const dir = realpathSync(mkdtempSync(join(tmpdir(), "my-agent-term-")));
const [project, home, other] = ["project", "home", "other"].map((name) => { mkdirSync(join(dir, name)); return join(dir, name); });
writeFileSync(join(home, ".zshrc"), "PROMPT='ready> '\n");
const reply = "跑这两段：\n\n```python\nprint(6 * 7)\n```\n\n```bash\necho one > made.txt\necho two >> made.txt\n```\n";
const { model, bodies } = await fakeModel([() => ({ content: reply }), () => ({ content: "支线的回答" }), () => ({ content: "第二个项目" })]);
const env = { ...process.env, HOME: home, SHELL: "/bin/zsh", ZDOTDIR: "", MY_AGENT_PROFILE: join(dir, "profile"), MY_AGENT_DATA_DIR: join(dir, "data"), MY_AGENT_MODEL: "fake", MY_AGENT_BASE_URL: `http://127.0.0.1:${model.address().port}`, MY_AGENT_API_KEY: "test-key-from-env" };
const electron = await _electron.launch({ ...(app ? { executablePath: app } : { args: [join(new URL("../..", import.meta.url).pathname, "desktop/build/app")] }), env });
const limit = setTimeout(() => { console.log("超时"); electron.process().kill("SIGKILL"); process.exit(1); }, 60_000);
const button = (page, name) => page.getByRole("button", { name, exact: true });
const until = async (check, what) => { for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise((done) => setTimeout(done, 100)); } throw Error("等不到：" + what); };
const inView = (code) => electron.evaluate(({ webContents }, source) => webContents.getAllWebContents().find((item) => item.getURL().endsWith("terminal.html")).executeJavaScript(source), code);
const screen = () => inView('document.querySelector(".xterm-rows")?.innerText ?? ""').then((text) => text.replaceAll("\u00a0", " ")).catch(() => "");
const type = (events) => electron.evaluate(({ webContents }, list) => { const view = webContents.getAllWebContents().find((item) => item.getURL().endsWith("terminal.html")); view.focus(); for (const event of list) view.sendInputEvent(event); }, events);
const enter = [{ type: "keyDown", keyCode: "Return" }, { type: "char", keyCode: "\r" }, { type: "keyUp", keyCode: "Return" }];
const line = (text) => type([...[...text].map((keyCode) => ({ type: "char", keyCode })), ...enter]);
const attached = () => electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.some((view) => view.webContents?.getURL().endsWith("terminal.html")));
try {
  const page = await electron.firstWindow();
  page.setDefaultTimeout(15_000);
  const box = page.getByRole("textbox", { name: "输入消息" });
  await box.waitFor();
  await electron.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, project);
  await button(page, "选择文件夹").click();
  await button(page, "打开其他文件夹…").click();
  await button(page, "文件夹：project").waitFor();
  await box.fill("给两段代码");
  await box.press("Enter");
  const python = page.locator(".codeblock").nth(0);
  await button(python, "运行").click();
  await python.getByText("运行完成").waitFor();
  assert.equal(await python.locator(".runresult pre").innerText(), "42");

  // 放进终端：两行都停在提示符后面，按回车才执行。
  const file = join(project, "made.txt");
  await button(page.locator(".codeblock").nth(1), "放进终端").click();
  await until(async () => (await screen()).includes("echo two"), "终端里出现命令");
  await page.waitForTimeout(500);
  assert.equal(existsSync(file), false, "没按回车就执行了");
  if (process.env.SHOTS) {
    await page.screenshot({ path: join(process.env.SHOTS, "terminal-window.png") });
    writeFileSync(join(process.env.SHOTS, "terminal.png"), Buffer.from(await electron.evaluate(async ({ webContents }) => (await webContents.getAllWebContents().find((item) => item.getURL().endsWith("terminal.html")).capturePage()).toPNG().toString("base64")), "base64"));
  }
  await type(enter);
  await until(() => existsSync(file) && readFileSync(file, "utf8") === "one\ntwo\n", "命令执行");
  await line("pwd; echo $TERM_PROGRAM ${MY_AGENT_API_KEY:-nokey}");
  await until(async () => (await screen()).includes("my-agent nokey"), "终端的环境");
  assert.ok((await screen()).replace(/\n/g, "").includes(project));
  // 主窗口拿不到能打字的接口，终端那一层也拿不到应用的接口。
  assert.deepEqual(await page.evaluate(() => [typeof window.terminal, Object.keys(window.myAgent).filter((name) => /terminal/i.test(name)).sort().join()]), ["undefined", "closeTerminal,openTerminal,placeTerminal,restartTerminal,terminalSelection"]);
  assert.equal(await inView("typeof window.myAgent + typeof require"), "undefinedundefined");

  // 选中的交给 agent；有浮窗时让开；收起再打开内容还在。
  const spot = await inView('(() => { const row = [...document.querySelectorAll(".xterm-rows > div")].find((item) => item.innerText.includes("nokey") && !item.innerText.includes("echo")); const box = row.getBoundingClientRect(); return { x: Math.round(box.left + 80), y: Math.round(box.top + box.height / 2) }; })()');
  await type([{ type: "mouseDown", button: "left", clickCount: 1, ...spot }, { type: "mouseUp", button: "left", clickCount: 1, ...spot }, { type: "mouseDown", button: "left", clickCount: 2, ...spot }, { type: "mouseUp", button: "left", clickCount: 2, ...spot }]);
  await button(page, "把选中的交给 agent").click();
  assert.match(await page.locator(".composer .quotechip").innerText(), /nokey/);
  await button(page, "设置").click();
  await until(async () => !await attached(), "设置打开时终端让开");
  await page.keyboard.press("Escape");
  await until(attached, "终端回来");
  await button(page, "收起终端").click();
  await until(async () => !await attached(), "终端收起");
  await button(page, "终端").click();
  await until(async () => await attached() && (await screen()).includes("nokey"), "终端内容还在");
  // 支线：回答在右边，主线不变。
  await page.locator(".msg--agent p", { hasText: "跑这两段" }).click({ clickCount: 3 });
  await button(page, "在支线对话中提问").click();
  await page.keyboard.type("为什么");
  await page.keyboard.press("Enter");
  const panel = page.getByRole("complementary", { name: "支线对话" });
  await panel.getByText("支线的回答").waitFor();
  assert.match(JSON.parse(bodies.at(-1)).messages.at(-1).content, /^> 跑这两段：\n\n为什么$/);
  assert.equal(await page.locator(".main .turn").count(), 1);
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "terminal-side.png") });
  // 换到另一个项目再回来：窗口变过大小要跟上，以前的输出不会往 shell 里打字。
  await line("printf '\\033[c'; read -t 1 -k 7 -s x; echo asked $#x");
  await until(async () => (await screen()).includes("asked 7"), "终端回话");
  await electron.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, other);
  await button(page, "新建任务").first().click();
  await button(page, "文件夹：project").click();
  await button(page, "打开其他文件夹…").click();
  await button(page, "文件夹：other").waitFor();
  await box.fill("另一个项目");
  await box.press("Enter");
  await page.locator(".msg--agent").getByText("第二个项目").waitFor();
  await until(async () => await attached() && !(await screen()).includes("asked") && (await screen()).includes("ready>"), "第二个项目的终端");
  await electron.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; const [width, height] = window.getSize(); window.setSize(width - 160, height); });
  await page.waitForTimeout(500);
  await line("stty size");
  let size;
  await until(async () => size = /^\d+ \d+$/m.exec(await screen())?.[0], "第二个终端的大小");
  await page.locator(".sidebar").getByRole("button", { name: "给两段代码" }).first().click();
  await until(async () => (await screen()).includes("asked 7"), "回到第一个终端");
  await page.waitForTimeout(500);
  assert.doesNotMatch(await screen(), /1;2c/, "重放时往 shell 里打了字");
  await line("stty size");
  await until(async () => (await screen()).split("\n").some((row) => row.trim() === size), "第一个终端跟上大小 " + size);
  // 代码字号也管终端。
  const tall = () => inView('document.querySelector(".xterm-rows > div").getBoundingClientRect().height');
  const height = await tall();
  await button(page, "设置").click();
  await button(page, "外观").click();
  for (let i = 0; i < 4; i++) await button(page, "加大 代码和终端字号").click();
  await page.keyboard.press("Escape");
  await until(async () => await tall() > height + 2, "终端字号变大");
  await line("exit");
  await page.getByRole("region", { name: "终端" }).waitFor({ state: "detached" });
  console.log("终端、运行代码和支线对话端到端检查全部通过");
} catch (error) {
  console.log("失败\n" + (error.stack ?? error) + "\n终端：\n" + await screen().catch(() => "没有"));
  if (process.env.SHOTS) await electron.windows()[0]?.screenshot({ path: join(process.env.SHOTS, "terminal-failed.png") }).catch(() => {});
  process.exitCode = 1;
} finally {
  await electron.close().catch(() => {});
  clearTimeout(limit);
  model.close();
}
