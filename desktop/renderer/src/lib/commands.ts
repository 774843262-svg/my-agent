import { ClipboardList, Database, Download, Paperclip, Send, Shield, Shrink, Target, type LucideIcon } from "lucide-react";
import type { MessageKey } from "../i18n/messages";

export type CommandId = "file" | "goal" | "plan" | "feedback" | "compact" | "permission" | "model" | "export";
export interface Command { id: CommandId; group: "add" | "run"; icon: LucideIcon; title: MessageKey; hint?: MessageKey }

/** “+”和输入 / 时的菜单，顺序就是显示的顺序。 */
export const COMMANDS: readonly Command[] = [
  { id: "file", group: "add", icon: Paperclip, title: "cmdFile" },
  { id: "goal", group: "add", icon: Target, title: "cmdGoal", hint: "cmdGoalHint" },
  { id: "plan", group: "add", icon: ClipboardList, title: "cmdPlan", hint: "cmdPlanHint" },
  { id: "feedback", group: "add", icon: Send, title: "cmdFeedback", hint: "cmdFeedbackHint" },
  { id: "compact", group: "run", icon: Shrink, title: "cmdCompact", hint: "cmdCompactHint" },
  { id: "permission", group: "run", icon: Shield, title: "cmdPermission", hint: "cmdPermissionHint" },
  { id: "model", group: "run", icon: Database, title: "cmdModel", hint: "cmdModelHint" },
  { id: "export", group: "run", icon: Download, title: "cmdExport", hint: "cmdExportHint" },
];

/** 把“/goal 写完测试”拆成指令和后面的内容。不是这里能用的指令就返回 undefined。 */
export function parseCommand(text: string, available: readonly CommandId[]): { id: CommandId; rest: string } | undefined {
  const [, word = "", rest = ""] = /^\/([a-z]+)(?:\s+([\s\S]*))?$/.exec(text.trim()) ?? [];
  const id = available.find((item) => item === word);
  return id && { id, rest: rest.trim() };
}
