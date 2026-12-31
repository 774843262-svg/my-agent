import { readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, join, sep } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, protocol, safeStorage, screen, session, shell, Tray } from "electron";
import type { IpcMainInvokeEvent } from "electron";
import { sanitize } from "../../src/cli/sanitize.ts";
import { readBytes } from "../../src/fs/file-state.ts";
import { token } from "../../src/redact/vault.ts";
import { listModels } from "../../src/llm/models.ts";
import { reminderStore } from "../../src/reminders/store.ts";
import { startReminders } from "../../src/reminders/scheduler.ts";
import type { AgentBridge, AppEvent, SettingsPatch } from "../renderer/src/bridge/types.ts";
import { createBrowser } from "./browser.ts";
import { createBuddy } from "./buddy.ts";
import { createHost } from "./host.ts";
import { calls } from "./ipc.ts";
import { renderPdf } from "./pdf.ts";
import { renderPicture } from "./studio.ts";
import { createTerminal } from "./terminal.ts";
import { createPlugins } from "./plugins.ts";
import type { Reply } from "./ipc.ts";
import { loosens, settingsStore } from "./settings.ts";
import { names } from "../../src/redact/names.ts";
import { loadShellEnv } from "./shell-env.ts";

const origin = "app://my-agent";
const ISSUES = "https://github.com/774843262-svg/my-agent/issues/new";
const root = join(import.meta.dirname, "renderer");
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png",
};
// Opening one of these shows it. Anything else might run.
const viewable = new Set([".docx", ".xlsx", ".pptx", ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".csv", ".txt", ".md"]);
// These open in the browser, where scripts inside them run.
const pages = new Set([".html", ".htm", ".svg"]);
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' data:; "
  + "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// A separate profile keeps automated tests away from the user's settings.
if (process.env.MY_AGENT_PROFILE) app.setPath("userData", process.env.MY_AGENT_PROFILE);
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true } }]);
app.enableSandbox();

let window: BrowserWindow | undefined;
let tray: Tray | undefined;
let quitting = false;
const browser = createBrowser({
  window: () => window,
  changed: state => window?.webContents.send("agent:app", { type: "browser", state } satisfies AppEvent),
});

const terminal = createTerminal({
  window: () => window, serve,
  changed: state => window?.webContents.send("agent:app", { type: "terminal", state } satisfies AppEvent),
});

