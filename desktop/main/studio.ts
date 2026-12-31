import { BrowserWindow, session } from "electron";
import type { RenderPicture } from "../../src/tools/draw.ts";
import { drawInPage } from "./studio-page.ts";
import type { Drawn } from "./studio-page.ts";

const LIMIT_MS = 15_000;
let count = 0;
// The kit compiles the script with Function, which is why eval is allowed here and nowhere else.
const page = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:"><body>`;

/** Paints a picture in a hidden window of its own: no network, no files, no permissions, stopped after a while, nothing kept. */
export const renderPicture: RenderPicture = async (input, signal) => {
  const partition = session.fromPartition("studio-" + ++count);
  partition.setPermissionRequestHandler((_, __, done) => done(false));
  partition.setPermissionCheckHandler(() => false);
  partition.webRequest.onBeforeRequest(({ url }, done) => done({ cancel: url !== "app://studio/" && !url.startsWith("data:") }));
  partition.protocol.handle("app", () => new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } }));
  const window = new BrowserWindow({
    show: false, width: 800, height: 600,
    webPreferences: { session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, devTools: false },
  });
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", event => event.preventDefault());
  let stop = () => {};
  const stopped = new Promise<{ error: string }>(resolve => { stop = () => resolve({ error: "The script ran for too long. Use fewer loops and shapes." }); });
  const timer = setTimeout(stop, LIMIT_MS);
  signal.addEventListener("abort", stop, { once: true });
  contents.on("render-process-gone", stop);
  try {
    await window.loadURL("app://studio/");
    const result = await Promise.race([contents.executeJavaScript(`(${drawInPage.toString()})(${JSON.stringify(input)}).catch(error => ({ error: "The picture could not be checked: " + error }))`) as Promise<Drawn | { error: string }>, stopped]);
    signal.throwIfAborted();
    // The page ran the agent's code, so its answer is checked like any other input.
    if ("error" in result) return { error: String(result.error).slice(0, 600) };
    const { svg, png, problems, facts } = result;
    return { svg: String(svg), png: Buffer.from(String(png), "base64"), problems: problems.slice(0, 12).map(item => String(item).slice(0, 300)), facts: String(facts).slice(0, 400) };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    if (!window.isDestroyed()) window.destroy();
  }
};
