import { chmodSync, closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import type { Kind } from "../redact/detect.ts";

export type Decision = "allow" | "deny" | "user_approved" | "user_denied";
export type Audit = (event:
  | { point: string; type: Kind; count: number; action: "masked" | "restored" | "blocked" }
  | { name: string; decision: Decision }) => void;

export function auditLog(dataDir: string, id: string): Audit {
  if (!/^[\w-]+$/.test(id)) throw Error("审计编号无效");
  const dir = join(dataDir, "audit");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!lstatSync(dir).isDirectory()) throw Error("审计目录无效");
  chmodSync(dir, 0o700);
  const path = join(dir, id + ".jsonl");
  return event => {
    const external = "name" in event && /^mcp__[a-z0-9-]{1,20}(?=__)/.exec(event.name)?.[0];
    const fields = "decision" in event
      ? { point: "beforeToolCall", name: ["shell","read_file","edit_file","search","list_files","ask_user","set_reminder","list_reminders","cancel_reminder","schedule_task","list_tasks","cancel_task","remember","forget","read_document","create_document","create_spreadsheet","create_slides","draw","propose_spec","update_spec","finish_spec","run_code","update_plan","update_goal","exit_plan_mode","delegate","use_skill","browser_open","browser_read","browser_action","list_apps","computer_read","computer_action"].includes(event.name) ? event.name : external || "unknown", decision: event.decision }
      : event;
    const line = Buffer.from(JSON.stringify({ v: 1, ts: new Date().toISOString(), ...fields }) + "\n");
    const fd = openSync(path, constants.O_NOFOLLOW | constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY | constants.O_NONBLOCK, 0o600);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1) throw Error("审计文件无效");
      fchmodSync(fd, 0o600);
      if (writeSync(fd, line) !== line.length) throw Error("审计写入失败");
    } finally {
      closeSync(fd);
    }
  };
}

export interface AuditedMask { ts: string; point: string; type: Kind; count: number; action: "masked" | "restored" | "blocked" }

/** Masking records of one session, for display. Returns nothing when the log is missing. */
export function readMasks(dataDir: string, id: string): AuditedMask[] {
  if (!/^[\w-]+$/.test(id)) throw Error("审计编号无效");
  let text: string;
  try {
    text = readFileSync(join(dataDir, "audit", id + ".jsonl"), "utf8");
  } catch {
    return [];
  }
  return text.split("\n").flatMap(row => {
    try {
      const event = JSON.parse(row) as Partial<AuditedMask>;
      return event.type && event.ts && event.point && event.count && event.action ? [event as AuditedMask] : [];
    } catch {
      return [];
    }
  });
}
