import { sanitize } from "../cli/sanitize.ts";
import type { Action, Approver } from "../hooks/pipeline.ts";

function diff(prefix: string, text: unknown) {
  return text === "" ? "" : String(text).split("\n").map(line => prefix + " " + line).join("\n");
}

function prompt({ name, args, preview, risk, remember }: Action) {
  const lines = ["⚠ agent 想执行：" + name];
  if (risk === "external" && !remember) lines.push("⚠ 含你的真实信息，批准后会交给这个外部工具");
  if (preview !== undefined) lines.push(preview);
  else if (name === "shell") {
    if (args.network === true) lines.push("⚠ 需要联网");
    lines.push(String(args.command));
  } else if (name === "edit_file") {
    lines.push((args.old_string === "" ? "新建 " : "修改 ") + String(args.path), diff("-", args.old_string), diff("+", args.new_string));
  } else lines.push(JSON.stringify(args));
  const choices = name === "shell" && args.network !== true ? "y/n/a（本次运行记住相同命令和超时）" : remember ? "y/n/a（本次运行不再询问这个工具）" : "y/n";
  return sanitize(lines.join("\n") + "\n允许吗？[" + choices + "，拒绝时可附理由：n 理由] ");
}

/** What "do not ask again this run" would cover. Undefined when the action must be confirmed every time. */
export function rememberKey({ name, args, remember }: Action) {
  return name === "shell" && args.network !== true ? JSON.stringify([args.command, args.timeout_sec ?? 120]) : remember;
}

/** How much runs without asking. Path checks, the sandbox and masking apply in every mode. */
export const accessModes = ["ask", "auto", "full"] as const;
export type Access = typeof accessModes[number];

/** auto covers what stays inside the project: file edits and offline commands. */
export function preapproved(access: Access, { name, args, restored }: Action) {
  if (access === "auto") return name === "edit_file" || name === "shell" && args.network !== true;
  return access === "full" && !restored;
}

type Ask = (prompt: string, signal: AbortSignal) => Promise<string>;

export function terminalApprover(ask: Ask, tty = !!process.stdin.isTTY): Approver {
  const allowed = new Set<string>();
  return {
    async approve(action, signal) {
      if (!tty || signal.aborted) return { approved: false };
      const key = rememberKey(action);
      if (key && allowed.has(key)) return { approved: true };
      let question = prompt(action);
      // Anything unclear is asked again, and never counts as a yes.
      for (let attempt = 0; attempt < 3; attempt++) {
        const answer = (await new Promise<string>(resolve => {
          const cancel = () => resolve("");
          signal.addEventListener("abort", cancel, { once: true });
          ask(question, signal).then(resolve, cancel).finally(() => signal.removeEventListener("abort", cancel));
        })).trim();
        if (signal.aborted) return { approved: false };
        if (/^(y|yes)$/i.test(answer)) return { approved: true };
        if (key && answer.toLowerCase() === "a") {
          allowed.add(key);
          return { approved: true };
        }
        const refusal = /^(?:no?(?:\s+(.+))?)?$/i.exec(answer);
        if (refusal) return { approved: false, ...(refusal[1] && { reason: refusal[1] }) };
        question = "还没有执行，正在等你审批。请输入 " + (key ? "y、n 或 a" : "y 或 n") + " > ";
      }
      return { approved: false };
    },
  };
}
