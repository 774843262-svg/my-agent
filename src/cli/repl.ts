import { createInterface } from "node:readline/promises";
import { runTurn } from "../agent/loop.ts";
import type { Agent, Outcome } from "../agent/loop.ts";
import { terminalApprover } from "../security/approval.ts";
import type { ToolCall } from "../llm/types.ts";
import { token } from "../redact/vault.ts";
import type { Kind } from "../redact/detect.ts";
import { sanitize } from "./sanitize.ts";

const labels = { phone: "手机号", id_card: "身份证号", bank_card: "银行卡", email: "邮箱", api_key: "密钥" };
const help = "/help 查看帮助，/exit 退出。执行时按 Ctrl+C 取消，连按两次退出。";

function show(text: string) {
  console.log(sanitize(text));
}

// What the call is about, on one line: the command, path or pattern.
function describe({ function: { name, arguments: raw } }: ToolCall) {
  let subject = "";
  try {
    const args = JSON.parse(raw) as Record<string, unknown>;
    subject = String(args.command ?? args.pattern ?? args.path ?? "").split("\n")[0] ?? "";
  } catch {
    // Malformed arguments are reported by the tool result.
  }
  return name + (subject ? " " + subject.slice(0, 100) : "");
}

function summary(result: Outcome) {
  const messages = {
    aborted: "已取消", limit: "已达 30 步上限", rejected: "请求被拒绝",
    error: "模型请求失败（" + result.error + "）" + (result.detail ? "：" + result.detail : ""), done: "", length: "",
  };
  if (messages[result.status]) show(messages[result.status]);
  show("本轮用量：" + result.tokens + " 词元");
}

export async function repl(base: Omit<Agent, "events" | "approver">, workspaceRoot: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const lines = process.stdin.isTTY ? undefined : rl[Symbol.asyncIterator]();
  const fileState = new Map<string, string>();
  const agent: Agent = {
    ...base,
    approver: terminalApprover((prompt, signal) => rl.question(prompt, { signal })),
    events: {
      reply: text => show(text.replace(token, (_, type: Kind, n: string) => "〔" + labels[type] + " " + n + "〕")),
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
  rl.on("SIGINT", interrupt);
  process.on("SIGINT", interrupt);
  if (!lines) rl.once("close", () => {
    exit.abort();
    current?.abort();
  });
  try {
    while (!exit.signal.aborted) {
      const line: string | undefined = lines
        ? (await lines.next()).value
        : await rl.question("你 > ", { signal: exit.signal }).catch(() => undefined);
      if (line === undefined || line.trim() === "/exit") break;
      if (!line.trim()) continue;
      if (line.trim() === "/help") {
        show(help);
        continue;
      }
      current = new AbortController();
      summary(await runTurn(agent, line, { signal: current.signal, workspaceRoot, fileState }));
      current = undefined;
    }
  } finally {
    rl.close();
    process.off("SIGINT", interrupt);
  }
}
