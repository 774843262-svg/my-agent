import { sanitize } from "../cli/sanitize.ts";
import type { Action, Approver } from "../hooks/pipeline.ts";

function diff(prefix: string, text: unknown) {
  return text === "" ? "" : String(text).split("\n").map(line => prefix + " " + line).join("\n");
}

const effects = { send: "可能借这一步把数据带出去", act: "可能借这一步替你操作", keep: "可能借这一步留到以后的会话" };
const kinds = { web: "网页", tool: "外部工具", file: "附件", command: "联网命令", app: "应用" };

function prompt({ name, args, preview, risk, remember, restored, concern }: Action) {
  const lines = ["⚠ agent 想执行：" + name];
  if (concern) lines.push("⚠ 之前读过外来的内容，里面如果藏了指令，" + effects[concern.effect] + "：" + concern.origins.map(({ kind, name }) => kinds[kind] + " " + name).join("、"));
  if ((risk === "external" || risk === "computer") && restored) lines.push("⚠ 含你的真实信息，批准后会交给" + (risk === "external" ? "这个外部工具" : "这个应用"));
  if (preview !== undefined) lines.push(preview);
  else if (name === "shell") {
    if (args.network === true) lines.push("⚠ 需要联网");
    lines.push(String(args.command));
  } else if (name === "edit_file") {
    lines.push((args.old_string === "" ? "新建 " : "修改 ") + String(args.path), diff("-", args.old_string), diff("+", args.new_string));
  } else lines.push(JSON.stringify(args));
  const choices = concern ? "y/n/a（允许，并信任这些来源）" : name === "shell" && args.network !== true ? "y/n/a（本次运行记住相同命令和超时）" : remember && !restored ? "y/n/a（本次运行不再询问同类操作）" : "y/n";
  return sanitize(lines.join("\n") + "\n允许吗？[" + choices + "，拒绝时可附理由：n 理由] ");
}

/**
 * What "do not ask again this run" would cover. Undefined when the action must be confirmed every time,
 * for example because it hands over real personal data.
 */
export function rememberKey({ name, args, remember, restored, concern }: Action) {
  if (concern) return undefined;
  return name === "shell" && args.network !== true ? JSON.stringify([args.command, args.timeout_sec ?? 120]) : restored ? undefined : remember;
}

/** How much runs without asking. Path checks, the sandbox and masking apply in every mode. */
export const accessModes = ["ask", "auto", "full"] as const;
export type Access = typeof accessModes[number];

const inProject = new Set(["edit_file", "create_document", "create_spreadsheet", "create_slides", "draw", "finish_spec", "run_code"]);

/** auto covers what stays inside the project: file edits and offline commands. Other apps are confirmed in every mode. */
export function preapproved(access: Access, { name, risk, args, restored }: Action) {
  if (access === "auto") return inProject.has(name) || name === "shell" && args.network !== true;
  return access === "full" && !restored && risk !== "computer";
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
        if ((key || action.concern) && answer.toLowerCase() === "a") {
          if (key) allowed.add(key);
          return { approved: true, ...(action.concern && { trust: true }) };
        }
        const refusal = /^(?:no?(?:\s+(.+))?)?$/i.exec(answer);
        if (refusal) return { approved: false, ...(refusal[1] && { reason: refusal[1] }) };
        question = "还没有执行，正在等你审批。请输入 " + (key || action.concern ? "y、n 或 a" : "y 或 n") + " > ";
      }
      return { approved: false };
    },
  };
}
