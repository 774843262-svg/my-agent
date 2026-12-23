import { matchesGlob, relative } from "node:path";
import { spawn } from "node:child_process";
import { rgPath } from "@vscode/ripgrep";
import { z } from "zod";
import { childEnv } from "../security/env-allowlist.ts";
import { sensitive } from "../security/sensitive.ts";
import { guardedPath } from "../security/workspace-guard.ts";
import { defineTool, failure } from "./types.ts";
import type { ToolContext, ToolResult } from "./types.ts";

const exclusions = sensitive.map(name => name.includes("/") ? "**/" + name : name)
  .flatMap(name => ["--iglob", "!" + name, "--iglob", "!" + (name.includes("/") ? name : "**/" + name) + "/**"]);

export const search = defineTool({
  name: "search",
  description: "Search with a ripgrep regex and optional glob. Returns up to 200 matching lines.",
  risk: "read",
  schema: z.strictObject({
    pattern: z.string(), path: z.string().min(1).optional(), glob: z.string().optional(),
  }),
  async execute({ pattern, path = ".", glob }, ctx) {
    const target = guardedPath(ctx.workspaceRoot, path);
    const args = ["--no-config", "-n", "-H", "--color=never"];
    if (glob !== undefined) args.push("--glob", glob);
    args.push(...exclusions, "-e", pattern, "--", target);
    return run(args, ctx);
  },
});

export const listFiles = defineTool({
  name: "list_files",
  description: "List up to 500 sorted workspace-relative files, including hidden files. Optional path and glob.",
  risk: "read",
  schema: z.strictObject({ path: z.string().min(1).optional(), glob: z.string().optional() }),
  async execute({ path = ".", glob }, ctx) {
    const target = relative(ctx.workspaceRoot, guardedPath(ctx.workspaceRoot, path)) || ".";
    if (/(^|\/)\.git(\/|$)/i.test(target)) return failure("Protected path");
    // Positive rg globs override ignore rules, so filter after enumeration.
    return run(["--no-config", "--files", "--hidden", "--null", "--sort", "path", "--no-require-git",
      ...exclusions, "--iglob", "!.git", "--iglob", "!**/.git/**", "--iglob", "!**/._*", "--", target], ctx, true, glob);
  },
});

function matches(path: string, glob: string) {
  const pattern = glob.replace(/^!/, "");
  // Node globs skip leading dots in wildcard components.
  const name = pattern.includes("/") ? path : path.split("/").at(-1)!;
  const visible = (s: string) => s.replace(/(^|\/)\./g, "$1\u0001");
  return matchesGlob(visible(name), visible(pattern)) !== glob.startsWith("!");
}

function run(args: string[], ctx: ToolContext, list = false, glob?: string) {
  const limit = list ? 500 : 200;
  return new Promise<ToolResult>((resolve, reject) => {
    const child = spawn(rgPath, args, {
      cwd: ctx.workspaceRoot, env: childEnv(), stdio: ["ignore", "pipe", "pipe"],
    });
    let reason = "";
    // Without a pid, kill() would signal our own process group, so spawn's signal option is unsafe here.
    const stop = (message: string) => {
      reason ||= message;
      if (child.pid) child.kill("SIGKILL");
    };
    const abort = () => stop("Cancelled by user");
    const timer = setTimeout(() => stop("Search timed out"), 30_000);
    ctx.signal.addEventListener("abort", abort, { once: true });
    const cleanup = () => {
      clearTimeout(timer);
      ctx.signal.removeEventListener("abort", abort);
    };
    const lines: string[] = [];
    function include(path: string) {
      count++;
      if (lines.length === limit && path >= lines[limit - 1]!) return;
      let i = lines.length;
      while (i && lines[i - 1]! > path) i--;
      lines.splice(i, 0, path);
      if (lines.length > limit) lines.pop();
    }
    let count = 0;
    let pending = "";
    function finishLine() {
      if (list) {
        const path = pending.replace(/^\.\//, "");
        if (!glob || matches(path, glob)) {
          include(path);
        }
      } else if (++count <= limit) lines.push(pending.length > 2000 ? pending.slice(0, 2000) + "…" : pending);
      pending = "";
    }
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      const parts = chunk.split(list ? "\0" : "\n");
      for (const [i, part] of parts.entries()) {
        if (i) finishLine();
        if (list) pending += part;
        else if (count < limit) pending += part.slice(0, 2001 - pending.length);
      }
    });
    child.stderr.resume();
    child.once("error", error => {
      cleanup();
      reject(error);
    });
    child.once("close", code => {
      cleanup();
      if (reason) return resolve(failure(reason));
      if (pending) finishLine();
      if (list && (code === 0 || code === 1)) {
        return resolve({ content: [...lines, "[" + count + " total files]"].join("\n") });
      }
      if (code === 1) return resolve({ content: "No matches" });
      if (code !== 0) return resolve(failure("Search failed. Check the expression and glob."));
      if (count > 200) lines.push("[" + count + " total matches]");
      resolve({ content: lines.join("\n") });
    });
  });
}
