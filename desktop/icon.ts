import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

// Draws the app icon and the menu bar icon from the same shark the window animates.
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const source = ["creatures", "ocean"].map(name => stripTypeScriptTypes(readFileSync(here("renderer/src/lib/" + name + ".ts"), "utf8")).replace(/^import .*$/gm, "").replaceAll("export ", "")).join("\n");
const page = `
const paint = size => Object.assign(document.createElement("canvas"), { width: size, height: size }).getContext("2d");
const model = document.createElement("canvas");
const ocean = createOcean(model);
// Drawn large once and scaled down in steps, which keeps small sizes clean.
const pose = (thing) => {
  ocean.draw([{ kind: "shark", x: 1024, y: 1024, size: 780, yaw: -0.5, phase: 0.9, swim: 1.2, ...thing }], 2048, 2048, 1, 1.4);
  let copy = paint(2048);
  copy.drawImage(model, 0, 0);
  return copy.canvas;
};
const shrink = (from, size) => {
  while (from.width > size * 2) {
    const half = paint(from.width / 2);
    half.imageSmoothingQuality = "high";
    half.drawImage(from, 0, 0, half.canvas.width, half.canvas.height);
    from = half.canvas;
  }
  return from;
};
const hero = pose({ x: 1115, y: 1050, pitch: 0.12 });
// Tiny sizes show less body and more face.
const small = pose({ x: 1085, y: 1070, size: 800, pitch: 0.12, yaw: -0.62 });
window.icon = (size) => {
  const ctx = paint(size);
  ctx.scale(size / 1024, size / 1024);
  ctx.save();
  // Apple's grid: an 824 tile with a soft shadow.
  ctx.shadowColor = "rgb(0 20 60 / 0.28)"; ctx.shadowBlur = size / 50; ctx.shadowOffsetY = size / 90;
  const tile = ctx.createLinearGradient(0, 100, 0, 924); tile.addColorStop(0, "#FFFFFF"); tile.addColorStop(1, "#DCEBFF");
  ctx.beginPath(); ctx.roundRect(100, 100, 824, 824, 186); ctx.fillStyle = tile; ctx.fill();
  ctx.restore();
  ctx.imageSmoothingQuality = "high";
  const width = size < 70 ? 1010 : 930;
  ctx.drawImage(shrink(size < 70 ? small : hero, (width / 1024) * size), 512 - width / 2, 512 - width / 2, width, width);
  return ctx.canvas.toDataURL("image/png");
};
window.tray = (size) => {
  const ctx = paint(size);
  ctx.imageSmoothingQuality = "high";
  const flat = paint(2048);
  flat.drawImage(pose({ x: 1165, y: 1060, size: 850, yaw: 0, swim: 0 }), 0, 0);
  flat.globalCompositeOperation = "source-in"; flat.fillStyle = "#000"; flat.fillRect(0, 0, 2048, 2048);
  flat.globalCompositeOperation = "destination-out"; flat.beginPath(); flat.arc(1165 + 0.655 * 850, 1060 - 0.1 * 850, 92, 0, 7); flat.fill();
  ctx.drawImage(shrink(flat.canvas, size), 0, 0, size, size);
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
