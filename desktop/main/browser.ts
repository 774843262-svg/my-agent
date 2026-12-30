import { session, WebContentsView } from "electron";
import type { BrowserWindow, Rectangle, WebContents } from "electron";
import { webAddress } from "../../src/tools/browser.ts";
import type { Browser, PageAct, PageView } from "../../src/tools/browser.ts";
import type { BrowserState } from "../renderer/src/bridge/types.ts";
import { pageScript } from "./page-script.ts";

const PARTITION = "persist:browser";
const WORLD = 1000;
const LOAD_MS = 15_000;
const keys: Record<string, string> = { return: "Return", tab: "Tab", escape: "Escape", up: "Up", down: "Down", left: "Left", right: "Right", pageup: "PageUp", pagedown: "PageDown" };
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** What the user typed in the address bar: an address, or words to search for. */
export function toAddress(text: string) {
  const typed = text.trim();
  const direct = webAddress(typed);
  if (direct) return direct.href;
  if (/^[^\s/:]+\.[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i.test(typed)) return webAddress("https://" + typed)?.href;
  if (/^(?:localhost|127\.0\.0\.1)(?::\d+)?(?:[/?#]\S*)?$/i.test(typed)) return webAddress("http://" + typed)?.href;
  return typed ? "https://www.bing.com/search?q=" + encodeURIComponent(typed) : undefined;
}

export interface BrowserOptions { window(): BrowserWindow | undefined; changed(state: BrowserState): void }

/** A real browser view inside the window. Its cookies are kept apart from the app, and pages get no access to it. */
export function createBrowser({ window, changed }: BrowserOptions) {
  let view: WebContentsView | undefined;
  let bounds: Rectangle | undefined;
  let open = false;
  let problem: string | undefined;
  let nextRef = 1;

  function ready() {
    if (view) return view;
    const own = session.fromPartition(PARTITION);
    own.setPermissionRequestHandler((_, __, done) => done(false));
    own.setPermissionCheckHandler(() => false);
    own.on("will-download", event => {
      event.preventDefault();
      problem = "download";
      report();
    });
    view = new WebContentsView({ webPreferences: { session: own, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
    view.setBorderRadius(12);
    const { webContents } = view;
    webContents.setUserAgent(webContents.getUserAgent().replace(/ (?:my-agent|Electron)\/\S+/g, ""));
    const guard = (event: { preventDefault(): void }, url: string) => { if (!webAddress(url)) event.preventDefault(); };
    webContents.on("will-navigate", event => guard(event, event.url));
    webContents.on("will-redirect", event => guard(event, event.url));
    // Links that want a new window open here instead.
    webContents.setWindowOpenHandler(({ url }) => {
      if (webAddress(url)) void go(url).catch(() => {});
      return { action: "deny" };
    });
    webContents.on("did-start-loading", () => { problem = undefined; report(); });
    webContents.on("did-fail-load", (_, code, text, __, main) => {
      // -3 is a load the page itself replaced.
      if (main && code !== -3) { problem = text || "failed"; report(); }
    });
    webContents.on("render-process-gone", () => { problem = "crashed"; report(); });
    for (const event of ["did-stop-loading", "did-navigate", "did-navigate-in-page", "page-title-updated"] as const) webContents.on(event as "did-stop-loading", report);
    return view;
  }
  function state(): BrowserState {
    const contents = view?.webContents;
    const history = contents?.navigationHistory;
    return {
      open, url: contents?.getURL() ?? "", title: contents?.getTitle() ?? "", loading: contents?.isLoadingMainFrame() ?? false,
      back: history?.canGoBack() ?? false, forward: history?.canGoForward() ?? false, ...(problem && { problem }),
    };
  }
  function report() {
    changed(state());
  }
  /** Drawn over the page area the window reserved, or taken away while something else is on top. */
  function place() {
    const host = window();
    if (!host || !view) return;
    if (!open || !bounds) return host.contentView.removeChildView(view);
    host.contentView.addChildView(view);
    view.setBounds(bounds);
  }
  function show() {
    open = true;
    ready();
    place();
    report();
  }
  async function settle(contents: WebContents, signal?: AbortSignal) {
    const until = Date.now() + LOAD_MS;
    await pause(250);
    while (contents.isLoadingMainFrame() && Date.now() < until) {
      signal?.throwIfAborted();
      await pause(100);
    }
    // Many pages fill in their content after loading, so wait until the amount of text stops changing.
    const amount = () => Promise.race([contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: "document.body ? document.body.innerText.length : 0" }]), pause(1000)]).catch(() => 0);
    let before: unknown = -1;
    for (let i = 0; i < 8; i++) {
      signal?.throwIfAborted();
      const now = await amount();
      if (now === before && !contents.isLoadingMainFrame()) return;
      before = now;
      await pause(350);
    }
  }
  async function go(url: string) {
    show();
    const limit = Symbol();
    const done = await Promise.race([ready().webContents.loadURL(url), pause(LOAD_MS).then(() => limit)]);
    // A slow page is still worth reading.
    if (done === limit) return;
  }
  type Request = Parameters<typeof pageScript>[0];
  async function inPage(request: Request) {
    const code = `(() => { try { return { value: (${pageScript.toString()})(${JSON.stringify(request)}) }; } catch (error) { return { error: String(error && error.message || error) }; } })()`;
    const reply = await ready().webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]) as { value?: unknown; error?: string };
    if (reply.error) throw new Error(reply.error);
    return reply.value;
  }

  const agent: Browser = {
    url: () => open ? view?.webContents.getURL() ?? "" : "",
    async open(url, signal) {
      const stop = () => view?.webContents.stop();
      signal.addEventListener("abort", stop, { once: true });
      try {
        await go(url);
        await settle(ready().webContents, signal);
      } finally {
        signal.removeEventListener("abort", stop);
      }
    },
    async read() {
      const page = await inPage({ kind: "read", first: nextRef }) as PageView;
      nextRef += page.items.length;
      return page;
    },
    async act(act: PageAct, signal) {
      const { webContents } = ready();
      const press = (keyCode: string) => {
        webContents.sendInputEvent({ type: "keyDown", keyCode });
        if (keyCode === "Return") webContents.sendInputEvent({ type: "char", keyCode });
        webContents.sendInputEvent({ type: "keyUp", keyCode });
      };
      switch (act.action) {
        case "click": {
          const at = await inPage({ kind: "aim", ref: act.ref }) as { x: number; y: number } | null;
          if (at && bounds) {
            const place = { x: Math.round(at.x), y: Math.round(at.y), button: "left", clickCount: 1 } as const;
            webContents.sendInputEvent({ type: "mouseMove", x: place.x, y: place.y });
            webContents.sendInputEvent({ type: "mouseDown", ...place });
            webContents.sendInputEvent({ type: "mouseUp", ...place });
          }
          break;
        }
        case "type":
          await inPage({ kind: "type", text: act.text, ...(act.ref && { ref: act.ref }) });
          break;
        case "select": await inPage({ kind: "select", ref: act.ref, text: act.text }); break;
        case "key": press(keys[act.key]!); break;
        case "scroll": press(act.text === "up" ? "PageUp" : "PageDown"); break;
        case "back": if (webContents.navigationHistory.canGoBack()) webContents.navigationHistory.goBack(); break;
      }
      await settle(webContents, signal);
    },
  };
  return {
    agent, state,
    /** The page area in the window, or null while it is covered. */
    setBounds(next: Rectangle | null) {
      bounds = next ?? undefined;
      place();
    },
    async navigate(to: string) {
      const { webContents } = ready();
      const { navigationHistory } = webContents;
      problem = undefined;
      switch (to) {
        case ":back": navigationHistory.goBack(); break;
        case ":forward": navigationHistory.goForward(); break;
        case ":reload": webContents.reload(); break;
        case ":stop": webContents.stop(); break;
        case ":open": show(); break;
        case ":close":
          open = false;
          webContents.stop();
          place();
          report();
          break;
        default: {
          const url = toAddress(to);
          // Failures show up in the state.
          if (url) await go(url).catch(() => {});
        }
      }
    },
    async clear() {
      const own = session.fromPartition(PARTITION);
      await own.clearStorageData();
      await own.clearCache();
      view?.webContents.navigationHistory.clear();
      if (view?.webContents.getURL()) view.webContents.reload();
    },
    /** True for pages in this browser, which have their own rules about where they may go. */
    owns: (contents: WebContents) => contents.session === session.fromPartition(PARTITION),
  };
}
