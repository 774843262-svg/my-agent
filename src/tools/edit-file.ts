import { lstatSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { atomicWrite } from "../fs/atomic-write.ts";
import { hash, snapshot } from "../fs/file-state.ts";
import { guardedPath } from "../security/workspace-guard.ts";
import { defineTool, failure } from "./types.ts";
import type { ToolContext } from "./types.ts";

const schema = z.strictObject({ path: z.string().min(1), old_string: z.string(), new_string: z.string() });

export const editFile = defineTool({
  name: "edit_file",
  description: "Replace one unique string in a previously read file. Use empty old_string only to create.",
  risk: "write",
  schema,
  check(args, ctx) {
    const plan = prepare(args, ctx);
    if ("content" in plan) return plan;
    return undefined;
  },
  async execute(args, ctx) {
    const plan = prepare(args, ctx);
    if ("content" in plan) return plan;
    const { real, expected, data, before, resolve } = plan;
    const { old_string, path } = args;
    if (!old_string) mkdirSync(dirname(real), { recursive: true });
    function verify() {
      if (resolve() !== real || (old_string && snapshot(real).digest !== expected)) {
        throw new Error("File changed; read it again");
      }
    }
    verify();
    atomicWrite(real, data, before?.mode, verify);
    const digest = hash(data);
    ctx.edits?.push({ path: real, digest, ...(before && { before }) });
    ctx.fileState.set(real, digest);
    return { content: "Saved " + path };
  },
});

function prepare({ path, old_string, new_string }: z.infer<typeof schema>, ctx: ToolContext) {
  const resolve = () => guardedPath(ctx.workspaceRoot, path, true);
  const real = resolve();
  const expected = ctx.fileState.get(real);
  let before: { bytes: Buffer; mode: number } | undefined;
  let data: Buffer;
  if (!old_string) {
    if (lstatSync(real, { throwIfNoEntry: false })) return failure("File already exists");
    if (!new_string) return failure("No change");
    data = Buffer.from(new_string);
  } else {
    if (!expected) return failure("Read the file first");
    const file = snapshot(real);
    if (file.digest !== expected) return failure("File changed; read it again");
    before = { bytes: Buffer.from(file.bom + file.text), mode: file.mode };
    const eol = file.text.match(/\r?\n/)?.[0] ?? "\n";
    const old = old_string.replaceAll(/\r?\n/g, eol);
    const next = new_string.replaceAll(/\r?\n/g, eol);
    const i = file.text.indexOf(old);
    if (i < 0) return failure("String not found");
    if (file.text.indexOf(old, i + 1) >= 0) return failure("Multiple matches");
    if (old === next) return failure("No change");
    data = Buffer.from(file.bom + file.text.slice(0, i) + next + file.text.slice(i + old.length));
  }
  return { real, expected, data, before, resolve };
}
