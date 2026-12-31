// Copies the detector of dsh-plugin-pii-guard into src/redact/core. Its code is changed there, never here.
// Usage: node scripts/update-pii-guard.ts /path/to/dsh-plugin-pii-guard
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const from = join(process.argv[2] ?? "", "src/core");
if (!process.argv[2] || !existsSync(join(from, "detect.ts"))) throw new Error("Give the folder of dsh-plugin-pii-guard");
const to = fileURLToPath(new URL("../src/redact/core", import.meta.url));
rmSync(to, { recursive: true, force: true });
mkdirSync(to);
const waiting = ["detect.ts", "policy.ts"];
const copied = new Set<string>();
for (let name; (name = waiting.pop());) {
  if (copied.has(name)) continue;
  copied.add(name);
  if (name === "ner.ts") {
    // The plugin borrows its ONNX library from the program around it. Here it comes from a package, and names.ts keeps the results.
    writeFileSync(join(to, "runtime.ts"), 'export { loadRuntime } from "../runtime.ts";\n');
    writeFileSync(join(to, name), readFileSync(join(from, name), "utf8").replace("'./runtime.js'", "'./runtime.ts'").replace(/\nexport class NerCache [\s\S]*$/, ""));
    continue;
  }
  // Node runs these files directly, so imports name the TypeScript file. Nothing else changes.
  const text = readFileSync(join(from, name), "utf8").replace(/(from ')\.\/([\w-]+)\.js'/g, (_, start: string, file: string) => {
    waiting.push(file + ".ts");
    return `${start}./${file}.ts'`;
  });
  writeFileSync(join(to, name), text);
}
cpSync(join(process.argv[2]!, "models/hfl-electra-small-v3"), fileURLToPath(new URL("../src/redact/names", import.meta.url)), { recursive: true, filter: path => !basename(path).startsWith("._") });
// The rest of the notice is about the library that the plugin uses.
const notice = fileURLToPath(new URL("../src/redact/names/NOTICE.md", import.meta.url));
writeFileSync(notice, readFileSync(notice, "utf8").replace(/\n## 推理运行库[\s\S]*$/, ""));
console.log("Copied " + [...copied].sort().join(", "));
