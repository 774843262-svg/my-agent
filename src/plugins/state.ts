import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { atomicWrite } from "../fs/atomic-write.ts";

/** Built-in groups of tools the user can switch off. */
export const features = ["agents", "draw", "spec", "documents", "code", "browser", "computer"] as const;
export type Feature = typeof features[number];

const schema = z.strictObject({ off: z.array(z.string().max(100)) });

/** Everything is on until the user switches it off. Skills are kept as "skill:name". */
export function pluginState(dataDir: string) {
  const path = join(dataDir, "plugins.json");
  let off = new Set<string>();
  try {
    off = new Set(schema.parse(JSON.parse(readFileSync(path, "utf8"))).off);
  } catch {
    // Nothing has been switched off yet.
  }
  return {
    on: (id: string) => !off.has(id),
    set(id: string, on: boolean) {
      if (on) off.delete(id);
      else off.add(id);
      mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      atomicWrite(path, Buffer.from(JSON.stringify({ off: [...off] }, null, 2) + "\n"), 0o600, () => {});
    },
  };
}
