import { existsSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { session, WebContentsView } from "electron";
import type { BrowserWindow, Rectangle } from "electron";
import { spawn } from "node-pty";
import type { IPty } from "node-pty";
import type { TerminalState } from "../renderer/src/bridge/types.ts";
import { pasteable } from "./terminal-text.ts";

const KEEP = 400_000;
const PASSED = /^(HOME|USER|LOGNAME|PATH|LANG|LC_\w+|TMPDIR|SSH_AUTH_SOCK|(https?|no|all)_proxy)$/i;

interface Shell { pty: IPty; /** What it printed so far, for when it is shown again. */ past: string; size: { cols: number; rows: number } }
export interface TerminalOptions {
  window(): BrowserWindow | undefined;
  changed(state: TerminalState): void;
  /** Delivers the page. */
  serve(request: Request): Promise<Response>;
}

/**
 * The user's own shell, one per project folder, outside the agent's sandbox. The agent has no way to reach it.
 * It is drawn in a view of its own. The window that shows what the model writes can only paste into it,
 * so nothing runs until the user presses Return here.
 */
export function createTerminal({ window, changed, serve }: TerminalOptions) {
  const shells = new Map<string, Shell>();
  let view: WebContentsView | undefined;
  let ready: Promise<void> | undefined;
  let bounds: Rectangle | undefined;
  let open = false;
  let root = "";
  /** The one whose output is in the view. */
  let shown: Shell | undefined;
  let size = { cols: 80, rows: 16 };
  let font = 13;

  const send = (channel: string, value: unknown) => { if (view && !view.webContents.isDestroyed()) view.webContents.send("terminal:" + channel, value); };
  const report = () => changed({ open, root });

  /** Only the shell on screen follows the window, so one that comes back has to catch up. */
  function resize(shell: Shell) {
    if (shell.size.cols === size.cols && shell.size.rows === size.rows) return;
    shell.size = size;
    shell.pty.resize(size.cols, size.rows);
  }
  function prepare() {
    if (view) return ready!;
    const own = session.fromPartition("terminal");
    own.setPermissionRequestHandler((_, permission, done) => done(permission === "clipboard-sanitized-write" || permission === "clipboard-read"));
    own.webRequest.onBeforeRequest(({ url }, done) => done({ cancel: !url.startsWith("app://my-agent/") }));
    own.protocol.handle("app", serve);
    view = new WebContentsView({ webPreferences: { session: own, preload: join(import.meta.dirname, "terminal-preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
    view.setBackgroundColor("#00000000");
    // These messages belong to this view. The main window cannot send them.
    const { ipc } = view.webContents;
    ipc.on("terminal:input", (_, data: unknown) => { if (typeof data === "string" && data.length < 1_000_000) shells.get(root)?.pty.write(data); });
    ipc.on("terminal:size", (_, cols: unknown, rows: unknown) => {
      if (!Number.isInteger(cols) || !Number.isInteger(rows)) return;
      size = { cols: Math.min(500, Math.max(2, cols as number)), rows: Math.min(200, Math.max(1, rows as number)) };
      const shell = shells.get(root);
      if (shell) resize(shell);
    });
    ready = new Promise(resolve => ipc.once("terminal:ready", () => resolve()));
    void view.webContents.loadURL("app://my-agent/terminal.html");
    return ready;
  }
  function start(folder: string) {
    const shell = [process.env.SHELL, "/bin/zsh"].find(path => path && existsSync(path))!;
    const env = Object.fromEntries(Object.entries(process.env).flatMap(([name, value]) => value !== undefined && PASSED.test(name) ? [[name, value]] : []));
    const pty = spawn(shell, ["-l"], {
      name: "xterm-256color", ...size, cwd: folder,
      env: { HOME: homedir(), USER: userInfo().username, LANG: "zh_CN.UTF-8", ...env, SHELL: shell, TERM_PROGRAM: "my-agent", COLORTERM: "truecolor" },
    });
    const entry: Shell = { pty, past: "", size };
    shells.set(folder, entry);
    pty.onData(data => {
      entry.past = (entry.past + data).slice(-KEEP);
      if (root === folder && shells.get(folder) === entry) send("data", data);
    });
    pty.onExit(() => {
      if (shells.get(folder) !== entry) return;
      shells.delete(folder);
      if (root !== folder) return;
      open = false;
      place();
      report();
    });
    return entry;
  }
  function place() {
    const host = window();
    if (!host || !view) return;
    if (!open || !bounds) return host.contentView.removeChildView(view);
    host.contentView.addChildView(view);
    view.setBounds(bounds);
  }
  return {
    state: (): TerminalState => ({ open, root }),
    /** Shows the shell of a folder and puts text at its prompt. */
    async show(folder: string, text?: string) {
      open = true;
      root = folder;
      place();
      report();
      await prepare();
      // Another project may have been opened in the meantime.
      if (root !== folder) return;
      const shell = shells.get(folder) ?? start(folder);
      resize(shell);
      send("font", font);
      if (shown !== shell) {
        shown = shell;
        send("reset", shell.past);
      }
      if (text) send("paste", pasteable(text));
      if (window()?.isFocused()) view!.webContents.focus();
    },
    hide() {
      open = false;
      place();
      report();
      window()?.webContents.focus();
    },
    async restart(folder: string) {
      const old = shells.get(folder);
      shells.delete(folder);
      old?.pty.kill();
      await this.show(folder);
    },
    setFont(next: number) {
      font = next;
      send("font", font);
    },
    setBounds(next: Rectangle | null) {
      bounds = next ?? undefined;
      place();
    },
    /** What the user selected in the terminal. */
    async selection() {
      if (!view) return "";
      const { ipc } = view.webContents;
      const answer = new Promise<string>(resolve => {
        const timer = setTimeout(() => resolve(""), 1000);
        ipc.removeAllListeners("terminal:selection");
        ipc.once("terminal:selection", (_, text: unknown) => { clearTimeout(timer); resolve(typeof text === "string" ? text.slice(-20_000) : ""); });
      });
      send("select", null);
      return answer;
    },
    close() {
      for (const { pty } of shells.values()) pty.kill();
      shells.clear();
    },
  };
}
