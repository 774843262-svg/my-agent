import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { call, fakeModel } from "./fake-model.mjs";

// 真的 Electron 窗口、真的内核，只有模型是本机的假服务。
const PHONE = "13800138000";
const app = process.argv[2]; // 给出 .app 里的程序路径时检查打包后的版本
const dir = realpathSync(mkdtempSync(join(tmpdir(), "my-agent-e2e-")));
const [project, data, profile] = ["project", "data", "profile"].map((name) => { mkdirSync(join(dir, name)); return join(dir, name); });
writeFileSync(join(project, "a.txt"), `联系人 ${PHONE}\n数量 1\n`);

const steps = [
  () => call("read_file", { path: "a.txt" }),
  () => call("edit_file", { path: "a.txt", old_string: "数量 1", new_string: "数量 2" }),
  () => call("shell", { command: "cat a.txt", timeout_sec: 20 }),
  () => call("ask_user", { question: "还要改别的吗？", options: ["不用了", "再看看"] }),
  () => ({ content: "数量已改成 2。".repeat(3) }),
  () => call("set_reminder", { text: "交周报", in_minutes: 60 }),
  () => ({ content: "提醒设好了。" }),
  () => call("shell", { command: "echo 一 > b.txt", timeout_sec: 20 }),
  () => call("shell", { command: "echo 二 > b.txt", timeout_sec: 20, network: true }),
  () => ({ content: "都做完了。" }),
  () => call("shell", { command: "echo 三 > b.txt", timeout_sec: 20, network: true }),
  () => ({ content: "没有问你。" }),
];
const { model, bodies, keys } = await fakeModel(steps);

const root = new URL("../..", import.meta.url).pathname;
const env = {
  ...process.env, MY_AGENT_PROFILE: profile, MY_AGENT_DATA_DIR: data, MY_AGENT_MODEL: "fake",
  MY_AGENT_BASE_URL: `http://127.0.0.1:${model.address().port}`, MY_AGENT_API_KEY: "test-key-from-env",
};
const start = () => _electron.launch({ ...(app ? { executablePath: app } : { args: [join(root, "desktop/build/app")] }), env });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const approval = (page) => page.getByRole("region", { name: "等待批准的请求" });

