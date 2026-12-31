import assert from "node:assert/strict";
import { approval, send, TASK, withApp } from "./browser.mjs";

const box = (page) => page.getByRole("textbox", { name: "输入消息" });
const button = (page, name) => page.getByRole("button", { name, exact: true });

const cases = {
  async "插件页：开关、测试连接、添加服务、新建技能都真的生效"(page) {
    await button(page, "插件").click();
    await page.getByRole("switch", { name: "做 PPT" }).click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="做 PPT"]').checked);
    await button(page, "新建技能").click();
    const form = page.getByRole("dialog", { name: "新建技能" });
    await form.getByLabel("名字").fill("my-notes");
    await form.getByLabel("什么时候用").fill("整理会议记录时使用");
    await form.getByLabel("怎么做").fill("# 整理会议记录\n先列结论。");
    await button(page, "保存").click();
    await form.waitFor({ state: "hidden" });
    await page.locator(".plugin", { hasText: "整理会议记录" }).first().waitFor();
    await page.getByRole("radio", { name: "连接（MCP）" }).click();
    const exa = page.locator(".plugin", { hasText: "搜索网页" });
    await exa.getByRole("button", { name: "测试连接" }).click();
    await exa.getByText("能用，2 个工具").waitFor();
    await button(page, "添加 huggingface").click();
    await page.getByRole("switch", { name: "huggingface" }).waitFor();
    await page.getByRole("radio", { name: "内置能力" }).click();
    await button(page, "去授权").click();
    await button(page, "去授权").waitFor({ state: "detached" });
    await page.getByRole("radio", { name: "技能和工作流" }).click();
    await button(page, "使用 整理会议记录").click();
    assert.equal(await box(page).inputValue(), "/my-notes ");
  },

  async "插件页：每张卡片都有详情，点开能看全"(page) {
    await button(page, "插件").click();
    const cards = page.locator(".plugin");
    for (const tab of ["技能和工作流", "连接（MCP）", "内置能力"]) {
      await page.getByRole("radio", { name: tab }).click();
      assert.equal(await cards.getByRole("button", { name: /^详情 / }).count(), await cards.count(), tab);
    }
    await button(page, "详情 内置浏览器").click();
    const browser = page.getByRole("dialog", { name: "内置浏览器" });
    await browser.getByText("browser_action").waitFor();
    await button(browser, "关闭").click();
    await page.getByRole("radio", { name: "连接（MCP）" }).click();
    await button(page, "详情 exa").click();
    const exa = page.getByRole("dialog", { name: "exa" });
    await exa.getByText("https://mcp.exa.ai/mcp").waitFor();
    await button(exa, "测试连接").click();
    await exa.getByText("Read the full text of a page.").waitFor();
    await button(exa, "关闭").click();
    await page.getByRole("radio", { name: "技能和工作流" }).click();
    await button(page, "详情 设计界面").click();
    await page.getByRole("dialog", { name: "设计界面" }).getByText("https://github.com/anthropics/skills").waitFor();
    await page.keyboard.press("Escape");
    await button(page, "详情 修复 bug").click();
    const skill = page.getByRole("dialog", { name: "修复 bug" });
    await skill.getByText("一次验证一个猜想").waitFor();
    await button(skill, "使用").click();
    assert.equal(await box(page).inputValue(), "/fix-bug ");
  },

  async "弹窗有叉号，整页能返回，菜单点别处就收起"(page) {
    const shut = async (box) => { await box.waitFor(); await button(box, "关闭").click(); await box.waitFor({ state: "hidden" }); };
    await box(page).fill("/feedback");
    await page.keyboard.press("Enter");
    // 光标先落在输入框里，不是叉号上。
    await page.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA" && document.activeElement.closest("dialog"));
    await shut(page.getByRole("dialog", { name: "反馈" }));
    await button(page, "插件").click();
    await button(page, "新建技能").click();
    await shut(page.getByRole("dialog", { name: "新建技能" }));
    await button(page, "返回").click();
    await box(page).waitFor();
    await page.getByRole("button", { name: "写接口说明文档" }).click();
    for (const id of ["model", "access", "context", "title"]) {
      const menu = page.locator(`#${id}-menu`);
      for (const close of [() => page.locator(`[popovertarget="${id}-menu"]`).click(), () => page.mouse.click(300, 400)]) {
        await page.locator(`[popovertarget="${id}-menu"]`).click();
        await menu.waitFor();
        await close();
        await menu.waitFor({ state: "hidden" });
      }
    }
    for (const name of ["插件", "提醒和记忆", "隐私记录"]) { await button(page, name).click(); await button(page, "返回").click(); await page.locator(".notice").waitFor(); }
  },

  async "等你回应的卡片：叉号拒绝审批，关掉计划就停下这一轮"(page) {
    await send(page, TASK);
    await approval(page).waitFor();
    await button(approval(page), "拒绝并关闭").click();
    await page.locator(".decision").first().waitFor();
    await button(page, "新建任务").click();
    await box(page).fill("/plan 给购物车加优惠券");
    await page.keyboard.press("Enter");
    const plan = page.locator(".planreview");
    await button(plan, "关闭，停下这一轮").click();
    await plan.waitFor({ state: "detached" });
    await page.getByText("已取消本轮").waitFor();
  },

  async "输入 / 出现技能，键盘和鼠标都能选，回车不会误发"(page) {
    const list = page.getByRole("listbox", { name: "指令和技能" });
    await box(page).fill("/");
    await list.waitFor();
    assert.equal(await list.getByRole("option").count(), 18);
    await page.keyboard.type("修复");
    assert.equal(await list.getByRole("option").count(), 1);
    await page.keyboard.press("Enter");
    assert.equal(await box(page).inputValue(), "/fix-bug ");
    assert.equal(await list.count(), 0);
    await box(page).fill("/");
    await page.keyboard.press("ArrowDown");
    assert.match(await list.locator('[aria-selected="true"]').innerText(), /目标/);
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "detached" });
    await box(page).fill("");
    await box(page).fill("/ppt");
    await list.getByRole("option").click();
    assert.equal(await box(page).inputValue(), "/make-slides ");
    assert.equal(await page.locator(".msg--user").count(), 0);
  },

  async "点文件夹先出下拉，能搜索，左栏文件夹能收起"(page) {
    await button(page, "文件夹：demo-shop").click();
    const menu = page.getByRole("dialog", { name: "选择文件夹" });
    await menu.waitFor();
    assert.equal(await menu.locator(".modelmenu__item").count(), 4);
    await page.waitForFunction(() => document.activeElement?.matches(".menusearch input"));
    await page.keyboard.type("notes");
    assert.equal(await menu.locator(".modelmenu__item").count(), 2);
    await menu.getByRole("button", { name: "notes-cli" }).click();
    await button(page, "文件夹：notes-cli").waitFor();
    const folder = page.locator(".sidebar").getByRole("button", { name: "demo-shop", exact: true });
    assert.equal(await folder.getAttribute("aria-expanded"), "true");
    await folder.click();
    assert.equal(await folder.getAttribute("aria-expanded"), "false");
  },

  async "设置是浮窗，叉、Esc、点外面都能关，回到原来的页面"(page) {
    const dialog = page.getByRole("dialog", { name: "设置" });
    await box(page).fill("没发出的字");
    for (const close of [() => button(page, "关闭设置").click(), () => page.keyboard.press("Escape"), () => page.mouse.click(20, 400)]) {
      await button(page, "设置").click();
      await dialog.waitFor();
      await close();
      await dialog.waitFor({ state: "hidden" });
    }
    assert.equal(await box(page).inputValue(), "没发出的字");
  },

  async "三种权限能切换，项目内自动时不再弹审批"(page) {
    const menu = page.getByRole("dialog", { name: "执行操作前是否问我" });
    await button(page, "权限：逐项审批").click();
    await menu.waitFor();
    assert.equal(await menu.locator(".accessitem").count(), 3);
    assert.equal(await button(page, "逐项审批").getAttribute("aria-pressed"), "true");
    const [a, b] = [await menu.boundingBox(), await button(page, "权限：逐项审批").boundingBox()];
    assert.ok(a.y >= b.y + b.height && a.y + a.height <= 820 && Math.abs(a.x - b.x) < 2, "菜单没有贴着按钮");
    await button(page, "项目内自动").click();
    await menu.waitFor({ state: "hidden" });
    await button(page, "权限：项目内自动").waitFor();
    await send(page, TASK);
    await page.getByText("4 项全部通过").waitFor();
    assert.equal(await approval(page).count(), 0);
    await button(page, "隐私记录").click();
    await page.getByRole("button", { name: /^脱敏历史/ }).click();
    await page.locator('.stat--auto dd', { hasText: /^3次$/ }).waitFor();
  },

  async "模型菜单就地打开，选中打勾，Esc 和点别处能收起"(page) {
    const menu = page.getByRole("dialog", { name: "模型和思考强度" });
    await button(page, "模型：DeepSeek-V4.1-Flash").click();
    await menu.waitFor();
    assert.equal(await button(page, "DeepSeek-V4.1-Flash").getAttribute("aria-pressed"), "true");
    const [a, b] = [await menu.boundingBox(), await button(page, "模型：DeepSeek-V4.1-Flash").boundingBox()];
    assert.ok(a.y >= b.y + b.height && a.y + a.height <= 820 && Math.abs(a.x + a.width - b.x - b.width) < 2, "菜单没有贴着按钮");
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await button(page, "模型：DeepSeek-V4.1-Flash").click();
    await page.getByRole("heading", { level: 1 }).click();
    await menu.waitFor({ state: "hidden" });
    await button(page, "模型：DeepSeek-V4.1-Flash").click();
    await page.getByRole("slider", { name: "思考强度" }).press("Home");
    await menu.getByText("关", { exact: true }).waitFor();
    await button(page, "basic-chat").click();
    await button(page, "模型：basic-chat").click();
    await menu.waitFor();
    assert.equal(await page.getByRole("slider").count(), 0);
    assert.equal(await page.getByRole("heading", { name: "设置" }).count(), 0);
  },

  async "审批前停下：正在打字不抢焦点，没在打字就到标题上，回车都不会误批"(page) {
    await send(page, TASK);
    await box(page).pressSequentially("正在打的字");
    await approval(page).waitFor();
    await page.keyboard.type("，接着打");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1200);
    assert.equal(await approval(page).count(), 1);
    assert.equal(await box(page).inputValue(), "正在打的字，接着打");
    await button(page, "停止").click();
    await button(page, "发送").waitFor();
    await box(page).fill("");
    await send(page, TASK);
    await approval(page).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), "H2");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    await page.waitForTimeout(1200);
    assert.equal(await approval(page).count(), 1);
  },

  async "发出第一句后接着打字，顺序不乱"(page) {
    await send(page, TASK);
    await page.keyboard.type("abcdefghijkl", { delay: 15 });
    assert.equal(await box(page).inputValue(), "abcdefghijkl");
  },

  async "原文不出现在任何地方"(page) {
    await send(page, "打 13800138000 或 13900139000，再打 13800138000，邮箱 a.b@example.com，密钥 sk-abcdefghijklmnop1234");
    await approval(page).waitFor();
    const html = await page.content();
    for (const raw of ["13800138000", "13900139000", "a.b@example.com", "sk-abcdefghijklmnop"]) assert.ok(!html.includes(raw), raw);
    const masks = page.locator(".msg--user .mask");
    await masks.first().getByText("138").waitFor();
    assert.deepEqual((await masks.allInnerTexts()).map((text) => text.replace(/\s/g, "")), ["手机号138••••••••", "手机号139••••••••", "手机号138••••••••", "邮箱a.b••••••••", "密码和密钥••••••••"]);
    // 点小眼睛看原文，再点收起。
    await button(masks.first(), "显示手机号").click();
    await masks.first().getByText("13800138000").waitFor();
    await button(masks.first(), "隐藏手机号").click();
    assert.ok(!(await page.locator(".msg--user").innerText()).includes("13800138000"));
    await button(page, "拒绝").click();
    await page.getByRole("textbox", { name: /理由/ }).fill("先问 13700137000");
    await page.keyboard.press("Enter");
    await page.getByText("先不跑测试").waitFor();
    assert.ok(!(await page.content()).includes("13700137000"));
    await page.getByRole("button", { name: "隐私记录", exact: true }).click();
    await page.getByRole("button", { name: /^脱敏历史/ }).click();
    await page.getByText("遮住了 8 处敏感信息").waitFor();
  },

  async "敏感信息保护：总开关、规则、人名分开开，范围能单独关，没选会话也能用"(page) {
    await button(page, "隐私记录").click();
    const toggle = (name) => page.getByRole("switch", { name, exact: true });
    assert.deepEqual([await toggle("敏感信息保护").isChecked(), await toggle("规则识别").isChecked(), await toggle("人名识别").isChecked()], [true, true, false]);
    await page.locator("label", { hasText: "人名识别" }).last().click();
    await page.waitForFunction(() => document.querySelector('[aria-label="人名识别"]').checked);
    await page.getByRole("button", { name: /^脱敏范围/ }).click();
    assert.equal(await page.locator(".scope li").count(), 12);
    await page.locator(".scope li", { hasText: "邮箱" }).locator("label").click();
    await page.getByRole("button", { name: /^脱敏范围/ }).getByText("11/12 类").waitFor();
    await page.locator(".guard").click();
    await page.getByText("已关闭，内容会原样发给模型").waitFor();
    assert.ok(await toggle("规则识别").isDisabled() && await toggle("邮箱").isDisabled());
    await page.getByRole("button", { name: /^脱敏历史/ }).click();
    await page.getByText("还没有选中会话").waitFor();
  },

  async "拒绝修改会走另一条路，并留下理由"(page) {
    await send(page, TASK);
    await approval(page).waitFor();
    await button(page, "允许这一次").click();
    await page.getByText("需要你批准：修改文件").waitFor();
    await button(page, "拒绝").click();
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "拒绝");
    await button(page, "拒绝").click();
    await page.getByRole("textbox", { name: /理由/ }).fill("不要改测试");
    await button(page, "确认拒绝").click();
    await page.getByText("已拒绝修改 src/cart.js：不要改测试").waitFor();
    await page.getByText("所以我没有改代码").waitFor();
    await button(page, "发送").waitFor();
  },

  async "停止立刻生效"(page) {
    await send(page, TASK);
    await approval(page).waitFor();
    await button(page, "停止").click();
    await page.getByText("已取消本轮").waitFor({ timeout: 1000 });
    assert.equal(await approval(page).count(), 0);
    await page.getByText("已取消 npm test").waitFor();
  },

  async "运行中停止，不会一直显示运行中"(page) {
    await send(page, TASK);
    await approval(page).waitFor();
    await button(page, "允许这一次").click();
    await page.locator(".tool__meta", { hasText: "运行中" }).waitFor();
    await button(page, "停止").click();
    await page.getByText("已取消本轮").waitFor({ timeout: 1000 });
    assert.equal(await page.locator(".tool__meta", { hasText: "运行中" }).count(), 0);
  },

  async "输入法选词时回车不发送，Shift+Enter 换行"(page) {
    await box(page).fill("nihao");
    await box(page).evaluate((element) => {
      const fire = (init) => element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }));
      fire({ isComposing: true });
      fire({ keyCode: 229 });
    });
    await page.waitForTimeout(400);
    assert.equal(await page.locator(".msg--user").count(), 0);
    await box(page).press("Shift+Enter");
    assert.equal(await box(page).inputValue(), "nihao\n");
  },

  async "往上翻时不被拉走，可以回到最新"(page) {
    await page.setViewportSize({ width: 960, height: 640 });
    await page.getByRole("button", { name: "写接口说明文档" }).click();
    await page.locator(".notice").waitFor();
    await send(page, "再说一遍");
    await page.locator(".msg--user").nth(1).waitFor();
    const scroller = page.locator(".main__scroll");
    // 刚往上翻，滚动的通知还没到，新内容就来了。
    await scroller.evaluate((element) => { element.scrollTop = 0; element.dispatchEvent(new Event("load")); });
    await page.getByText("四个命令都写完了").waitFor({ state: "attached" });
    assert.equal(await scroller.evaluate((element) => element.scrollTop), 0);
    await button(page, "回到最新").click();
    await button(page, "回到最新").waitFor({ state: "detached" });
    assert.ok(await scroller.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight < 2));
  },

  async "出错后重试能继续"(page) {
    await page.getByRole("button", { name: "同步 dist" }).click();
    await page.getByText("连接超时").waitFor();
    await button(page, "重试").click();
    await approval(page).waitFor();
    assert.equal(await page.locator(".msg--user").count(), 2);
  },

  async "切走再切回，内容不丢不重复"(page) {
    await send(page, TASK);
    await approval(page).waitFor();
    await page.getByRole("button", { name: "拆分导出模块" }).click();
    await page.getByText("已取消本轮").waitFor();
    await page.getByRole("button", { name: /满 300/ }).click();
    await approval(page).waitFor();
    assert.equal(await page.locator(".msg--user").count(), 1);
    assert.equal(await page.locator(".tool").count(), 4);
  },

  async "30 步读取收成一行，点开能看全"(page) {
    await page.getByRole("button", { name: "迁移到 TypeScript" }).click();
    await page.getByText("读取 16 个文件，搜索 14 次").click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator(".tool__nested .tool").count(), 30);
    assert.equal(await page.getByRole("button", { name: "新建任务", exact: true }).count(), 2);
  },

  async "首页的鲨鱼一直在游，不挡点击；要求减少动态效果时停住"(page) {
    // 数画了多少次，不比截图：同一幅画面两次渲染也会差一两级颜色。
    await page.addInitScript(() => {
      window.draws = 0;
      for (const name of ["drawArrays", "drawElements"]) {
        const draw = WebGL2RenderingContext.prototype[name];
        WebGL2RenderingContext.prototype[name] = function (...args) { window.draws++; return draw.apply(this, args); };
      }
    });
    const drawn = async () => { const before = await page.evaluate(() => window.draws); await page.waitForTimeout(600); return (await page.evaluate(() => window.draws)) - before; };
    await page.reload();
    await box(page).waitFor();
    assert.ok(await drawn() > 0);
    assert.equal(await page.evaluate(() => document.elementFromPoint(700, 120).closest(".sea")), null);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    await box(page).waitFor();
    await page.waitForTimeout(500);
    assert.ok(await page.evaluate(() => window.draws) > 0, "静止时也要画出来");
    assert.equal(await drawn(), 0);
  },

  async "会话能改名、置顶、删除"(page) {
    const row = page.locator(".sessionrow", { hasText: "拆分导出模块" });
    const act = async (name) => { await row.hover(); await row.getByRole("button", { name: "更多操作" }).click(); await row.getByRole("button", { name, exact: true }).click(); };
    await act("置顶");
    await page.getByRole("heading", { name: "置顶" }).waitFor();
    await act("改名");
    await page.getByRole("textbox", { name: "改名" }).fill("导出改造");
    await page.keyboard.press("Enter");
    const renamed = page.locator(".sessionrow", { hasText: "导出改造" });
    await renamed.waitFor();
    assert.equal(await renamed.count(), 1);
    await renamed.hover();
    await renamed.getByRole("button", { name: "更多操作" }).click();
    await renamed.getByRole("button", { name: "删除" }).click();
    await renamed.waitFor({ state: "detached" });
  },

  async "标题能改名，上下文面板能调上限和压缩"(page) {
    await page.getByRole("button", { name: "写接口说明文档" }).click();
    await page.locator(".notice").waitFor();
    await button(page, "标题菜单").click();
    await page.locator("#title-menu").getByRole("button", { name: "改名" }).click();
    await page.getByRole("textbox", { name: "改名" }).fill("接口文档");
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "接口文档" }).waitFor();
    assert.equal(await page.locator(".sessionrow", { hasText: "接口文档" }).count(), 1);
    await button(page, "上下文已用 20%").click();
    const panel = page.getByRole("dialog", { name: "上下文" });
    await panel.getByText("18.6万").waitFor();
    await panel.getByText("20.1万 / 100万").waitFor();
    await panel.getByRole("radio", { name: "50万" }).click({ force: true });
    await panel.getByText("已使用 40%").waitFor();
    await panel.getByRole("button", { name: "压缩会话" }).click();
    await panel.getByText("已使用 7%").waitFor();
    await page.getByText("早先的对话已压缩成摘要：20.1万 → 3.7万").waitFor();
  },

  async "头像和名字能换，左下角跟着变"(page) {
    const me = page.locator(".sidebar__me");
    await me.click();
    await button(page, "换头像").click();
    await me.locator(".avatar").waitFor();
    await page.getByRole("textbox", { name: "名字" }).fill("小明");
    await page.keyboard.press("Enter");
    await me.getByText("小明").waitFor();
    await button(page, "恢复默认头像").click();
    await me.locator(".logo").waitFor();
  },

  async "小鲨：未读、气泡、戳一下、聊天，普通任务里看不到它"(page) {
    await page.locator(".navitem--buddy .dot").waitFor();
    await page.locator(".navitem--buddy").click();
    await page.getByText("到点了：看看有没有新待办").waitFor();
    assert.equal(await page.locator(".chat__theirs .bubble").count(), 4);
    assert.equal(await page.locator(".navitem--buddy .dot").count(), 0);
    await button(page, "标题菜单").click();
    await button(page, "给它改名").click();
    await page.getByRole("textbox", { name: "给它改名" }).fill("阿蓝");
    await page.keyboard.press("Enter");
    await page.locator(".navitem--buddy", { hasText: "阿蓝" }).waitFor();
    await button(page, "戳一下阿蓝").click();
    await page.locator(".buddy__poke").waitFor();
    await box(page).fill("他们催我今天就答应");
    await page.keyboard.press("Enter");
    await page.locator(".bubble--typing").waitFor();
    await page.getByText("你最坏会损失什么").waitFor();
    assert.equal(await page.locator(".chat__turn").last().locator(".bubble:not(.bubble--mine)").count(), 2);
    assert.equal(await page.locator(".sessionrow", { hasText: "催我" }).count(), 0);
  },

  async "小鲨的定时任务能新建、改、暂停、马上做、删除"(page) {
    await page.locator(".navitem--buddy").click();
    const panel = page.getByRole("complementary", { name: "定时任务" });
    await panel.waitFor();
    await button(panel, "新建定时任务").click();
    await panel.getByLabel("要它做什么").fill("查一下明天的安排");
    await panel.getByLabel("时间").fill("2020-01-01T08:00");
    await button(panel, "保存").click();
    await panel.getByText("这个时间已经过了").waitFor();
    await panel.getByLabel("时间").fill("2099-01-01T08:00");
    await panel.getByLabel("重复").selectOption("daily");
    await button(panel, "保存").click();
    const task = panel.locator(".task", { hasText: "查一下明天的安排" });
    await task.getByText("每天").waitFor();
    await button(task, "暂停 查一下明天的安排").click();
    await task.getByText("已暂停").waitFor();
    await button(task, "继续 查一下明天的安排").click();
    await button(task, "现在就做 查一下明天的安排").click();
    await page.getByText("到点了：查一下明天的安排").waitFor();
    await task.getByText("做完了").waitFor();
    await button(task, "修改 查一下明天的安排").click();
    await panel.getByLabel("要它做什么").fill("查一下后天的安排");
    await button(panel, "保存").click();
    await panel.locator(".task", { hasText: "后天" }).waitFor();
    await button(panel, "删除 查一下后天的安排").click();
    await panel.locator(".task", { hasText: "后天" }).waitFor({ state: "detached" });
    await panel.getByRole("switch").click({ force: true });
    assert.equal(await panel.getByRole("switch").isChecked(), false);
  },

  async "浏览器在旁边打开关上，地址栏能输入，聊天不被挤坏"(page) {
    await button(page, "浏览器").click();
    const pane = page.getByRole("region", { name: "浏览器" });
    await pane.getByText("在上面输入网址").waitFor();
    assert.ok(await button(pane, "后退").isDisabled());
    await pane.getByRole("textbox").fill("example.com");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector(".browser__address").value === "https://example.com");
    for (const width of [1280, 960]) {
      await page.setViewportSize({ width, height: 700 });
      if (width === 960) { await button(pane, "关闭浏览器").click(); await pane.waitFor({ state: "detached" }); await button(page, "浏览器").click(); await pane.waitFor(); await button(page, "展开左栏").waitFor(); }
      await page.waitForTimeout(400);
      const over = await page.evaluate(() => { const edge = document.querySelector(".pane").getBoundingClientRect().right; return [...document.querySelectorAll(".pane .composer__card, .pane .composer__foot > *, .pane .topbar > *")].filter((item) => item.getBoundingClientRect().right > edge + 0.5 && item.getBoundingClientRect().width > 0).map((item) => item.className); });
      assert.deepEqual(over, [], `宽 ${width} 时有东西超出聊天区`);
    }
    await button(page, "展开左栏").click();
    await page.locator(".navitem--buddy").click();
    await page.locator(".chat__due").waitFor();
    await button(pane, "关闭浏览器").click();
    await pane.waitFor({ state: "detached" });
  },

  async "设置：字号、换行、动画改了马上生效，能恢复默认"(page) {
    await send(page, "给我一段示例代码");
    await button(page, "朗读").waitFor();
    const sizes = () => page.evaluate(() => [".navitem", ".msg--agent p", ".msg--agent pre", ".composer textarea"].map((name) => parseFloat(getComputedStyle(document.querySelector(name)).fontSize)));
    const before = await sizes();
    await button(page, "设置").click();
    const dialog = page.getByRole("dialog", { name: "设置" });
    await button(dialog, "外观").click();
    for (const name of ["界面字号", "回复字号", "回复字号", "回复字号", "代码和终端字号", "代码和终端字号"]) await button(dialog, "加大 " + name).click();
    await dialog.getByRole("group", { name: "回复字号" }).getByText("17").waitFor();
    await page.waitForTimeout(400);
    const after = await sizes();
    assert.ok(after[0] > before[0] && after[3] > before[3], JSON.stringify([before, after]));
    assert.deepEqual([after[1], after[2]].map(Math.round), [17, 15]);
    await dialog.getByRole("switch", { name: "减少动画" }).click();
    await dialog.getByRole("switch", { name: "代码自动换行" }).click();
    await page.waitForFunction(() => document.documentElement.dataset.motion === "less" && getComputedStyle(document.querySelector(".msg--agent pre")).whiteSpace === "pre-wrap");
    for (let i = 0; i < 12 && await button(dialog, "加大 界面字号").isEnabled(); i++) await button(dialog, "加大 界面字号").click();
    // 最大的字号下，哪一页都不能横着撑破。
    for (const name of ["通用", "外观", "对话", "通知", "模型", "数据", "快捷键"]) {
      await button(dialog, name).click();
      assert.ok(await dialog.evaluate((node) => [node, ...node.querySelectorAll(".settings__body, .settings__nav")].every((part) => part.scrollWidth <= part.clientWidth)), name);
    }
    await button(dialog, "外观").click();
    await button(dialog, "恢复默认").click();
    await button(dialog, "恢复默认").waitFor({ state: "detached" });
    assert.deepEqual(await sizes(), before);
  },

  async "设置：改成 ⌘ 回车发送后，单按回车是换行；步骤可以不收起"(page) {
    await button(page, "设置").click();
    const dialog = page.getByRole("dialog", { name: "设置" });
    await button(dialog, "对话").click();
    await dialog.getByRole("switch", { name: "收起做完的步骤" }).click();
    await dialog.locator("label", { hasText: "⌘ 回车" }).click();
    await dialog.getByLabel("给 agent 的长期要求").fill("回答先说结论");
    await button(dialog, "通知").click();
    await button(dialog, "对话").click();
    assert.equal(await dialog.getByLabel("给 agent 的长期要求").inputValue(), "回答先说结论");
    await dialog.getByLabel("给 agent 的长期要求").press("End");
    await page.keyboard.type("，再解释");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await button(page, "设置").click();
    await button(dialog, "对话").click();
    assert.equal(await dialog.getByLabel("给 agent 的长期要求").inputValue(), "回答先说结论，再解释");
    await page.keyboard.press("Escape");
    await box(page).fill("一");
    await page.keyboard.press("Enter");
    await page.keyboard.type("二");
    assert.equal(await box(page).inputValue(), "一\n二");
    await page.keyboard.press("Meta+Enter");
    await page.locator(".msg--user").waitFor();
    await button(page, "购物车折扣算错了").click();
    await page.locator(".tool").nth(3).waitFor();
    assert.equal(await page.locator(".steps__toggle").count(), 0);
  },

  async "保存模型设置后真的连一次，说出结果"(page) {
    await button(page, "设置").click();
    await button(page, "模型").click();
    await page.getByLabel("模型名").fill("deepseek-v4-pro");
    await button(page, "保存").click();
    await page.getByText("连上了，可用模型 3 个").waitFor();
  },

  async "“+”菜单：和输入 / 是同一个，选权限、模型、反馈都真的打开"(page) {
    const list = page.getByRole("listbox", { name: "指令和技能" });
    const plus = button(page, "添加和指令");
    await plus.click();
    assert.deepEqual((await list.getByRole("option").allInnerTexts()).map((text) => text.split(/\s/)[0].replace(/[a-z]+$/, "")), ["文件", "目标", "计划", "画图", "规范开发", "优化提示词", "反馈", "权限", "模型"]);
    // 菜单完整地放得下，不用滚动。
    assert.equal(await list.evaluate((element) => element.scrollHeight <= element.clientHeight && element.getBoundingClientRect().bottom <= innerHeight), true);
    await plus.click();
    assert.equal(await list.count(), 0);
    await plus.click();
    await page.keyboard.press("Escape");
    assert.equal(await list.count(), 0);
    await plus.click();
    await page.locator(".home__title").click();
    assert.equal(await list.count(), 0);
    for (const [name, dialog] of [[/^权限/, "执行操作前是否问我"], [/^模型/, "模型和思考强度"]]) {
      await plus.click();
      await list.getByRole("option", { name }).click();
      await page.getByRole("dialog", { name: dialog }).waitFor();
      await page.waitForTimeout(200);
      assert.ok(await page.getByRole("dialog", { name: dialog }).isVisible());
      await page.keyboard.press("Escape");
    }
    await box(page).fill("/feedback");
    await page.keyboard.press("Enter");
    await page.getByRole("dialog", { name: "反馈" }).waitFor();
    await button(page, "取消").click();
    assert.equal(await box(page).inputValue(), "");
  },

  async "目标：在首页写下就开始，一轮轮推进到完成，能修改和清除"(page) {
    await button(page, "添加和指令").click();
    await page.getByRole("option", { name: /^目标/ }).click();
    assert.equal(await box(page).inputValue(), "/goal ");
    await page.keyboard.press("Enter");
    await page.getByText("在 /goal 后面写上要达成的目标").waitFor();
    await box(page).fill("/goal 让测试全部通过");
    await page.keyboard.press("Enter");
    const bar = page.getByRole("region", { name: "目标" });
    await bar.getByText("推进中 · 第 1/25 轮").waitFor();
    await page.getByText("目标 · 第 2/25 轮").waitFor();
    await bar.getByText("已完成 · 第 2/25 轮 · 12 项测试全部通过").waitFor();
    assert.equal(await page.locator(".msg--user").count(), 0);
    await button(bar, "清除目标").click();
    await bar.waitFor({ state: "detached" });
  },

  async "计划模式：先给计划，要求修改，再批准后退出"(page) {
    await button(page, "添加和指令").click();
    await page.getByRole("option", { name: /^计划/ }).click();
    await button(page, "退出计划模式").waitFor();
    await send(page, "修好优惠券");
    const review = page.getByRole("region", { name: "计划写好了，请你过目" });
    await review.getByRole("heading", { name: "修好优惠券" }).waitFor();
    await review.getByRole("textbox").fill("再加一个测试");
    await page.keyboard.press("Enter");
    await page.getByText("我改一下计划").waitFor();
    await box(page).fill("好了吗");
    await page.keyboard.press("Enter");
    await button(review, "批准并开始").click();
    await page.getByText("从第 1 步开始").waitFor();
    assert.equal(await button(page, "退出计划模式").count(), 0);
    assert.equal(await page.locator(".plantag").count(), 2);
    await button(page, "添加和指令").click();
    assert.equal(await page.getByRole("listbox", { name: "指令和技能" }).getByRole("option").count(), 11);
  },

  async "首页的标题和输入框在窗口正中"(page) {
    await page.waitForTimeout(800); // 等入场动画放完
    const off = await page.evaluate(() => { const top = document.querySelector(".home__title").getBoundingClientRect().top, bottom = document.querySelector(".composer__card").getBoundingClientRect().bottom, pane = document.querySelector(".pane").getBoundingClientRect(); return (top + bottom) / 2 - (pane.top + pane.bottom) / 2; });
    assert.ok(Math.abs(off) < 4, "偏了 " + off);
  },

  async "子智能体：分支图实时更新，点开看过程，能单独停一个"(page) {
    await send(page, "分头检查一遍代码");
    const tree = page.getByRole("region", { name: "子智能体" });
    await tree.getByText("分出 3 个分支").waitFor();
    await tree.getByText("src/pay/order.ts").waitFor();
    await button(tree, "查看分支 支付模块").click();
    const panel = page.getByRole("complementary", { name: "子智能体" });
    await panel.getByText("src/pay/order.ts").waitFor();
    assert.equal(await panel.getByRole("tab").count(), 3);
    // 内容一直在长，不等它停稳。
    await button(panel, "停止这个分支").click({ force: true });
    await tree.locator(".branch--stopped", { hasText: "支付模块" }).waitFor();
    await panel.getByRole("tab", { name: "登录流程" }).click();
    await panel.getByText("会话 30 天不过期").waitFor();
    assert.equal(await button(tree, "查看分支 登录流程").getAttribute("aria-pressed"), "true");
    await tree.getByText("已汇总回主线").waitFor();
    await page.getByText("三个分支都查完了").waitFor();
    assert.equal(await tree.locator(".branch--done").count(), 2);
    await button(panel, "收起分支").click();
    await panel.waitFor({ state: "detached" });
    // 切走再回来，分支图还在。
    await page.getByRole("button", { name: "写接口说明文档" }).click();
    await page.locator(".notice").waitFor();
    await page.locator(".sessionrow").first().click();
    await tree.locator(".branch--done").first().waitFor();
  },

  async "进度卡片：一直在上面，只更新内容，做完每步打勾"(page) {
    await send(page, "分头检查一遍代码");
    const card = page.getByRole("region", { name: "进度" });
    await card.getByText("先分三路把代码看一遍").waitFor();
    await page.locator(".branch").first().waitFor();
    assert.equal(await card.locator('[aria-current="step"]').innerText().then((text) => text.includes("分头检查")), true);
    const above = () => page.evaluate(() => document.querySelector(".plan").getBoundingClientRect().bottom <= document.querySelector(".branches").getBoundingClientRect().top);
    assert.ok(await above(), "进度卡片应该在分支图上面");
    await page.getByText("三个分支都查完了").waitFor();
    assert.ok(await above(), "做完也不挪位置");
    assert.equal(await card.locator(".plan__step--done").count(), 3);
    assert.equal(await card.count(), 1);
  },

  async "画图：图直接显示在对话里，点一下放大"(page) {
    await send(page, "画一张黄昏的远山");
    const picture = page.getByRole("button", { name: "放大 黄昏的远山.png" });
    await picture.waitFor();
    assert.ok((await picture.boundingBox()).width > 300);
    await picture.click();
    await page.getByRole("dialog", { name: "黄昏的远山.png" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" }).catch(() => {});
    assert.equal(await page.locator(".lightbox[open]").count(), 0);
  },

  async "规范：分页看，批准以后才开始"(page) {
    await page.locator(".composer__add").click();
    await page.getByRole("option", { name: /规范开发/ }).click();
    assert.equal(await box(page).inputValue(), "/openspec ");
    await box(page).pressSequentially("加一个深色主题");
    await page.keyboard.press("Enter");
    const review = page.getByRole("region", { name: "看一下这份规范" });
    await review.getByText("白色页面太刺眼").waitFor();
    await review.getByRole("tab", { name: "需求 ui-theme" }).click();
    await review.getByText("手动切换").waitFor();
    await review.getByRole("tab", { name: "任务" }).click();
    await button(review, "批准，开始做").click();
    await page.getByText("规范已存好").waitFor();
  },

  async "提示词优化：改好放回输入框，能还原，失败不丢原文"(page) {
    const input = box(page);
    await input.fill("修好优惠券");
    await button(page, "优化提示词").click();
    await page.getByText("已优化").waitFor();
    assert.match(await input.inputValue(), /^修好优惠券。其他地方的行为不变/);
    await button(page, "还原").click();
    assert.equal(await input.inputValue(), "修好优惠券");
    await input.fill("/improve 这次会失败");
    await page.keyboard.press("Enter");
    await page.getByRole("alert").getByText("连不上模型").waitFor();
    assert.equal(await input.inputValue(), "这次会失败");
    assert.equal(await page.locator(".turn").count(), 0);
  },

  async "朗读：展开播放器，五档倍速会记住，换一条就换着念"(page) {
    await page.evaluate(() => {
      window.said = [];
      speechSynthesis.speak = (line) => { said.push([line.text, line.rate]); };
      speechSynthesis.cancel = () => {};
    });
    await send(page, "画一张黄昏的远山");
    await button(page, "朗读").click();
    const player = page.getByRole("group", { name: "朗读" });
    assert.deepEqual(await player.getByRole("radio").allInnerTexts(), ["1×", "1.25×", "1.5×", "1.75×", "2×"]);
    await player.getByRole("radio", { name: "1.75×" }).click();
    assert.deepEqual(await page.evaluate(() => said.map(([, rate]) => rate)), [1, 1.75]);
    await button(player, "暂停").click();
    await button(player, "继续").click();
    await button(player, "停止").click();
    await button(page, "朗读").click();
    assert.equal(await player.getByRole("radio", { name: "1.75×" }).getAttribute("aria-checked"), "true");
  },

  async "选中文字：引用能就地回复，挂到输入框，跟着消息发出去"(page) {
    await send(page, "给我一段示例代码");
    await button(page, "朗读").waitFor();
    const line = page.locator(".msg--agent p", { hasText: "判断改成" });
    await line.click({ clickCount: 3 });
    const bar = page.getByRole("toolbar", { name: "选中的文字" });
    await button(bar, "引用").click();
    const reply = page.getByRole("dialog", { name: "引用" });
    assert.match(await reply.locator("blockquote").innerText(), /正好 300 元/);
    await page.keyboard.type("那 299 呢");
    await page.keyboard.press("Enter");
    await reply.waitFor({ state: "detached" });
    const chip = page.locator(".composer .quotechip");
    assert.match(await chip.innerText(), /“判断改成[\s\S]*”[\s\S]*附带回复/);
    // 切走再回来还在。
    await page.getByRole("button", { name: "写接口说明文档" }).click();
    await page.locator(".notice").waitFor();
    await page.locator(".sessionrow").first().click();
    await chip.waitFor();
    await send(page, "给我一段示例代码，两种都算");
    assert.equal(await chip.count(), 0);
    const mine = page.locator(".msg--user").last();
    assert.match(await mine.locator("blockquote").innerText(), /判断改成 >= 以后/);
    assert.deepEqual((await mine.locator("p").allInnerTexts()).join("|"), "那 299 呢\n\n给我一段示例代码，两种都算");
    // 点别处就收起。
    await page.waitForTimeout(400);
    await line.last().click({ clickCount: 3 });
    await bar.waitFor();
    await page.locator(".topbar--titled").click({ position: { x: 500, y: 20 } });
    await bar.waitFor({ state: "detached" });
  },

  async "支线对话：选中就能问，接着问，回答带回主线，主线不多一个字"(page) {
    await send(page, "给我一段示例代码");
    await page.locator(".msg--agent p", { hasText: "判断改成" }).click({ clickCount: 3 });
    await button(page, "在支线对话中提问").click();
    const panel = page.getByRole("complementary", { name: "支线对话" });
    await panel.locator(".quotechip").waitFor();
    await page.keyboard.type("为什么是 300");
    await page.keyboard.press("Enter");
    await panel.getByText("改成 >= 就对了").waitFor();
    assert.match(await panel.locator(".msg--user blockquote").innerText(), /判断改成/);
    await panel.getByRole("textbox").fill("还有别的地方吗");
    await page.keyboard.press("Enter");
    await panel.locator(".turn").nth(1).getByText("改成 >= 就对了").waitFor();
    assert.equal(await panel.getByRole("tab").count(), 1);
    await button(panel, "把回答带回主线").click();
    assert.match(await page.locator(".composer .quotechip").innerText(), /因为判断用的是/);
    await button(panel, "收起分支").click();
    assert.equal(await page.locator(".turn").count(), 1);
    await button(page, "支线对话 1").click();
    await panel.locator(".turn").nth(1).waitFor();
  },

  async "排队：运行中写好下一条，做完自己发，能改能取消"(page) {
    await send(page, "分头检查一遍代码");
    const queue = page.getByRole("list", { name: "排队中" });
    await page.getByPlaceholder("按 ⌘⏎ 加入队列").waitFor();
    await box(page).fill("单按回车不排队");
    await page.keyboard.press("Enter");
    assert.equal(await queue.count(), 0);
    for (const text of ["给我一段示例代码", "取消这条", "改这条"]) { await box(page).fill(text); await page.keyboard.press("Meta+Enter"); }
    assert.equal(await queue.getByRole("listitem").count(), 3);
    await queue.getByRole("listitem").filter({ hasText: "取消这条" }).getByRole("button", { name: "取消排队" }).click();
    await queue.getByRole("listitem").filter({ hasText: "改这条" }).getByRole("button", { name: "改一下" }).click();
    assert.equal(await box(page).inputValue(), "改这条");
    assert.equal(await queue.getByRole("listitem").count(), 1);
    await page.getByText("判断改成").waitFor();
    assert.equal(await queue.count(), 0);
    assert.equal(await box(page).inputValue(), "改这条");
  },

  async "排队：停下以后删掉一条，剩下的不会自己发出去"(page) {
    await send(page, TASK);
    await approval(page).waitFor();
    await page.getByPlaceholder("按 ⌘⏎ 加入队列").waitFor();
    for (const text of ["删掉这条", "留着这条"]) { await box(page).fill(text); await page.keyboard.press("Meta+Enter"); }
    await button(page, "停止").click();
    const queue = page.getByRole("list", { name: "排队中" });
    await queue.getByRole("button", { name: "现在发" }).waitFor();
    const turns = await page.locator(".turn").count();
    await queue.getByRole("listitem").filter({ hasText: "删掉这条" }).getByRole("button", { name: "取消排队" }).click();
    await page.waitForTimeout(400);
    assert.equal(await queue.getByRole("listitem").count(), 1);
    assert.equal(await page.locator(".turn").count(), turns);
    await queue.getByRole("button", { name: "现在发" }).click();
    await page.locator(".turn").nth(turns).getByText("留着这条").waitFor();
  },

  async "引用表格：格子之间分得开"(page) {
    await page.getByRole("button", { name: "写接口说明文档" }).click();
    const table = page.locator(".msg--agent table").first();
    await table.scrollIntoViewIfNeeded();
    await table.evaluate((node) => { node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); getSelection().selectAllChildren(node); node.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); });
    const bar = page.getByRole("toolbar", { name: "选中的文字" });
    await bar.waitFor();
    // 滚一点，浮条跟着走，不收起。
    const [before, moved] = [await bar.boundingBox(), await page.locator(".main__scroll").evaluate((node) => { const from = node.scrollTop; node.scrollTop += from > 40 ? -30 : 30; return node.scrollTop - from; })];
    await page.waitForTimeout(200);
    assert.ok(moved && Math.abs((await bar.boundingBox()).y - before.y) <= 31);
    await button(bar, "引用").click();
    assert.match(await page.getByRole("dialog", { name: "引用" }).locator("blockquote").innerText(), /title \| string \| 是 \| 标题/);
  },

  async "流式输出：字一点点出来，不露格式符号，页面平滑往下走"(page) {
    await page.setViewportSize({ width: 960, height: 520 });
    await send(page, "给我一段示例代码");
    await button(page, "朗读").waitFor();
    await page.evaluate(() => {
      window.seen = []; window.tops = [];
      const look = () => {
        const text = [...document.querySelectorAll(".turn")].slice(1).at(-1)?.querySelector(".md")?.innerText;
        if (text !== undefined && text !== seen.at(-1)) seen.push(text);
        const scroller = document.querySelector(".main__scroll");
        if (scroller && scroller.scrollTop !== tops.at(-1)) tops.push(scroller.scrollTop);
        requestAnimationFrame(look);
      };
      look();
    });
    await send(page, "给我一段示例代码");
    await page.locator(".codeblock").nth(3).getByText("npm test").waitFor();
    await button(page, "朗读").nth(1).waitFor();
    await page.waitForTimeout(600);
    const { seen, tops, left } = await page.evaluate(() => { const node = document.querySelector(".main__scroll"); return { seen, tops, left: node.scrollHeight - node.scrollTop - node.clientHeight }; });
    // 演示分 15 段给。慢的机器画得少，也要比这个多，才算匀开了。
    assert.ok(seen.length > 15, "一共只变了 " + seen.length + " 次");
    assert.deepEqual(seen.filter((text) => text.includes("\x60")), []);
    assert.ok(tops.length > 8 && left < 2, JSON.stringify([tops, left]));
    assert.ok(tops.every((top, at) => !at || top >= tops[at - 1]), "往回跳了：" + tops.map(Math.round).join());
  },

  async "支线面板：引用再长也不撑破，能调宽度、记住、关掉"(page) {
    await send(page, "给我一段示例代码");
    await button(page, "朗读").waitFor();
    await page.locator(".msg--agent .md").evaluate((node) => { node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); getSelection().selectAllChildren(node); node.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); });
    await button(page, "在支线对话中提问").click();
    const panel = page.getByRole("complementary", { name: "支线对话" });
    const inside = async () => {
      const box = await panel.boundingBox();
      for (const part of [button(panel, "收起分支"), panel.locator(".sideinput__card"), button(panel, "发送到支线")]) { const at = await part.boundingBox(); assert.ok(at.x >= box.x && at.x + at.width <= box.x + box.width + 0.5, JSON.stringify([at, box])); }
      return box;
    };
    await page.waitForTimeout(400);
    const before = await inside();
    await page.mouse.move(before.x, 300);
    await page.mouse.down();
    await page.mouse.move(before.x + 70, 300, { steps: 4 });
    await page.mouse.up();
    const after = await inside();
    assert.ok(Math.abs(before.width - after.width - 70) < 6, JSON.stringify([before, after]));
    await button(panel, "收起分支").click();
    await panel.waitFor({ state: "detached" });
    await page.setViewportSize({ width: 820, height: 700 });
    await page.locator(".msg--agent p", { hasText: "判断改成" }).click({ clickCount: 3 });
    await button(page, "在支线对话中提问").click();
    await page.waitForTimeout(400);
    await inside();
  },

  async "来源：审批卡片说清读过什么，列表能信任，英文也对"(page) {
    await send(page, "对照网页上的价格");
    const card = approval(page);
    await card.getByText("数据可能被带走").waitFor();
    assert.deepEqual((await card.locator(".concern li").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim()), ["网页 prices.example", "附件 附件/报价单.pdf", "网页 forum.example，写在 笔记.md 里"]);
    assert.equal(await button(card, "允许，并信任这些来源").count(), 1);
    await button(page, "来源 3").click();
    const list = page.getByRole("dialog", { name: "读过的外来内容" });
    await list.getByLabel("信任 https://prices.example").check();
    await page.waitForFunction(() => document.querySelectorAll("#origins-menu input:checked").length === 1);
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "hidden" });
    await button(card, "拒绝并关闭").click();
    await page.getByText("没有发送").waitFor();
    await button(page, "来源 3").waitFor();
  },

  async "代码块：能运行、看结果、交给 agent，命令能放进终端"(page) {
    await send(page, "给我一段示例代码");
    const [python, bash] = [page.locator(".codeblock").nth(0), page.locator(".codeblock").nth(1)];
    await button(python, "运行").click();
    await python.getByText("运行完成").waitFor();
    assert.equal(await python.locator(".runresult pre").innerText(), "250");
    assert.equal(await button(python, "放进终端").count(), 0);
    await button(python, "交给 agent 看").click();
    assert.match(await page.locator(".composer .quotechip").innerText(), /250/);
    await button(bash, "放进终端").click();
    const terminal = page.getByRole("region", { name: "终端" });
    await button(terminal, "把选中的交给 agent").click();
    assert.equal(await page.locator(".composer .quotechip").count(), 2);
    await button(terminal, "收起终端").click();
    await terminal.waitFor({ state: "detached" });
    await button(page, "终端").click();
    await terminal.waitFor();
  },

  async "附件能拖进来、移除，发出后显示成标签"(page) {
    const drop = (type) => page.evaluate((name) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["x"], "报表.csv"));
      window.dispatchEvent(new DragEvent(name, { dataTransfer, bubbles: true, cancelable: true }));
    }, type);
    await drop("dragenter");
    await page.getByText("松开就添加到这条消息").waitFor();
    await drop("drop");
    await page.locator(".filechip", { hasText: "报表" }).waitFor();
    await button(page, "添加和指令").click();
    await page.getByRole("option", { name: /^文件/ }).click();
    await page.locator(".filechip", { hasText: "报价单" }).waitFor();
    await button(page, "移除 报价单.xlsx").click();
    assert.equal(await page.locator(".filechip").count(), 1);
    await send(page, "看看这个表");
    await page.locator(".msg--user .filechip", { hasText: "报表" }).waitFor();
    assert.equal(await page.locator(".composer .filechip").count(), 0);
    assert.ok(!(await page.locator(".msg--user").innerText()).includes("附件："));
    // 卡片上是类型、名字和所在的文件夹。
    assert.deepEqual((await page.locator(".msg--user .filechip").innerText()).split("\n").filter(Boolean), ["CSV", "报表", "附件"]);
  },

  async "做完的步骤收成一行，点开能看全"(page) {
    await send(page, TASK);
    for (let i = 0; i < 3; i++) { await button(page, "允许这一次").click(); await page.waitForTimeout(500); }
    await page.getByRole("button", { name: /完成了 6 步/ }).click();
    assert.equal(await page.locator(".steps .tool").count(), 6);
  },

  async "自己的技能能改"(page) {
    await button(page, "插件").click();
    await button(page, "新建技能").click();
    const form = page.getByRole("dialog", { name: "新建技能" });
    await form.getByRole("textbox").nth(0).fill("my-notes");
    await form.getByRole("textbox").nth(1).fill("记笔记");
    await form.getByRole("textbox").nth(2).fill("# 记笔记\n\n一条一行");
    await form.getByRole("button", { name: "保存" }).click();
    await button(page, "编辑").click();
    const edit = page.getByRole("dialog", { name: "编辑 /my-notes" });
    assert.equal(await edit.getByRole("textbox").nth(1).inputValue(), "# 记笔记\n\n一条一行");
    await edit.getByRole("textbox").nth(1).fill("# 会议笔记\n\n一条一行");
    await edit.getByRole("button", { name: "保存" }).click();
    await page.locator(".plugin", { hasText: "会议笔记" }).waitFor();
  },

  async "密钥不回显，两种语言都没有横向滚动"(page) {
    await page.setViewportSize({ width: 960, height: 640 });
    await page.getByRole("button", { name: "设置" }).click();
    await button(page, "模型").click();
    await button(page, "替换密钥").click();
    await page.getByRole("textbox", { name: "API 密钥" }).fill("sk-test-value-000000000");
    await button(page, "保存密钥").click();
    await button(page, "替换密钥").waitFor();
    assert.ok(!(await page.content()).includes("sk-test-value"));
    await button(page, "通用").click();
    await page.getByRole("radio", { name: "English" }).click({ force: true });
    await page.getByRole("heading", { name: "Settings" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    for (const name of ["Privacy log", "Write the API reference", "Sync dist to staging", "Migrate to TypeScript"]) {
      await page.getByRole("button", { name }).first().click();
      await page.waitForTimeout(600);
      const over = await page.evaluate(() => [...document.querySelectorAll("html, .main__scroll, .sidebar, .dock")]
        .filter((element) => element.scrollWidth > element.clientWidth).map((element) => element.className || element.tagName));
      assert.deepEqual(over, [], name);
    }
    // 文件内容和命令输出保持原样，不翻译。
    const text = await page.evaluate(() => { document.querySelectorAll(".tool__output").forEach((element) => element.remove()); return document.body.innerText; });
    assert.ok(!/[\u4e00-\u9fff]/.test(text), "英文界面里还有中文");
  },
};

const failed = await withApp(async (open) => {
  // 每次开几个页面：首页有 3D 画面，全部一起开会把慢的机器拖死。
  const waiting = Object.entries(cases).filter(([name]) => name.includes(process.argv[2] ?? ""));
  let failures = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let next; (next = waiting.shift());) {
      const [name, run] = next;
      let page, error;
      try {
        page = await open();
        page.setDefaultTimeout(12000);
        await run(page);
        assert.deepEqual(page.problems, []);
      } catch (caught) { error = caught; }
      await page?.context().close();
      console.log(`${error ? "失败" : "通过"}  ${name}`);
      if (error) {
        failures++;
        console.log(String(error.message).split("\n").slice(0, 6).join("\n"));
      }
    }
  }));
  return failures;
});
console.log(failed ? `${failed} 项失败` : "全部通过");
process.exitCode = failed ? 1 : 0;
