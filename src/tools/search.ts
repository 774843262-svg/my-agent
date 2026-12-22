import { spawn } from "node:child_process";
import { rgPath } from "@vscode/ripgrep";
import { z } from "zod";
import { childEnv } from "../security/env-allowlist.ts";
import { guardedPath } from "../security/workspace-guard.ts";
import { defineTool, failure } from "./types.ts";
import type { ToolResult } from "./types.ts";

const exclusions = [".env*", "*.pem", "*.key", "id_rsa*", "id_ed25519*", "**/.git/config"]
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
      let count = 0;
      let pending = "";
      let error = "";
      function finishLine() {
        if (++count <= 200) lines.push(pending.length > 2000 ? pending.slice(0, 2000) + "…" : pending);
        pending = "";
      }
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
        const parts = chunk.split("\n");
        for (const [i, part] of parts.entries()) {
          if (i) finishLine();
          if (count < 200) pending += part.slice(0, 2001 - pending.length);
        }
      });
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
        error += chunk.slice(0, 4096 - error.length);
      });
      child.once("error", error => {
        cleanup();
        reject(error);
      });
      child.once("close", code => {
        cleanup();
        if (reason) return resolve(failure(reason));
        if (pending) finishLine();
        if (code === 1) return resolve({ content: "No matches" });
        if (code !== 0) return resolve(failure("Search failed: " + error));
        if (count > 200) lines.push("[" + count + " total matches]");
        resolve({ content: lines.join("\n") });
      });
    });
  },
});
