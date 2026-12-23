import { BrowserWindow, session } from "electron";
import type { RenderPdf } from "../../src/tools/documents.ts";

let count = 0;

/** Prints a page in a hidden window of its own: no scripts, no network, nothing kept afterwards. */
export const renderPdf: RenderPdf = async (html, signal) => {
  const partition = session.fromPartition("pdf-" + ++count);
  partition.setPermissionRequestHandler((_, __, done) => done(false));
  partition.webRequest.onBeforeRequest(({ url }, done) => done({ cancel: url !== "app://pdf/" && !url.startsWith("data:") }));
  partition.protocol.handle("app", () => new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
  const window = new BrowserWindow({ show: false, webPreferences: { session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
  const stop = () => window.destroy();
  signal.addEventListener("abort", stop, { once: true });
  try {
    await window.loadURL("app://pdf/");
    return await window.webContents.printToPDF({
      pageSize: "A4", printBackground: true, margins: { top: 0.8, bottom: 0.8, left: 0.85, right: 0.85 }, displayHeaderFooter: true, headerTemplate: "<span></span>",
      footerTemplate: '<div style="width:100%;text-align:center;font-size:8px;color:#98a2b3"><span class="pageNumber"></span></div>',
    });
  } finally {
    signal.removeEventListener("abort", stop);
    if (!window.isDestroyed()) window.destroy();
  }
};
