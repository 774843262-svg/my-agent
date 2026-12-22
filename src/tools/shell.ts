import { spawn } from "node:child_process";
import { z } from "zod";
import { childEnv } from "../security/env-allowlist.ts";
import { defineTool } from "./types.ts";
import type { ToolResult } from "./types.ts";

function capture() {
  const half = 15 * 1024;
  let head = Buffer.alloc(0);
  let tail = Buffer.alloc(0);
  let size = 0;
  return {
    push(chunk: Buffer) {
      size += chunk.length;
      const n = Math.min(half - head.length, chunk.length);
      if (n) head = Buffer.concat([head, chunk.subarray(0, n)]);
      if (chunk.length > n) tail = Buffer.concat([tail, chunk.subarray(n)]).subarray(-half);
    },
    text() {
      const omitted = size - head.length - tail.length;
      return omitted > 0
        ? head.toString() + "\n[" + omitted + " bytes omitted]\n" + tail.toString()
        : Buffer.concat([head, tail]).toString();
    },
  };
}

function killGroup(pid: number, signal: NodeJS.Signals | 0) {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}

export const shell = defineTool({
  name: "shell",
  description: "Run a Bash command. It already starts in the workspace root, so do not cd there. The user must approve every command: prefer search and read_file for inspecting code, and keep commands short. Timeout defaults to 120 seconds.",
  risk: "exec",
  schema: z.strictObject({ command: z.string().min(1), timeout_sec: z.int().min(1).max(600).optional() }),
  async execute({ command, timeout_sec = 120 }, ctx) {
    return new Promise<ToolResult>((resolve, reject) => {
      const child = spawn("/bin/bash", ["-c", command], {
        cwd: ctx.workspaceRoot, detached: true, env: childEnv(), stdio: ["ignore", "pipe", "pipe"],
      });
      child.once("error", reject);
      const pid = child.pid;
      if (!pid) return;
      const output = capture();
      child.stdout.on("data", output.push);
      child.stderr.on("data", output.push);
      let reason = "";
      let escalation: NodeJS.Timeout | undefined;
      function stop(message: string) {
        if (reason || !pid) return;
        reason = message;
        killGroup(pid, "SIGTERM");
        escalation = setTimeout(() => killGroup(pid, "SIGKILL"), 2000);
      }
      const abort = () => stop("Cancelled by user");
      const timeout = setTimeout(() => stop("Timed out"), timeout_sec * 1000);
      ctx.signal.addEventListener("abort", abort, { once: true });
      // A background job may keep both pipes open after Bash has exited.
      child.once("exit", (code, signal) => {
        clearTimeout(timeout);
        ctx.signal.removeEventListener("abort", abort);
        if (!reason) killGroup(pid, "SIGKILL");
        else if (!killGroup(pid, 0)) clearTimeout(escalation);
        const drain = setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
        }, 50);
        child.once("close", () => {
          clearTimeout(drain);
          const status = signal ? "Signal " + signal : "Exit code " + code;
          resolve({
            content: [reason, status, output.text()].filter(Boolean).join("\n"),
            isError: !!reason || code !== 0,
          });
        });
      });
    });
  },
});
