import { chromium } from "playwright-core";
import { preview } from "vite";

// 用本机的 Chrome 打开构建好的页面，结束时一起关掉。
export async function withApp(run) {
  const server = await preview({ configFile: new URL("../vite.config.ts", import.meta.url).pathname, mode: "mock", preview: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const browser = await chromium.launch({ channel: "chrome" });
  const open = async (options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2, locale: "zh-CN", ...options });
    const page = await context.newPage();
    page.problems = [];
    // SLOW=6 模拟慢六倍的机器，用来找只在慢机器上出现的问题。
    if (process.env.SLOW) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOW) });
    page.on("console", (message) => { if (["error", "warning"].includes(message.type())) page.problems.push(message.text()); });
    page.on("pageerror", (error) => page.problems.push(String(error)));
    page.on("request", (request) => { if (![origin + "/", "data:", "blob:"].some((start) => request.url().startsWith(start))) page.problems.push("外部请求 " + request.url()); });
    await page.goto(origin);
    await page.getByRole("textbox").waitFor();
    return page;
  };
  try {
    return await run(open);
  } finally {
    await browser.close();
    await server.close();
  }
}

export const TASK = "购物车折扣算错了：满 300 减 50 的券，正好 300 元时没生效，帮我修好。有问题打 13800138000。";

export async function send(page, text) {
  await page.getByRole("textbox").fill(text);
  await page.getByRole("textbox").press("Enter");
}

export const approval = (page) => page.getByRole("region", { name: /等待批准|awaiting approval/ });
