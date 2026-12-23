import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

// Draws the app icon and the menu bar icon from the same shark the window animates.
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const source = stripTypeScriptTypes(readFileSync(here("renderer/src/lib/shark.ts"), "utf8")).replaceAll("export ", "");
const page = `
function seeded() { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
window.icon = (size) => {
  const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
  const ctx = canvas.getContext("2d");
  ctx.scale(size / 1024, size / 1024);
  ctx.beginPath(); ctx.roundRect(100, 100, 824, 824, 186); ctx.clip();
  const sea = ctx.createLinearGradient(0, 100, 0, 924);
  sea.addColorStop(0, "#0B2F7A"); sea.addColorStop(0.55, "#08194A"); sea.addColorStop(1, "#050B24");
  ctx.fillStyle = sea; ctx.fillRect(0, 0, 1024, 1024);
  const ray = ctx.createRadialGradient(640, 180, 0, 640, 180, 640);
  ray.addColorStop(0, "rgb(70 190 255 / 0.5)"); ray.addColorStop(1, "rgb(70 190 255 / 0)");
  ctx.fillStyle = ray; ctx.fillRect(0, 0, 1024, 1024);
  ctx.translate(512, 520); ctx.rotate(-0.2); ctx.scale(7.3, 7.3); ctx.translate(-49, -47);
  // Small sizes need a solid body, large ones show the particles.
  const small = size < 100;
  ctx.shadowColor = "#38C6FF"; ctx.shadowBlur = size / 22;
  const fill = ctx.createLinearGradient(0, 0, 100, 0);
  fill.addColorStop(0, "#8E6BFF"); fill.addColorStop(0.5, "#3C9BFF"); fill.addColorStop(1, "#7DF0FF");
  ctx.fillStyle = fill; ctx.globalAlpha = small ? 1 : 0.5; ctx.fill(new Path2D(SHARK));
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  if (!small) {
    const draw = createShark(2200, seeded());
    const still = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
    for (let i = 0; i < 40; i++) draw(still, i / 30, 1 / 30, { dark: true });
    draw(ctx, 1.21, 0, { dark: true });
  }
  return canvas.toDataURL("image/png");
};
window.tray = (size) => {
  const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
  const ctx = canvas.getContext("2d");
  ctx.scale(size / 100, size / 100); ctx.translate(0, 2); ctx.fill(new Path2D(SHARK));
  return canvas.toDataURL("image/png");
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
