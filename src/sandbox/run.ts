import { spawn } from "node:child_process";
import type { ToolResult } from "../tools/types.ts";
import { executable, sandbox } from "./seatbelt.ts";
import type { Access } from "./seatbelt.ts";

export function capture(limit = 30 * 1024) {
  const half = limit / 2;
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

export interface RunOptions {
  root: string;
  command: string;
  /** Available to the command as "$1", "$2" and so on, so nothing needs quoting. */
  args?: string[];
  env?: Record<string, string>;
  network?: boolean;
  timeout: number;
  signal: AbortSignal;
  access?: Access;
  limit?: number;
}

export interface RunResult { reason: string; code: number | null; signal: NodeJS.Signals | null; output: string }

/** Runs a Bash command in the sandbox. Rejects before starting when the sandbox is unavailable. */
export async function runSandboxed({ root, command, args = [], env, network = false, timeout, signal, access, limit }: RunOptions): Promise<RunResult> {
  const plan = sandbox(root, command, network, access);
  return new Promise<RunResult>((resolve, reject) => {
    const child = spawn(executable, [...plan.args, "agent", ...args], {
      cwd: root, detached: true, env: { ...plan.env, ...env }, stdio: ["ignore", "pipe", "pipe"],
    });
    child.once("error", reject);
    const pid = child.pid;
    if (!pid) return;
    const output = capture(limit);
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
    const timer = setTimeout(() => stop("Timed out"), timeout * 1000);
    signal.addEventListener("abort", abort, { once: true });
    // A background job may keep both pipes open after Bash has exited.
    child.once("exit", (code, killed) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (!reason) killGroup(pid, "SIGKILL");
      else if (!killGroup(pid, 0)) clearTimeout(escalation);
      const drain = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
      }, 50);
      child.once("close", () => {
        clearTimeout(drain);
        resolve({ reason, code, signal: killed, output: output.text() });
      });
    });
  }).finally(plan.cleanup);
}

export function report({ reason, code, signal, output }: RunResult): ToolResult {
  return { content: [reason, signal ? "Signal " + signal : "Exit code " + code, output].filter(Boolean).join("\n"), isError: !!reason || code !== 0 };
}