let electron = await start();
let step = "启动";
const limit = setTimeout(() => { console.log("超时，停在：" + step); electron.process().kill("SIGKILL"); process.exit(1); }, 60_000);
const shots = process.env.SHOTS;
try {
  let page = await electron.firstWindow();
  page.setDefaultTimeout(15000);
  const problems = [];
  page.on("console", (message) => { if (["error", "warning"].includes(message.type())) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
  const shot = async (name) => { step = name; if (shots) { await page.waitForTimeout(300); await page.screenshot({ path: join(shots, name + ".png") }); } };
  const box = () => page.getByRole("textbox", { name: "输入消息" });
  await box().waitFor();
  await shot("e2e-empty");

  // 页面拿不到 Node，也出不去。
  assert.deepEqual(await page.evaluate(() => [typeof window.require, typeof window.process, Object.keys(window.myAgent).length]), ["undefined", "undefined", 67]);
  assert.equal(await page.evaluate(() => fetch("https://example.com").then(() => "通", () => "拦住")), "拦住");
  assert.equal(await page.evaluate(() => fetch("app://my-agent/..%2fmain.js").then((r) => r.status, () => "拦住")), "拦住");
  assert.equal(await page.evaluate(() => String(window.open("https://example.com"))), "null");
  await assert.rejects(page.evaluate(() => window.myAgent.loadSession("../../etc")), /参数不对/);
  await assert.rejects(page.evaluate((path) => window.myAgent.createSession(path), project), /选择文件夹/);
  problems.length = 0; // 上面是故意触发的

  await electron.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, project);
  await button(page, "选择文件夹").click();
  await button(page, "打开其他文件夹…").click();
  await button(page, "文件夹：project").waitFor();
  await box().fill(`把数量改成 2，有事打 ${PHONE}`);
  await box().press("Enter");
  await approval(page).waitFor();
  await shot("e2e-edit");
  assert.equal(readFileSync(join(project, "a.txt"), "utf8").includes("数量 1"), true);
  await button(page, "允许这一次").click();
  await page.getByText("需要你批准：执行命令").waitFor();
  await button(page, "本次运行不再询问").click();
  await page.getByRole("region", { name: "agent 想问你" }).waitFor();
  await shot("e2e-question");
  await button(page, "不用了").click();
  await page.locator(".msg--agent", { hasText: "数量已改成 2。数" }).waitFor();
  const early = await page.locator(".msg--agent").innerText();
  await page.getByText("这一轮改了 1 个文件").waitFor();
  assert.ok((await page.locator(".msg--agent").innerText()).length >= early.length);
  assert.equal(await page.locator(".msg--agent").count(), 1);
  assert.equal(readFileSync(join(project, "a.txt"), "utf8"), `联系人 ${PHONE}\n数量 2\n`);
  assert.ok(!(await page.content()).includes(PHONE), "界面里有真实号码");
  await shot("e2e-done");
  await button(page, "撤销这些改动").click();
  await page.getByText("已撤销 a.txt").waitFor();
  assert.equal(readFileSync(join(project, "a.txt"), "utf8"), `联系人 ${PHONE}\n数量 1\n`);

  // 模型在输入框里就地换，下一条消息生效，系统提示里的名字也跟着变。
  const first = JSON.parse(bodies[0]);
  assert.deepEqual([first.model, first.thinking.type, first.reasoning_effort], ["fake", "disabled", undefined]);
  await button(page, "模型：Fake 1").click();
  await page.getByRole("slider", { name: "思考强度" }).press("End");
  await shot("e2e-model");
  await button(page, "fake-2").click();
  await button(page, "模型：fake-2").waitFor();
  await box().fill("一小时后提醒我交周报");
  await box().press("Enter");
  await page.getByText("需要你批准：设置提醒").waitFor();
  await shot("e2e-reminder");
  await button(page, "允许这一次").click();
  await page.getByText("提醒设好了").waitFor();
  // 权限真的改变行为：先项目内自动，再全部自动（要在系统对话框里确认）。
  const access = async (from, to) => { await button(page, "权限：" + from).click(); await button(page, to).click(); };
  const content = () => readFileSync(join(project, "b.txt"), "utf8").trim();
  await access("逐项审批", "项目内自动");
  await button(page, "权限：项目内自动").waitFor();
  await box().fill("写两次");
  await box().press("Enter");
  await approval(page).waitFor();
  assert.equal(content(), "一");
  await button(page, "允许这一次").click();
  await page.getByText("都做完了").waitFor();
  assert.equal(content(), "二");
  const answer = (response) => electron.evaluate(({ dialog }, value) => { dialog.showMessageBox = async () => ({ response: value, checkboxChecked: false }); }, response);
  await answer(1);
  await access("项目内自动", "全部自动");
  await page.getByRole("dialog", { name: "执行操作前是否问我" }).waitFor({ state: "hidden" });
  await button(page, "权限：项目内自动").waitFor();
  await answer(0);
  await access("项目内自动", "全部自动");
  await button(page, "权限：全部自动").waitFor();
  await box().fill("再写一次");
  await box().press("Enter");
  // 前面那条联网命令读过外面的内容，所以全部自动也要问这一次。
  await approval(page).getByText("数据可能被带走").waitFor();
  assert.equal(content(), "二");
  await button(page, "允许，并信任这些来源").click();
  await page.getByText("没有问你").waitFor();
  await button(page, "来源 1").click();
  assert.ok(await page.locator("#origins-menu input").isChecked());
  await page.keyboard.press("Escape");
  assert.equal(content(), "三");
  await shot("e2e-full");
  const last = JSON.parse(bodies.at(-1));
  assert.deepEqual([last.model, last.thinking.type, last.reasoning_effort], ["fake-2", "enabled", "max"]);
  assert.ok(last.messages[0].content.includes('"fake-2"') && !last.messages[0].content.includes('"fake"'));
  await button(page, "提醒和记忆").click();
  await page.locator(".note", { hasText: "交周报" }).waitFor();
  await shot("e2e-notebook");
  await page.getByRole("button", { name: "删除 交周报" }).click();
  await page.getByText("没有提醒").waitFor();
  await button(page, "隐私记录").click();
  // 人名识别用打包进去的模型，打开时真的跑一次。
  await page.locator("label", { hasText: "人名识别" }).last().click();
  await page.waitForFunction(() => document.querySelector('[aria-label="人名识别"]').checked && !document.querySelector('[aria-label="人名识别"]').disabled);
  assert.equal(await page.locator(".guard ~ .notice").count(), 0);
  await page.getByRole("button", { name: /^脱敏历史/ }).click();
  await page.locator(".records tbody tr").first().waitFor();
  await shot("e2e-privacy");
  await button(page, "设置").click();
  await button(page, "模型").click();
  await page.getByText("正在用启动环境里的密钥").waitFor();
  await shot("e2e-settings");
  assert.deepEqual(problems, []);

  // 关窗后留在后台；退出再打开，记录还在。
  await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  assert.equal(await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible()), false);
  await electron.close();
  electron = await start();
  page = await electron.firstWindow();
  page.setDefaultTimeout(15000);
  await page.locator(".session").click();
  await page.getByText("提醒设好了").waitFor();
  assert.equal(await page.locator(".msg--user").count(), 4);
  await button(page, "权限：逐项审批").waitFor(); // 全部自动不跨重启
  assert.ok(!(await page.content()).includes(PHONE));
  await shot("e2e-reopened");

  assert.ok(bodies.every((body) => !body.includes(PHONE)), "模型收到了真实号码");
  assert.ok(keys.size === 1 && keys.has("Bearer test-key-from-env"), "密钥不对"); // 不打印内容
  for (const folder of ["sessions", "audit"]) for (const file of readdirSync(join(data, folder))) {
    const text = readFileSync(join(data, folder, file), "utf8");
    assert.ok(!text.includes(PHONE) && !text.includes("test-key"), folder);
  }
  // 放在最后：跳转被拦下后，测试工具会一直以为页面还在导航。
  await page.evaluate(() => { setTimeout(() => { location.href = "https://example.com"; }); });
  await new Promise((done) => setTimeout(done, 500));
  assert.equal(await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getURL()), "app://my-agent/");

  step = "第一次用：没有密钥，插件配置是坏的";
  await electron.close();
  env.MY_AGENT_API_KEY = "";
  env.SHELL = "/usr/bin/false";
  env.MY_AGENT_PROFILE = mkdtempSync(join(dir, "fresh-"));
  env.MY_AGENT_DATA_DIR = mkdtempSync(join(dir, "fresh-data-"));
  writeFileSync(join(env.MY_AGENT_DATA_DIR, "mcp.json"), "{坏");
  electron = await start();
  page = await electron.firstWindow();
  page.setDefaultTimeout(15000);
  await page.getByText("还没有填写 API 密钥").first().waitFor();
  await button(page, "去填写").click();
  await page.locator(".settings").waitFor();
  await page.keyboard.press("Escape");
  await button(page, "插件").click();
  await page.getByText("插件清单没有读出来").waitFor();
  writeFileSync(join(env.MY_AGENT_DATA_DIR, "mcp.json"), JSON.stringify({ mcpServers: {} }));
  await button(page, "重试").click();
  await page.getByRole("switch").first().waitFor();
  console.log("桌面应用端到端检查全部通过");
} catch (error) {
  console.log("失败，停在：" + step + "\n" + (error.stack ?? error));
  process.exitCode = 1;
} finally {
  await electron.close().catch(() => {});
  clearTimeout(limit);
  model.close();
}
