import type { MessageKey } from "../i18n/messages";
import type { ToolCall } from "./timeline";

export interface Summary {
  key: MessageKey;
  args: (string | number)[];
  code: number[];
  clause?: { key: MessageKey; args: (string | number)[] };
}

function text(args: Record<string, unknown>, key: string, fallback: string): string {
  const value = args[key];
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

// 搜索结果每行是 路径:行号: 内容，数一下就知道找到几处。
export function countMatches(content: string): number {
  return content.split("\n").filter((line) => /^\S+:\d+:/.test(line)).length;
}

function shellClause(content: string, isError: boolean): { key: MessageKey; args: (string | number)[] } {
  const failed = /Tests\s+(\d+)\s+failed/i.exec(content) ?? /(\d+)\s+failed/i.exec(content);
  const failedCount = failed?.[1];
  if (failedCount !== undefined) return { key: "shellFailed", args: [Number(failedCount)] };
  if (isError) return { key: "shellError", args: [] };
  if (/\d+\s+passed/i.test(content)) return { key: "shellPassed", args: [] };
  return { key: "shellDone", args: [] };
}

export function summarize(call: ToolCall): Summary {
  const path = text(call.args, "path", call.name);
  const pattern = text(call.args, "pattern", call.name);
  const command = text(call.args, "command", call.name);
  const finished = call.finished;

  switch (call.name) {
    case "read_file":
      return { key: "toolRead", args: [path], code: [0] };
    case "search":
      return finished
        ? { key: "toolSearch", args: [pattern, countMatches(finished.content)], code: [0] }
        : { key: "toolSearchRunning", args: [pattern], code: [0] };
    case "edit_file":
      return { key: "toolEdit", args: [path], code: [0] };
    case "shell":
      return finished
        ? { key: "toolShell", args: [command], code: [0], clause: shellClause(finished.content, finished.isError) }
        : { key: "toolShellRunning", args: [command], code: [0] };
    case "list_files":
      return { key: "toolList", args: [text(call.args, "path", ".")], code: [0] };
    case "ask_user":
      return { key: "toolAsk", args: [text(call.args, "question", "")], code: [] };
    case "read_document":
      return { key: "toolRead", args: [path], code: [0] };
    case "create_document":
    case "create_spreadsheet":
    case "create_slides":
      return { key: "toolCreate", args: [path], code: [0] };
    case "run_code":
      return { key: "toolCode", args: [call.args.language === "javascript" ? "JavaScript" : "Python"], code: [] };
    case "use_skill":
      return { key: "toolSkill", args: [text(call.args, "name", "")], code: [0] };
    case "browser_open": {
      const url = text(call.args, "url", "");
      return { key: "toolBrowse", args: [URL.canParse(url) ? new URL(url).host : url], code: [] };
    }
    case "browser_read":
      return { key: "toolPage", args: [], code: [] };
    case "browser_action":
      return { key: "toolPageAct", args: [text(call.args, "action", "")], code: [0] };
    case "list_apps":
      return { key: "toolApps", args: [], code: [] };
    case "computer_read":
      return { key: "toolLook", args: [text(call.args, "app", "")], code: [] };
    case "computer_action":
      return { key: "toolOperate", args: [text(call.args, "app", ""), text(call.args, "action", "")], code: [1] };
    case "set_reminder":
      return { key: "toolRemind", args: [text(call.args, "text", "")], code: [] };
    case "schedule_task":
      return { key: "toolSchedule", args: [text(call.args, "title", "")], code: [] };
    case "cancel_reminder":
      return { key: "toolCancelRemind", args: [], code: [] };
    case "list_reminders":
      return { key: "toolListRemind", args: [], code: [] };
    case "cancel_task":
      return { key: "toolCancelTask", args: [], code: [] };
    case "list_tasks":
      return { key: "toolListTasks", args: [], code: [] };
    case "forget":
      return { key: "toolForget", args: [], code: [] };
    case "exit_plan_mode":
      return { key: "toolPlanReview", args: [], code: [] };
    case "update_goal":
      return { key: call.args.status === "complete" ? "toolGoalDone" : "toolGoalBlocked", args: [], code: [] };
    case "draw":
      return { key: "toolDraw", args: [path], code: [0] };
    case "propose_spec":
      return { key: "toolSpecPropose", args: [text(call.args, "change", "")], code: [0] };
    case "update_spec":
      return { key: "toolSpecUpdate", args: [text(call.args, "change", "")], code: [0] };
    case "finish_spec":
      return { key: "toolSpecFinish", args: [text(call.args, "change", "")], code: [0] };
    case "delegate":
      return { key: "toolDelegate", args: [], code: [] };
    case "remember":
      return { key: "toolRemember", args: [text(call.args, "text", "")], code: [] };
    default: {
      const [, server, tool] = /^mcp__(.+?)__(.+)$/.exec(call.name) ?? [];
      return server && tool ? { key: "toolExternal", args: [server, tool], code: [0, 1] } : { key: "toolUnknown", args: [call.name], code: [0] };
    }
  }
}
