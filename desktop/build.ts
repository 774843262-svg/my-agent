import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, cpSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { rgPath } from "@vscode/ripgrep";
import { build } from "vite";
import { VERSION } from "../src/main.ts";
import { installCua } from "./fetch-cua.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const mock = process.argv.includes("--mock");
const out = here("build/app/");

await build({ configFile: here("vite.config.ts"), mode: mock ? "mock" : "production", logLevel: "warn" });
if (!mock) {
  // The preload script runs in Electron's sandbox, which only loads CommonJS.
  for (const [entry, file, format] of [["main/index.ts", "main.js", "es"], ["../src/redact/names-worker.ts", "names-worker.js", "es"], ["preload/index.ts", "preload.cjs", "cjs"], ["preload/terminal.ts", "terminal-preload.cjs", "cjs"]] as const) {
    await build({
      configFile: false, logLevel: "warn", publicDir: false,
      resolve: { alias: { "@vscode/ripgrep": here("main/rg.ts") } },
      ssr: { noExternal: true, external: ["electron", "node-pty", "onnxruntime-web"] },
      build: { ssr: here(entry), target: "node24", outDir: out, emptyOutDir: false, minify: false, rollupOptions: { output: { entryFileNames: file, format, codeSplitting: false } } },
    });
  }
  mkdirSync(out + "bin", { recursive: true });
  copyFileSync(rgPath, out + "bin/rg");
  execFileSync("/usr/bin/swiftc", ["-O", "-o", out + "bin/mac-helper", here("../src/native/helper.swift")], { stdio: "inherit" });
  await installCua(out);
  // The terminal library loads its own compiled files, so it stays as it is, for this kind of Mac only.
  const pty = here("../node_modules/node-pty/");
  const helper = `prebuilds/darwin-${process.arch}/`;
  for (const part of ["package.json", "LICENSE", "lib", helper]) cpSync(pty + part, out + "node_modules/node-pty/" + part, { recursive: true, dereference: true, filter: path => !/\.(map|test\.js)$/.test(path) });
  chmodSync(out + "node_modules/node-pty/" + helper + "spawn-helper", 0o755);
  // Runs the model that finds names. Only the plain WebAssembly version is needed.
  const ort = here("../node_modules/onnxruntime-web/");
  for (const part of ["package.json", "dist/ort.node.min.mjs", "dist/ort-wasm-simd-threaded.mjs", "dist/ort-wasm-simd-threaded.wasm"]) cpSync(ort + part, out + "node_modules/onnxruntime-web/" + part, { dereference: true });
  const common = realpathSync(ort) + "/../onnxruntime-common/";
  for (const part of ["package.json", "dist/esm"]) cpSync(common + part, out + "node_modules/onnxruntime-common/" + part, { recursive: true, dereference: true, filter: path => !path.endsWith(".map") });
  cpSync(here("../src/redact/names/"), out + "names", { recursive: true });
  cpSync(here("../src/skills/builtin/"), out + "skills", { recursive: true });
  cpSync(here("assets/"), out, { recursive: true, filter: path => !path.endsWith(".icns") && !path.endsWith(".svg") });
  writeFileSync(out + "package.json", JSON.stringify({ name: "my-agent", productName: "my-agent", version: VERSION, type: "module", main: "main.js" }, null, 2) + "\n");
}
