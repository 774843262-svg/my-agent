import { randomBytes } from "node:crypto";
import {
  appendFileSync, chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, truncateSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { isUtf8 } from "node:buffer";
import { z } from "zod";
import type { SessionEvent } from "../agent/loop.ts";
import type { Message, ToolCall } from "../llm/types.ts";

const idPattern = /^[0-9]{13}-[a-f0-9]{12}$/;
const text = z.string();
const call = z.strictObject({
  id: text, type: z.literal("function"), function: z.strictObject({ name: text, arguments: text }),
});
const meta = { v: z.literal(1), ts: text };
const eventSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...meta, type: z.literal("session_start"), model: text, workspace: text }),
  z.strictObject({ ...meta, type: z.literal("prune"), changes: z.array(z.strictObject({
    index: z.int().nonnegative(), content: text,
  })) }),
  z.strictObject({ ...meta, type: z.literal("compaction"), count: z.int().nonnegative(), content: text }),
  z.strictObject({ ...meta, type: z.literal("user"), content: text }),
  z.strictObject({
    ...meta, type: z.literal("assistant"),
    message: z.strictObject({ role: z.literal("assistant"), content: text.nullable(), reasoning_content: text.optional(), tool_calls: z.array(call).optional() }),
    usage: z.strictObject({ cachedTokens: z.number().optional(), promptTokens: z.number(), completionTokens: z.number(), totalTokens: z.number() }).optional(),
  }),
  z.strictObject({
    ...meta, type: z.literal("tool_call"), id: text, name: text, argsRewritten: z.boolean(),
    decision: z.enum(["allow", "deny", "user_approved", "user_denied"]),
  }),
  z.strictObject({
    ...meta, type: z.literal("tool_result"), id: text, content: text, isError: z.boolean(), ms: z.number(),
  }),
]);

function permissions(path: string, mode: number) {
  try {
    chmodSync(path, mode);
  } catch (error) {
    if (!["ENOTSUP", "ENOSYS", "EPERM", "EINVAL"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  }
}

function line(event: object) {
  return JSON.stringify({ v: 1, ts: new Date().toISOString(), ...event }) + "\n";
}

export function openSession(dataDir: string, workspace: string, model: string, resume?: string) {
  const id = resume ?? Date.now() + "-" + randomBytes(6).toString("hex");
  if (!idPattern.test(id)) throw new Error("会话编号无效");
  const dir = join(dataDir, "sessions");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!lstatSync(dir).isDirectory()) throw new Error("会话目录无效");
  permissions(dir, 0o700);
  const path = join(dir, id + ".jsonl");
  const history: Message[] = [];
  const append = (event: SessionEvent) => appendFileSync(path, line(event));
  if (resume === undefined) {
    writeFileSync(path, line({ type: "session_start", workspace, model }), { flag: "wx", mode: 0o600 });
  } else {
    if (!lstatSync(path).isFile()) throw new Error("会话文件无效");
    restore(path, workspace, history, append);
  }
  permissions(path, 0o600);
  return { id, history, append };
}

function restore(path: string, workspace: string, history: Message[], append: (event: SessionEvent) => void) {
  const bytes = readFileSync(path);
  const corrupt = new Error("会话记录损坏");
  let pending: ToolCall[] = [];
  let started = false;
  let offset = 0;
  while (offset < bytes.length) {
    const newline = bytes.indexOf(10, offset);
    const row = bytes.subarray(offset, newline < 0 ? bytes.length : newline);
    let raw: unknown;
    try {
      if (!isUtf8(row)) throw corrupt;
      raw = JSON.parse(row.toString());
    } catch {
      if (!offset || (newline >= 0 && newline !== bytes.length - 1)) throw corrupt;
      truncateSync(path, offset);
      break;
    }
    const parsed = eventSchema.safeParse(raw);
    if (!parsed.success) throw corrupt;
    const event = parsed.data;
    if (event.type === "session_start") {
      if (offset) throw corrupt;
      if (event.workspace !== workspace) throw new Error("会话工作区不匹配");
    } else if (!offset) {
      throw corrupt;
    } else if (event.type === "tool_call" || event.type === "tool_result") {
      const next = pending[0];
      if (!next || next.id !== event.id) throw corrupt;
      if (event.type === "tool_call") {
        if (started || next.function.name !== event.name) throw corrupt;
        started = true;
      } else {
        if (!started && event.content !== "Interrupted") throw corrupt;
        history.push({ role: "tool", tool_call_id: event.id, content: event.content });
        pending.shift();
        started = false;
      }
    } else {
      if (pending.length) throw corrupt;
      if (event.type === "prune") {
        for (const { index, content } of event.changes) {
          const message = history[index];
          if (message?.role !== "tool") throw corrupt;
          message.content = content;
        }
      } else if (event.type === "compaction") {
        if (event.count > history.length || history[event.count]?.role === "tool") throw corrupt;
        history.splice(0, event.count, { role: "user", content: event.content });
      } else if (event.type === "user") history.push({ role: "user", content: event.content });
      else {
        pending = [...event.message.tool_calls ?? []];
        const { content, reasoning_content } = event.message;
        history.push({ role: "assistant", content, ...(reasoning_content !== undefined && { reasoning_content }),
          ...(pending.length && { tool_calls: [...pending] }) });
      }
    }
    if (newline < 0) {
      appendFileSync(path, "\n");
      break;
    }
    offset = newline + 1;
  }
  if (!bytes.length) throw corrupt;
  for (const { id } of pending) {
    append({ type: "tool_result", id, content: "Interrupted", ms: 0, isError: true });
    history.push({ role: "tool", tool_call_id: id, content: "Interrupted" });
  }
}

export type StoredSessionEvent = z.infer<typeof eventSchema>;

export interface SessionInfo { id: string; workspace: string; title: string; updatedAt: number }

/** Reads events for display only. Unreadable lines are skipped, and nothing is repaired. */
export function readSession(dataDir: string, id: string): StoredSessionEvent[] {
  if (!idPattern.test(id)) throw new Error("会话编号无效");
  const path = join(dataDir, "sessions", id + ".jsonl");
  if (!lstatSync(path).isFile()) throw new Error("会话文件无效");
  return parseLines(readFileSync(path, "utf8"));
}

function parseLines(text: string) {
  return text.split("\n").flatMap(row => {
    try {
      const parsed = eventSchema.safeParse(JSON.parse(row));
      return parsed.success ? [parsed.data] : [];
    } catch {
      return [];
    }
  });
}

/** Lists sessions that have at least one message, newest first. Only the start of each file is read. */
export function listSessions(dataDir: string): SessionInfo[] {
  const dir = join(dataDir, "sessions");
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const head = Buffer.alloc(64 * 1024);
  return names.flatMap(name => {
    const id = name.replace(/\.jsonl$/, "");
    if (!name.endsWith(".jsonl") || !idPattern.test(id)) return [];
    let fd: number | undefined;
    try {
      fd = openSync(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const stat = fstatSync(fd);
      if (!stat.isFile()) return [];
      const [start, ...rest] = parseLines(head.toString("utf8", 0, readSync(fd, head)));
      const first = rest.find(event => event.type === "user");
      if (start?.type !== "session_start" || (!first && stat.size <= head.length)) return [];
      return [{ id, workspace: start.workspace, title: first?.content ?? "", updatedAt: stat.mtimeMs }];
    } catch {
      return [];
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }).sort((a, b) => b.updatedAt - a.updatedAt);
}
