import { mkdir } from "node:fs/promises";
import { approval, send, TASK, withApp } from "./browser.mjs";

const out = new URL("../screenshots/", import.meta.url).pathname;
await mkdir(out, { recursive: true });

async function tour(open, theme, options = {}, english = false) {
  const page = await open({ colorScheme: theme, ...options });
  const suffix = english ? "en" : options.viewport ? "960" : theme;
  const shot = async (name) => {
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${out}${name}-${suffix}.png` });
  };
  if (english) {
    await page.getByRole("button", { name: "设置" }).click();
    await page.getByRole("radio", { name: "English" }).click({ force: true });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "New task", exact: true }).click();
  }
  await page.getByRole("button", { name: /^(插件|Plugins)$/ }).click();
  await shot("plugins");
  for (const [text, name] of [[/^(连接（MCP）|Connections \(MCP\))$/, "plugins-servers"], [/^(内置能力|Built in)$/, "plugins-features"]]) {
    await page.getByRole("radio", { name: text }).click();
    await shot(name);
  }
  await page.getByRole("button", { name: /^(新建任务|New task)$/ }).click();
  await page.locator(".composer__add").click();
  await shot("plus");
  await page.keyboard.press("Escape");
  await page.getByRole("textbox").fill("/");
  await shot("slash");
  await page.getByRole("textbox").fill("");
  if (!options.viewport) { await page.locator(".sessionrow").nth(1).hover(); await page.locator(".sessionrow__more").nth(1).click(); await shot("session-menu"); await page.keyboard.press("Escape"); await page.getByRole("textbox").focus(); }
  const allow = page.getByRole("button", { name: /允许这一次|Allow once/ });

  // 等小鱼游进来。
  if (english) await page.waitForTimeout(4200);
  await shot("empty");
  await page.locator(".menubtn--folder").click();
  await shot("folder");
  await page.keyboard.press("Escape");
  await page.locator("[popovertarget=access-menu]").click();
  await shot("access");
  await page.keyboard.press("Escape");
  await page.locator(".menubtn--model").click();
  await shot("model");
  await page.getByRole("slider").press("End");
  await shot("model-max");
  await page.keyboard.press("Escape");
  await send(page, english ? "The save-50-over-300 coupon does nothing at exactly 300. Please fix it. Call me at 13800138000." : TASK);
  await approval(page).waitFor();
  await shot("approval-command");
  await allow.click();
  await page.getByText(/修改文件|edit a file/).waitFor();
  await shot("approval-edit");
  await allow.click();
  await page.getByText(/修改文件|edit a file/).waitFor({ state: "detached" });
  await allow.click();
  await page.getByText(/4 项全部通过|all 4 tests/).waitFor();
  await shot("main");
  await page.locator(".meter").click();
  await page.locator(".contextmenu").getByText(/18\.6万|186K/).waitFor();
  await shot("context");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^(隐私记录|Privacy log)$/ }).click();
  await page.getByRole("button", { name: /^(脱敏历史|History)/ }).click();
  await shot("privacy");
  await page.getByRole("button", { name: /设置|Settings/ }).click();
  await shot("settings");
  await page.getByRole("button", { name: /^(模型|Model)$/ }).click();
  await shot("settings-model");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^(新建任务|New task)$/ }).click();
  await page.locator(".composer__add").click();
  await page.locator("#slash-2").click();
  await send(page, english ? "Fix the coupon" : "修好优惠券");
  await page.locator(".planreview").waitFor();
  await shot("plan");
  await page.locator(".planreview .btn--primary").click();
  await page.getByRole("textbox").first().fill(english ? "/goal All tests pass, with no other change in behaviour" : "/goal 所有测试通过，别的行为不变");
  await page.keyboard.press("Enter");
  await page.locator(".goalbar--active").waitFor();
  await page.waitForTimeout(1100);
  await shot("goal");
  await page.getByRole("button", { name: /^(新建任务|New task)$/ }).click();
  await send(page, english ? "Check the code side by side" : "分头检查一遍代码");
  await page.locator(".branch--done").first().waitFor();
  await shot("branches");
  await page.getByText(/三个分支都查完了|All three branches/).waitFor();
  await page.locator(".branch__card").nth(1).click();
  await page.locator(".branchpanel .msg--agent").waitFor();
  await shot("branches-open");
  await page.getByRole("button", { name: /^(新建任务|New task)$/ }).click();
  await page.locator(".composer__add").click();
  await shot("plus-menu");
  await page.keyboard.press("Escape");
  await send(page, english ? "/draw dusk over the hills" : "画一张黄昏的远山");
  await page.locator(".picture__open img").waitFor();
  await page.locator(".msg__actions .btn").nth(1).click();
  await page.locator(".composer__input").fill(english ? "Make it warmer" : "再暖一点");
  await shot("picture");
  await page.getByRole("button", { name: /^(新建任务|New task)$/ }).click();
  await send(page, english ? "/openspec a dark theme" : "/openspec 加一个深色主题");
  await page.locator(".planreview").waitFor();
  await page.locator(".planreview__tabs button").nth(1).click();
  await shot("spec");
  await page.getByRole("button", { name: /^(新建任务|New task)$/ }).click();
  await send(page, english ? "Show me sample code" : "给我一段示例代码");
  await page.locator(".codeblock").first().getByRole("button", { name: /^(运行|Run)$/ }).click();
  await page.locator(".runresult pre").waitFor();
  const line = page.locator(".msg--agent p").first();
  await line.click({ clickCount: 3 });
  await page.locator(".selbar").waitFor();
  await shot("select");
  await page.locator(".selbar button").nth(1).click();
  await shot("quote");
  await page.keyboard.press("Enter");
  await line.click({ clickCount: 3 });
  await page.locator(".selbar button").first().click();
  await page.keyboard.type(english ? "Why 300?" : "为什么是 300");
  await page.keyboard.press("Enter");
  await page.locator(".branchpanel .msg--agent").waitFor();
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["x"], "notes.md"));
    window.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
  });
  await page.locator(".composer .filechip").waitFor();
  await shot("side");
  await page.locator(".navitem--buddy").click();
  await page.locator(".chat__due").waitFor();
  await shot("buddy");
  await page.locator(".sessionrow").first().click();
  await page.getByRole("button", { name: /^(浏览器|Browser)$/ }).click();
  await page.locator(".browser").waitFor();
  await shot("browser");
  await page.getByRole("button", { name: /^(关闭浏览器|Close browser)$/ }).click();
  if (options.viewport) await page.getByRole("button", { name: "展开左栏" }).click();
  await page.locator(".navitem--buddy").click();
  if (options.viewport) { await page.getByRole("button", { name: "定时任务", exact: true }).click(); await shot("buddy-tasks"); }
  if (!english && !options.viewport) {
    for (const [title, name] of [["同步 dist", "state-error"], ["写接口说明", "state-length"], ["拆分导出", "state-aborted"], ["迁移到 TypeScript", "state-limit"]]) {
      await page.getByRole("button", { name: title }).click();
      await page.locator(".notice").waitFor();
      await shot(name);
    }
  }
  if (page.problems.length) throw new Error(page.problems.join("\n"));
}

await withApp(async (open) => {
  await Promise.all([
    tour(open, "light"),
    tour(open, "dark"),
    tour(open, "light", { viewport: { width: 960, height: 640 } }),
    tour(open, "light", {}, true),
  ]);
});
