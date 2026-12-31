import { BookCheck, ClipboardList, Database, Download, Palette, Paperclip, WandSparkles, Send, Shield, Shrink, Target, type LucideIcon } from "lucide-react";
import type { MessageKey } from "../i18n/messages";

export type CommandId = "file" | "goal" | "plan" | "feedback" | "compact" | "permission" | "model" | "export" | "draw" | "openspec" | "improve";
export interface Command { id: CommandId; group: "add" | "run"; icon: LucideIcon; title: MessageKey; hint?: MessageKey; /** 其实是一个技能：填进输入框，跟着消息发出去。 */ skill?: true }

/** “+”和输入 / 时的菜单，顺序就是显示的顺序。 */
export const COMMANDS: readonly Command[] = [
  { id: "file", group: "add", icon: Paperclip, title: "cmdFile" },
  { id: "goal", group: "add", icon: Target, title: "cmdGoal", hint: "cmdGoalHint" },
  { id: "plan", group: "add", icon: ClipboardList, title: "cmdPlan", hint: "cmdPlanHint" },
  { id: "draw", group: "add", icon: Palette, title: "cmdDraw", hint: "cmdDrawHint", skill: true },
  { id: "openspec", group: "add", icon: BookCheck, title: "cmdSpec", hint: "cmdSpecHint", skill: true },
  { id: "improve", group: "add", icon: WandSparkles, title: "cmdImprove", hint: "cmdImproveHint" },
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
