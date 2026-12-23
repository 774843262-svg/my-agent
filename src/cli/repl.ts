import { createInterface } from "node:readline/promises";
import { runTurn } from "../agent/loop.ts";
import type { Agent, Outcome } from "../agent/loop.ts";
import { terminalApprover } from "../security/approval.ts";
import type { ToolCall } from "../llm/types.ts";
import { display, labels, renderer } from "./render.ts";
import { budget, compact, contextSize } from "../context/compact.ts";
import { undoHistory } from "../agent/undo.ts";
import type { Edit } from "../fs/undo.ts";
import type { Kind } from "../redact/detect.ts";
import { formatLocal } from "../reminders/schedule.ts";
import { startReminders } from "../reminders/scheduler.ts";
import type { Notice } from "../reminders/scheduler.ts";
import type { Server } from "../mcp/connect.ts";
import type { MemoryStore } from "../memory/store.ts";
import type { ReminderStore } from "../reminders/store.ts";
import { repeatNames } from "../tools/reminders.ts";

const help = "/help 帮助，/undo 撤销，/reminders 查看提醒，/memory 查看记忆，/forget 编号 删除记忆，/mcp 查看外部工具，/compact 压缩，/技能名 使用技能（如 /word-report），/think on|off 思考模式，/exit 退出。执行时按 Esc 或 Ctrl+C 取消，连按两次 Ctrl+C 退出。";

function show(text: string) {
  console.log(display(text));
}

// What the call is about, on one line: the command, path or pattern.
function describe({ function: { name, arguments: raw } }: ToolCall) {
  let subject = "";
  try {
    const args = JSON.parse(raw) as Record<string, unknown>;
    subject = String(args.command ?? args.pattern ?? args.path ?? args.text ?? "").split("\n")[0] ?? "";
  } catch {
    // Malformed arguments are reported by the tool result.
  }
  return name + (subject ? " " + subject.slice(0, 100) : "");
}

function summary(result: Outcome, agent: Agent, edits: Edit[]) {
  const messages = {
    aborted: "已取消", stuck: "工具重复执行无进展，已停止", limit: "已达 100 步上限", rejected: "请求被拒绝",
    error: "模型请求失败（" + result.error + "）" + (result.detail ? "：" + result.detail : ""), done: "", length: "",
  };
  if (messages[result.status]) show(messages[result.status]);
  if (result.status === "aborted" && edits.length) {
    show("已修改 " + new Set(edits.map(e => e.path)).size + " 个文件，输入 /undo 可撤销");
  }
  const percent = Math.round(contextSize(agent) * 100 / budget(agent));
  show(`本轮用量：${result.tokens} 词元（缓存命中 ${agent.cachedTokens ?? 0}）· 上下文 ${percent}%`);
}

