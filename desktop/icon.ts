import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

// Draws the app icon and the menu bar icon from a flat drawing, which reads better at small sizes than the 3D model.
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const source = stripTypeScriptTypes(readFileSync(here("renderer/src/lib/iconShark.ts"), "utf8")).replaceAll("export ", "");
const page = `
const mask = silhouette(1024);
const fine = painter(1024), plain = painter(1024, false);
const paint = size => Object.assign(document.createElement("canvas"), { width: size, height: size }).getContext("2d");
window.icon = (size) => {
  const ctx = paint(size);
  ctx.scale(size / 1024, size / 1024);
  ctx.save();
  // Apple's grid: an 824 tile with a soft shadow.
  ctx.shadowColor = "rgb(0 20 60 / 0.28)"; ctx.shadowBlur = size / 50; ctx.shadowOffsetY = size / 90;
  ctx.beginPath(); ctx.roundRect(100, 100, 824, 824, 186); 
  const tile = ctx.createLinearGradient(0, 100, 0, 924); tile.addColorStop(0, "#FFFFFF"); tile.addColorStop(1, "#E9F3FF");
  ctx.fillStyle = tile; ctx.fill();
  ctx.restore();
  ctx.imageSmoothingQuality = "high";
  const width = size < 40 ? 820 : 740;
  ctx.drawImage((size < 70 ? plain : fine)(1.1), 512 - width / 2, 512 - width / 2, width, width);
  return ctx.canvas.toDataURL("image/png");
};
window.tray = (size) => {
  const ctx = paint(size);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(mask, 0, 0, size, size);
  return ctx.canvas.toDataURL("image/png");
};`;

const browser = await chromium.launch({ channel: "chrome" });
const dir = mkdtempSync(join(tmpdir(), "my-agent-icon-"));
try {
  const tab = await browser.newPage();
  await tab.addScriptTag({ content: source + page });
  const draw = async (name: "icon" | "tray", size: number) =>
    Buffer.from((await tab.evaluate(([fn, px]) => (globalThis as unknown as Record<string, (px: number) => string>)[fn]!(px), [name, size] as const)).split(",")[1]!, "base64");
  const set = join(dir, "icon.iconset");
  mkdirSync(set);
  for (const size of [16, 32, 128, 256, 512]) {
    writeFileSync(join(set, `icon_${size}x${size}.png`), await draw("icon", size));
    writeFileSync(join(set, `icon_${size}x${size}@2x.png`), await draw("icon", size * 2));
  }
  execFileSync("/usr/bin/iconutil", ["-c", "icns", set, "-o", here("assets/icon.icns")]);
  writeFileSync(here("renderer/src/assets/shark.png"), await draw("icon", 128));
  writeFileSync(here("assets/trayTemplate.png"), await draw("tray", 18));
  writeFileSync(here("assets/trayTemplate@2x.png"), await draw("tray", 36));
  if (process.argv[2]) writeFileSync(process.argv[2], await draw("icon", 512));
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
