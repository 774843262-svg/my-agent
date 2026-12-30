import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { atomicWrite } from "../fs/atomic-write.ts";

const label = z.strictObject({ title: z.string().max(200).optional(), pinned: z.literal(true).optional() });
export type Label = z.infer<typeof label>;

/** Names and pins the user gave to sessions. Kept apart from the session files, which only ever grow. */
export function sessionLabels(dataDir: string) {
  const path = join(dataDir, "session-labels.json");
  function all(): Record<string, Label> {
    try {
      return z.record(z.string(), label).parse(JSON.parse(readFileSync(path, "utf8")));
    } catch {
      return {};
    }
  }
  return {
    all,
    set(id: string, change: { title?: string; pinned?: boolean } | undefined) {
      const { [id]: old, ...rest } = all();
      const title = change?.title ?? old?.title;
      const pinned = change?.pinned ?? old?.pinned;
      const next = change && (title || pinned) ? { ...rest, [id]: { ...(title && { title }), ...(pinned && { pinned: true }) } } : rest;
      mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      atomicWrite(path, Buffer.from(JSON.stringify(next, null, 2) + "\n"), 0o600, () => {});
    },
  };
}