async function serve(request: Request) {
  const url = new URL(request.url);
  const path = join(root, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
  if (request.method !== "GET" || url.origin !== origin && url.host !== "my-agent" || !path.startsWith(root + sep)) return new Response(null, { status: 404 });
  try {
    return new Response(new Uint8Array(await readFile(path)), {
      headers: { "content-type": types[extname(path)] ?? "application/octet-stream", // The terminal page draws its own styles. It shows no text from the model and nothing can be loaded into it.
        "content-security-policy": url.pathname === "/terminal.html" ? policy.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'") : policy, "x-content-type-options": "nosniff" },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

const boundsFile = () => join(app.getPath("userData"), "window.json");
/** Where the window was last time, unless that screen is gone. */
function lastBounds() {
  try {
    const { x, y, width, height } = JSON.parse(readFileSync(boundsFile(), "utf8")) as Electron.Rectangle;
    if (![x, y, width, height].every(Number.isInteger)) return {};
    const { workArea } = screen.getDisplayMatching({ x, y, width, height });
    const visible = x < workArea.x + workArea.width - 100 && x + width > workArea.x + 100 && y >= workArea.y && y < workArea.y + workArea.height - 60;
    return visible ? { x, y, width, height } : {};
  } catch {
    return {};
  }
}
function saveBounds() {
  try {
    if (window && !window.isDestroyed()) writeFileSync(boundsFile(), JSON.stringify(window.getNormalBounds()), { mode: 0o600 });
  } catch {
    // Only a convenience.
  }
}

function show() {
  if (window) {
    window.show();
    window.focus();
    return;
  }
  window = new BrowserWindow({
    width: 1280, height: 820, minWidth: 960, minHeight: 640, ...lastBounds(), show: false, title: "my-agent",
    titleBarStyle: "hidden", trafficLightPosition: { x: 17, y: 22 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0E1014" : "#F0F3F9",
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  window.once("ready-to-show", () => window?.show());
  // Closing keeps the agent and reminders running in the menu bar.
  window.on("close", event => {
    saveBounds();
    if (quitting) return;
    event.preventDefault();
    window?.hide();
  });
  window.on("closed", () => { window = undefined; });
  void window.loadURL(origin + "/");
}

/** Opens the window at one of its pages. */
function openAt(view: Extract<AppEvent, { type: "open" }>["view"]) {
  show();
  const { webContents } = window!;
  const go = () => webContents.send("agent:app", { type: "open", view } satisfies AppEvent);
  if (webContents.isLoading()) webContents.once("did-finish-load", go);
  else go();
}

let quiet = () => false;
function notify(title: string, body: string, click = show) {
  const notice = new Notification({ title, body: sanitize(body), silent: quiet() });
  notice.on("click", click);
  notice.show();
}

function lockDown() {
  session.defaultSession.setPermissionRequestHandler((_, permission, done) => done(permission === "clipboard-sanitized-write"));
  session.defaultSession.setPermissionCheckHandler((_, permission) => permission === "clipboard-sanitized-write");
  app.on("web-contents-created", (_, contents) => {
    if (browser.owns(contents)) return;
    contents.on("will-navigate", event => event.preventDefault());
    contents.on("will-attach-webview", event => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
  });
}

function start() {
  if (app.isPackaged) loadShellEnv();
  lockDown();
  protocol.handle("app", serve);
  const settings = settingsStore(app.getPath("userData"), {
    encrypt: text => {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("系统钥匙串不可用，没有保存密钥。");
      return safeStorage.encryptString(text);
    },
    decrypt: bytes => safeStorage.decryptString(bytes),
  });
  const applyTheme = () => { nativeTheme.themeSource = settings.get().appearance; };
  applyTheme();
  quiet = () => !settings.get().sound;
  terminal.setFont(settings.get().codeSize);

  // Electron's own requests follow the system proxy.
  const fetch: typeof globalThis.fetch = (input, init) => net.fetch(input instanceof URL ? input.href : input, init);
  const plugins = createPlugins({
    dataDir: () => settings.config().dataDir, fetch,
    trash: path => shell.trashItem(path),
    async pickSkill() {
      const { filePaths: [path] } = await dialog.showOpenDialog(window!, { properties: ["openDirectory"], message: "选择带 SKILL.md 的技能文件夹。里面的说明会被 agent 当作你的要求，只导入信得过的。" });
      return path;
    },
    async confirmServer(url) {
      const { response } = await dialog.showMessageBox(window!, {
        type: "warning", buttons: ["添加", "取消"], defaultId: 1, cancelId: 1, message: "添加这个外部服务？",
        detail: new URL(url).origin + "\n\nagent 调用它时，参数会发给对方。每次调用前仍会按权限设置问你。",
      });
      return response === 0;
    },
  });
  const host = createHost({
    config: settings.config, access: settings.access, browser: browser.agent, buddyName: () => settings.get().buddyName, renderPdf, renderPicture, fetch,
    emit: (id, event) => window?.webContents.send("agent:event", id, event),
    attention(kind, title, isBuddy) {
      const { notifyDone, notifyAsk, buddyName } = settings.get();
      if (window?.isFocused() || !(kind === "done" ? notifyDone : notifyAsk)) return;
      if (isBuddy) {
        const text = { approval: "有件事等你点头", question: "有个问题想问你", done: title.replace(token, "〔已遮住〕").replace(/\s+/g, " ").slice(0, 120) }[kind];
        if (text) notify(buddyName, text, () => openAt("buddy"));
        return;
      }
      const text = { approval: "等你批准", question: "有个问题要问你", done: "这一轮结束了" }[kind];
      notify(text, title.replace(token, "〔已遮住〕"));
      if (kind !== "done") app.dock?.bounce("informational");
    },
  });
  // Whatever changes a plugin also reaches the friend's running chat.
  const refreshing = { ...plugins };
  for (const name of ["setPlugin", "addServer", "removeServer", "saveSkill", "importSkill", "removeSkill"] as const) {
    const change = plugins[name] as (...values: unknown[]) => Promise<unknown>;
    Object.assign(refreshing, { [name]: async (...values: unknown[]) => {
      const result = await change(...values);
      host.buddy.refresh();
      return result;
    } });
  }
  const buddy = createBuddy({
    host, dataDir: () => settings.config().dataDir, hasKey: settings.hasKey,
    changed: () => window?.webContents.send("agent:app", { type: "buddy" } satisfies AppEvent),
    fail: message => notify(settings.get().buddyName, "定时任务出了问题：" + message, () => openAt("buddy")),
  });
  const bridge: Omit<Required<AgentBridge>, "subscribe" | "watch"> = {
    ...host, ...refreshing, ...buddy.bridge,
    async readPicture(id, path) {
      if (extname(path).toLowerCase() !== ".png") throw new Error("不是 PNG 图片");
      const { bytes } = readBytes(host.file(id, path));
      if (bytes.length > 40 * 1024 * 1024 || bytes.toString("latin1", 1, 4) !== "PNG") throw new Error("这张图片打不开");
      return "data:image/png;base64," + bytes.toString("base64");
    },
    async openFile(id, path, reveal) {
      const file = host.file(id, path);
      if (reveal) return shell.showItemInFolder(file);
      const kind = extname(file).toLowerCase();
      if (pages.has(kind)) {
        const { response } = await dialog.showMessageBox(window!, {
          type: "question", buttons: ["打开", "取消"], defaultId: 1, cancelId: 1, message: "在浏览器里打开这个网页？",
          detail: basename(file) + "\n\n网页里的程序会运行，也能联网。只打开你让 agent 做的网页。",
        });
        if (response !== 0) return;
      } else if (!viewable.has(kind)) throw new Error("这种文件不能直接打开");
      const problem = await shell.openPath(file);
      if (problem) throw new Error(problem);
    },
    async exportSession(id) {
      const { filePath } = await dialog.showSaveDialog(window!, { defaultPath: join(app.getPath("downloads"), "my-agent-" + id + ".zip"), filters: [{ name: "ZIP", extensions: ["zip"] }], message: "隐私已经遮住。里面有对话、隐私记录和一份方便阅读的文字版。" });
      if (!filePath) return false;
      await host.export(id, filePath);
      shell.showItemInFolder(filePath);
      return true;
    },
    async sendFeedback(text) {
      const lines = text.split("\n");
      await shell.openExternal(ISSUES + "?title=" + encodeURIComponent(lines[0]!.slice(0, 80)) + "&body=" + encodeURIComponent(text));
    },
    async showProject(id) {
      const problem = await shell.openPath(host.folder(id));
      if (problem) throw new Error(problem);
    },
    async deleteSession(id) {
      const { response } = await dialog.showMessageBox(window!, {
        type: "warning", buttons: ["移到废纸篓", "取消"], defaultId: 1, cancelId: 1, message: "删除这个会话？",
        detail: "对话和它的隐私记录会移到废纸篓。项目里的文件不受影响。",
      });
      if (response !== 0) return false;
      for (const file of await host.release(id)) await shell.trashItem(file);
      return true;
    },
    async attach(path, files) {
      let paths = files as unknown as string[] | undefined;
      if (!paths) paths = (await dialog.showOpenDialog(window!, { properties: ["openFile", "multiSelections"], message: "选择要给 agent 看的文件。项目外的文件会复制到项目的“附件”文件夹。" })).filePaths.slice(0, 20);
      return host.attach(path, paths);
    },
    async createSession(path) {
      if (!settings.hasKey()) throw new Error("还没有填写 API 密钥，请到“设置”里填写。");
      return host.createSession(path);
    },
    async send(id, text) {
      if (!settings.hasKey()) throw new Error("还没有填写 API 密钥，请到“设置”里填写。");
      return host.send(id, text);
    },
    async pickWorkspace() {
      const { filePaths: [path] } = await dialog.showOpenDialog(window!, { properties: ["openDirectory", "createDirectory"], message: "选择 agent 可以读写的项目文件夹" });
      return path ? host.allow(path) : null;
    },
    async listModels() {
      if (!settings.hasKey()) throw new Error("还没有填写 API 密钥，请到“设置”里填写。");
      return listModels(settings.config());
    },
    openTerminal: (id, text) => terminal.show(host.folder(id), text),
    restartTerminal: id => terminal.restart(host.folder(id)),
    async closeTerminal() {
      terminal.hide();
    },
    async placeTerminal(bounds) {
      terminal.setBounds(bounds);
    },
    terminalSelection: () => terminal.selection(),
    async getBrowser() {
      return browser.state();
    },
    browse: to => browser.navigate(to),
    async placeBrowser(bounds) {
      browser.setBounds(bounds);
    },
    async clearBrowser() {
      const { response } = await dialog.showMessageBox(window!, {
        type: "warning", buttons: ["清除", "取消"], defaultId: 1, cancelId: 1, message: "清除内置浏览器的数据？",
        detail: "网站的登录状态、缓存和浏览历史都会清掉，要重新登录。不影响你平时用的浏览器。",
      });
      if (response === 0) await browser.clear();
      return response === 0;
    },
    async getSettings() {
      return settings.get();
    },
    async saveSettings(patch: SettingsPatch) {
      const current = settings.get();
      // The key goes to this address, so a new one needs the user's word outside the page.
      if (patch.baseURL && new URL(patch.baseURL).origin !== new URL(current.baseURL).origin) {
        const { response } = await dialog.showMessageBox(window!, {
          type: "warning", buttons: ["使用新地址", "取消"], defaultId: 1, cancelId: 1,
          message: "把对话和 API 密钥发到新的地址？", detail: new URL(patch.baseURL).origin,
        });
        if (response !== 0) return current;
      }
      if (patch.access === "full" && current.access !== "full") {
        const { response } = await dialog.showMessageBox(window!, {
          type: "warning", buttons: ["全部自动", "取消"], defaultId: 1, cancelId: 1, message: "让 agent 不再逐项问你？",
          detail: "它会直接改文件、运行命令、联网和使用外部工具。联网的命令能把项目里的文件内容发出去，而且不会先遮住隐私。只在信任的项目里使用。\n\n要把真实隐私交给外部工具，或者操作其他应用时，仍会问你。退出应用后恢复“逐项审批”。",
        });
        if (response !== 0) return current;
      }
      if (patch.guard) {
        const change = loosens(current.guard, patch.guard);
        if (change) {
          const { response } = await dialog.showMessageBox(window!, {
            type: "warning", buttons: ["关闭", "取消"], defaultId: 1, cancelId: 1,
            message: change === "all" ? "不再遮住敏感信息？" : "不再遮住密码和密钥？",
            detail: "之后的消息、文件内容和命令输出里，" + (change === "all" ? "手机号、证件号、密码这些" : "密码、密钥和卡验证码") + "会原样发给模型服务。随时可以再打开。",
          });
          if (response !== 0) return current;
        }
        // Runs once now, so that a problem shows here and not in the middle of a task.
        if (patch.guard.on && patch.guard.names) await names.ready(["客户张伟明"]);
      }
      settings.save(patch);
      applyTheme();
      if (patch.codeSize !== undefined) terminal.setFont(patch.codeSize);
      if (patch.buddyName !== undefined) setMenus();
      return settings.get();
    },
    async pickAvatar(remove) {
      if (remove) settings.saveAvatar();
      else {
        const { filePaths: [path] } = await dialog.showOpenDialog(window!, { properties: ["openFile"], message: "选一张图片当头像，只存在这台电脑上", filters: [{ name: "图片", extensions: ["png", "jpg", "jpeg"] }] });
        if (path) {
          const picture = nativeImage.createFromPath(path);
          const { width, height } = picture.getSize();
          if (!width || !height) throw new Error("这张图片打不开，换一张 PNG 或 JPG 试试。");
          const side = Math.min(width, height);
          settings.saveAvatar(picture.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side }).resize({ width: 192, height: 192, quality: "best" }).toPNG());
        }
      }
      return settings.get();
    },
    async saveApiKey(key) {
      settings.saveKey(key);
    },
    async changeDataDir() {
      const { filePaths: [path] } = await dialog.showOpenDialog(window!, {
        properties: ["openDirectory", "createDirectory"], message: "选择存放会话、记忆和提醒的文件夹。应用会重新启动，旧数据留在原处。",
      });
      if (!path) return false;
      settings.save({ dataDir: path });
      app.relaunch();
      app.quit();
      return true;
    },
  };
  ipcMain.handle("agent:call", async (event: IpcMainInvokeEvent, method: unknown, args: unknown): Promise<Reply> => {
    try {
      if (event.senderFrame !== window?.webContents.mainFrame || new URL(event.senderFrame!.url).host !== "my-agent") throw new Error("来源不对");
      if (typeof method !== "string" || !Object.hasOwn(calls, method)) throw new Error("没有这个接口");
      const name = method as keyof typeof calls;
      const parsed = calls[name].safeParse(args);
      if (!parsed.success) throw new Error("参数不对");
      return { ok: true, value: await (bridge[name] as (...values: unknown[]) => Promise<unknown>)(...parsed.data) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "未知错误" };
    }
  });

  buddy.start();
  const stopReminders = startReminders(reminderStore(settings.config().dataDir), ({ title, text }) => notify(title, text), message => notify("提醒", message));

  const quit = { label: "退出 my-agent", accelerator: "Cmd+Q", click: () => app.quit() };
  /** Built again when the friend gets a new name. */
  function setMenus() {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: "my-agent", submenu: [{ role: "about", label: "关于 my-agent" }, { type: "separator" }, { label: "设置…", accelerator: "Cmd+,", click: () => openAt("settings") }, { type: "separator" }, { role: "hide", label: "隐藏" }, { role: "hideOthers", label: "隐藏其他" }, { type: "separator" }, quit] },
      { label: "前往", submenu: [{ label: "新建任务", accelerator: "Cmd+N", click: () => openAt("new") }, { label: settings.get().buddyName, accelerator: "Cmd+J", click: () => openAt("buddy") }, { label: "搜索任务", accelerator: "Cmd+K", click: () => openAt("search") }] },
      { label: "编辑", submenu: [{ role: "undo", label: "撤销" }, { role: "redo", label: "重做" }, { type: "separator" }, { role: "cut", label: "剪切" }, { role: "copy", label: "复制" }, { role: "paste", label: "粘贴" }, { role: "selectAll", label: "全选" }] },
      { label: "窗口", submenu: [{ role: "minimize", label: "最小化" }, { role: "close", label: "关闭窗口" }, { role: "togglefullscreen", label: "全屏" }] },
    ]));
    tray?.setContextMenu(Menu.buildFromTemplate([{ label: "打开窗口", click: show }, { label: `找${settings.get().buddyName}聊聊`, click: () => openAt("buddy") }, { type: "separator" }, quit]));
  }
  const icon = nativeImage.createFromPath(join(import.meta.dirname, "trayTemplate.png"));
  tray = new Tray(icon);
  tray.setToolTip("my-agent");
  setMenus();

  app.on("activate", show);
  app.on("second-instance", show);
  app.on("before-quit", () => { quitting = true; saveBounds(); });
  app.on("will-quit", event => {
    // MCP servers are separate programs, so give them a moment to stop.
    event.preventDefault();
    stopReminders();
    buddy.stop();
    terminal.close();
    const limit = new Promise(resolve => setTimeout(resolve, 5000));
    void Promise.race([host.close(), limit]).finally(() => app.exit(0));
  });
  show();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  process.chdir(homedir());
  app.on("window-all-closed", () => {});
  void app.whenReady().then(start).catch((error: unknown) => {
    dialog.showErrorBox("my-agent 无法启动", error instanceof Error ? error.message : "未知错误");
    app.exit(1);
  });
}
