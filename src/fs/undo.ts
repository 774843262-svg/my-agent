import { unlinkSync } from "node:fs";
import { relative } from "node:path";
import { guardedPath } from "../security/workspace-guard.ts";
import { hash, readBytes } from "./file-state.ts";
import { atomicWrite } from "./atomic-write.ts";
import type { ToolContext } from "../tools/types.ts";

export interface Edit {
  path: string;
  before?: { bytes: Buffer; mode: number };
  digest: string;
}

export function undo(edits: Edit[], ctx: Pick<ToolContext, "workspaceRoot" | "fileState">) {
  const files = new Map<string, boolean>();
  for (const { path, before, digest } of edits.toReversed()) {
    const name = relative(ctx.workspaceRoot, path);
    if (files.get(name) === false) continue;
    function verify() {
      if (guardedPath(ctx.workspaceRoot, path, true) !== path || hash(readBytes(path).bytes) !== digest) throw Error();
    }
    try {
      verify();
      if (before) {
        atomicWrite(path, before.bytes, before.mode, verify);
        ctx.fileState.set(path, hash(before.bytes));
      } else {
        unlinkSync(path);
        ctx.fileState.delete(path);
      }
      files.set(name, true);
    } catch {
      ctx.fileState.delete(path);
      files.set(name, false);
    }
  }
  return files;
}
