// Copies the detector of dsh-plugin-pii-guard into src/redact/core. Its code is changed there, never here.
// Usage: node scripts/update-pii-guard.ts /path/to/dsh-plugin-pii-guard
import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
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
    // Finding names needs a separate model, which is not included. The detector only refers to this type.
    const [span] = /export interface NerSpan \{[^}]*\}\n/.exec(readFileSync(join(from, name), "utf8"))!;
    writeFileSync(join(to, name), span);
    continue;
  }
  // Node runs these files directly, so imports name the TypeScript file. Nothing else changes.
  const text = readFileSync(join(from, name), "utf8").replace(/(from ')\.\/([\w-]+)\.js'/g, (_, start: string, file: string) => {
    waiting.push(file + ".ts");
    return `${start}./${file}.ts'`;
  });
  writeFileSync(join(to, name), text);
}
console.log("Copied " + [...copied].sort().join(", "));