export async function repl(base: Omit<Agent, "events" | "approver">, workspaceRoot: string,
  reminders?: { store: ReminderStore; notify(notice: Notice): void }, memory?: MemoryStore, servers: Server[] = [], skills: string[] = []) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const lines = process.stdin.isTTY ? undefined : rl[Symbol.asyncIterator]();
  const fileState = new Map<string, string>();
  const undo = undoHistory();
  let writing = false;
  const output = renderer(text => {
    process.stdout.write(text);
    writing = !text.endsWith("\n");
  });
  function end() {
    output.end();
    if (writing) console.log();
    writing = false;
  }
  // Lines typed while the agent works become the next inputs. They never answer an approval.
  const typed: string[] = [];
  if (!lines) rl.on("line", line => typed.push(line));
  let waiting = 0;
  // Remembers that a question is open, so a reminder can redraw it.
  async function request(prompt: string, signal: AbortSignal) {
    waiting++;
    try {
      return await rl.question(prompt, { signal });
    } finally {
      waiting--;
    }
  }
  const agent: Agent = {
    ...base, undo,
    approver: terminalApprover(request),
    events: {
      reply: show, reply_delta: output.push, replyEnd: end,
      thinking: () => show("思考中…"),
      restart() { end(); show("（连接中断，重新生成）"); },
      compacted: ({ before, after }) => show(`上下文：${before} → ${after} 词元`),
      async ask({ question, options }, signal) {
        if (lines) return undefined;
        show(question);
        options?.forEach((option, i) => show((i + 1) + ". " + option));
        const answer = await request(options ? "请输入编号或回答 > " : "回答 > ", signal);
        return /^[1-4]$/.test(answer.trim()) ? options?.[Number(answer) - 1] ?? answer : answer;
      },
      masked: counts => show("已遮住：" + Object.entries(counts).map(([type, n]) =>
        labels[type as Kind] + " " + n + " 处").join("，")),
      length: () => show("模型输出达到长度限制，内容可能不完整。"),
      tool(call, result) {
        if (!result) show("→ " + describe(call));
        else if (result.isError) show("✗ " + result.content.split("\n").slice(0, 2).join(" "));
        else show("✓ 完成");
      },
    },
  };
  let current: AbortController | undefined;
  let last = 0;
  const exit = new AbortController();
  function interrupt() {
    const now = Date.now();
    if (!current || now - last <= 1500) {
      exit.abort();
      rl.close();
    }
    last = now;
    current?.abort();
  }
  let paste = false;
  function keypress(_: string, key?: { name?: string; sequence?: string }) {
    if (key?.name === "paste-start") paste = true;
    if (key?.name === "paste-end") paste = false;
    if (!paste && key?.name === "escape" && key.sequence === "\x1b") current?.abort();
  }
  if (!lines) {
    process.stdout.write("\x1b[?2004h");
    process.stdin.on("keypress", keypress);
  }
  rl.on("SIGINT", interrupt);
  process.on("SIGINT", interrupt);
  if (!lines) rl.once("close", () => {
    exit.abort();
    current?.abort();
  });
  function announce(text: string) {
    end();
    if (waiting && !lines) process.stdout.write("\r\x1b[2K");
    show(text);
    if (waiting && !lines) rl.prompt(true);
  }
  const stopReminders = reminders && startReminders(reminders.store, notice => {
    announce("🔔 " + notice.title + "：" + notice.text);
    reminders.notify(notice);
  }, announce);
  try {
    while (!exit.signal.aborted) {
      const line: string | undefined = lines
        ? (await lines.next()).value
        : typed.shift() ?? await request("你 > ", exit.signal).catch(() => undefined);
      if (line === undefined || line.trim() === "/exit") break;
      if (!line.trim()) continue;
      if (line.trim() === "/help") {
        show(help);
        continue;
      }
      const command = line.trim();
      const forget = /^\/forget ([up]\d+)$/.exec(command)?.[1];
      if (memory && (command === "/memory" || forget)) {
        try {
          if (forget) show(memory.remove(forget) ? "已忘记 " + forget : "没有这条记忆");
          else {
            const items = memory.all();
            show(items.map(m => `[${m.id}] ${m.text}`).join("\n") || "还没有记忆");
            show("可直接修改：\n" + memory.paths.user + "\n" + memory.paths.project);
          }
        } catch (error) {
          show("记忆不可用：" + (error as Error).message);
        }
        continue;
      }
      if (command === "/mcp") {
        const access = { none: "看不到工作区", read: "只读工作区", write: "可改工作区" };
        for (const { name, config, tools, skipped, error } of servers) {
          show(name + "（" + ("url" in config ? "远程服务" : (config.network ? "可联网" : "不能联网") + "，" + access[config.workspace]) + "）"
            + (error ? "连接失败：" + error : "：" + tools.map(t => t.name.split("__").slice(2).join("__")).join("，")));
          if (skipped.length) show("已跳过（名称或定义不合要求）：" + skipped.join("，"));
        }
        if (!servers.length) show("还没有外部工具，在数据目录的 mcp.json 里添加");
        continue;
      }
      if (command === "/reminders") {
        try {
          const items = reminders?.store.list() ?? [];
          show(items.map(({ text, at, repeat }) => formatLocal(at, "zh-CN") + (repeat ? "（" + repeatNames[repeat] + "）" : "") + " " + text).join("\n") || "没有提醒");
        } catch (error) {
          show(String((error as Error).message));
        }
        continue;
      }
      if (command === "/undo") {
        const results = undo.revert(agent, { workspaceRoot, fileState });
        if (!results.length) show("没有可撤销的编辑");
        for (const { path, ok } of results) {
          show((ok ? "已撤销 " : "已跳过，文件已变化或不可访问 ") + path);
        }
        continue;
      }
      if (/^\/think (on|off)$/.test(command)) {
        agent.thinking = command.endsWith("on") ? "enabled" : "disabled";
        show(agent.thinking === "enabled" ? "已开启思考模式" : "已关闭思考模式");
        continue;
      }
      if (command.startsWith("/") && command !== "/compact" && !skills.includes(command.slice(1).split(/\s/)[0]!)) {
        show("未知命令，输入 /help 查看帮助");
        continue;
      }
      current = new AbortController();
      const edits: Edit[] = [];
      if (command === "/compact") {
        try {
          const usage = await compact(agent, current.signal, true);
          agent.cachedTokens = usage?.cachedTokens ?? 0;
          summary({ status: "done", tokens: usage?.totalTokens ?? 0 }, agent, edits);
        } catch {
          show(current.signal.aborted ? "已取消" : "压缩失败");
        }
      } else {
        const result = await runTurn(agent, line, { signal: current.signal, workspaceRoot, fileState, edits });
        summary(result, agent, edits);
      }
      current = undefined;
    }
  } finally {
    stopReminders?.();
    rl.close();
    process.off("SIGINT", interrupt);
    if (!lines) {
      process.stdin.off("keypress", keypress);
      process.stdout.write("\x1b[?2004l");
    }
  }
}
