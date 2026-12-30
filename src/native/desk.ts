import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

/** Sends one request to the program that reads and operates other apps' windows. */
export type Desk = (method: string, params: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>;

export class DeskError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

interface Reply { id?: string; result?: unknown; error?: { code: string; message: string } }
const IDLE_MS = 120_000;
const LIMIT_MS = 45_000;
const program = "cua/DSH Computer Use.app/Contents/MacOS/dsh-cua-native";
const find = () => [join(import.meta.dirname, program), join(import.meta.dirname, "../../desktop/build/app", program)].find(path => existsSync(path));

/** One connection to the helper: JSON lines, one request at a time. It starts when needed and stops when idle. */
export function connectDesk(locate = find): Desk & { close(): void } {
  /** The running helper and the requests it still has to answer. */
  let current: { child: ChildProcessWithoutNullStreams; waiting: Map<string, (reply: Reply) => void> } | undefined;
  let idle: NodeJS.Timeout | undefined;
  let last: Promise<unknown> = Promise.resolve();
  let count = 0;

  function start() {
    if (current) return current;
    const path = locate();
    if (!path) throw new DeskError("MISSING", "");
    const { HOME = "", TMPDIR = "" } = process.env;
    const child = spawn(path, [], { env: { HOME, TMPDIR } });
    const waiting = new Map<string, (reply: Reply) => void>();
    const running = current = { child, waiting };
    createInterface({ input: child.stdout }).on("line", line => {
      try {
        const reply = JSON.parse(line) as Reply;
        if (reply.id) waiting.get(reply.id)?.(reply);
      } catch {
        // Not a reply.
      }
    });
    child.stderr.resume();
    child.stdin.on("error", () => {});
    const gone = () => {
      if (current === running) current = undefined;
      for (const done of [...waiting.values()]) done({ error: { code: "NATIVE_CLOSED", message: "The helper stopped" } });
    };
    child.on("error", gone);
    child.on("exit", gone);
    return running;
  }
  function close() {
    clearTimeout(idle);
    current?.child.stdin.end();
    current = undefined;
  }
  async function send(method: string, params: Record<string, unknown>, signal?: AbortSignal) {
    signal?.throwIfAborted();
    clearTimeout(idle);
    const { child: { stdin }, waiting } = start();
    const id = String(++count);
    const cancel = () => stdin.write(JSON.stringify({ type: "cancel", id }) + "\n");
    signal?.addEventListener("abort", cancel, { once: true });
    let limit: NodeJS.Timeout | undefined;
    try {
      const reply = await new Promise<Reply>(resolve => {
        waiting.set(id, resolve);
        limit = setTimeout(() => {
          resolve({ error: { code: "NATIVE_TIMEOUT", message: "The app did not answer in time" } });
          close();
        }, LIMIT_MS);
        stdin.write(JSON.stringify({ id, method, params }) + "\n");
      });
      if (reply.error) throw new DeskError(reply.error.code, reply.error.message);
      return reply.result;
    } finally {
      clearTimeout(limit);
      waiting.delete(id);
      signal?.removeEventListener("abort", cancel);
      idle = setTimeout(close, IDLE_MS).unref();
    }
  }
  const desk: Desk = (method, params, signal) => {
    const next = last.catch(() => {}).then(() => send(method, params, signal));
    last = next;
    return next;
  };
  return Object.assign(desk, { close });
}

/** Shared by all sessions, because only one of them can use the screen at a time. */
export const desk = connectDesk();
