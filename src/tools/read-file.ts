import { z } from "zod";
import { snapshot } from "../fs/file-state.ts";
import { guardedPath } from "../security/workspace-guard.ts";
import { defineTool } from "./types.ts";

export const readFile = defineTool({
  name: "read_file",
  description: "Read numbered UTF-8 lines. Offset starts at 1. At most 2000 lines or 256 KiB.",
  risk: "read",
  schema: z.strictObject({
    path: z.string().min(1),
    offset: z.int().positive().optional(),
    limit: z.int().positive().optional(),
  }),
  async execute({ path, offset = 1, limit = 2000 }, ctx) {
    const real = guardedPath(ctx.workspaceRoot, path);
    const { digest, text } = snapshot(real);
    ctx.fileState.set(real, digest);
    let line = 1;
    let start = 0;
    let content = "";
    let bytes = 0;
    const end = offset + Math.min(2000, limit);
    while (start < text.length && line < end) {
      const newline = text.indexOf("\n", start);
      const stop = newline < 0 ? text.length : newline;
      if (line >= offset) {
        const body = text.slice(start, stop).replace(/\r$/, "");
        const entry = line + "\t" + body + "\n";
        bytes += Buffer.byteLength(entry);
        if (bytes > 256 * 1024 - 64) break;
        content += entry;
      }
      start = stop + 1;
      line++;
    }
    if (start < text.length) {
      let remaining = text.endsWith("\n") ? 0 : 1;
      for (let i = start; i < text.length; i++) {
        if (text[i] === "\n") remaining++;
      }
      content += "[" + remaining + " lines remaining]";
    }
    return { content };
  },
});
