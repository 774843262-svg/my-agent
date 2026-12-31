import { isDeepStrictEqual } from "node:util";
import type { Decision } from "../audit/log.ts";
import type { ToolCall } from "../llm/types.ts";
import { originKey } from "../security/origins.ts";
import { AuditFailure } from "../redact/hooks.ts";
import { Refusal } from "../redact/vault.ts";
import { failure } from "../tools/types.ts";
import type { ToolContext, ToolResult } from "../tools/types.ts";
import type { Agent } from "./loop.ts";

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) freeze(item);
  }
  return value;
}

export async function invoke(agent: Agent, call: ToolCall, ctx: ToolContext, truncated: boolean) {
  const { hooks, registry, approver, store } = agent;
  const { id, function: { name, arguments: raw } } = call;
  let argsRewritten = false;
  let recorded = false;
  function record(decision: Decision) {
    hooks.privacy.record({ name, decision });
    store.append({ type: "tool_call", id, name, argsRewritten, decision });
    recorded = true;
  }
  async function execute(): Promise<ToolResult> {
    ctx.signal.throwIfAborted();
    if (truncated) return failure("Your output was cut off. No tool ran. Try a shorter call.");
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      return failure("Invalid JSON");
    }
    const tool = registry.get(name);
    if (!tool) return failure("Unknown tool");
    const parsed = tool.schema.safeParse(input);
    if (!parsed.success) {
      // Zod names the field and the expected type, never the value.
      return failure("Invalid arguments. " + parsed.error.issues.slice(0, 5).map(i => (i.path.join(".") || "input") + ": " + i.message).join("; "));
    }
    const transformed = await hooks.transformToolArgs.run(structuredClone(parsed.data), name);
    argsRewritten = !isDeepStrictEqual(parsed.data, transformed);
    const checked = tool.schema.safeParse(transformed);
    if (!checked.success) return failure("Invalid transformed arguments");
    const args = freeze(structuredClone(checked.data));
    const leaves = tool.risk === "external" || tool.risk === "computer";
    const action = { name, risk: tool.risk, args, ...(leaves && argsRewritten && { restored: true }) };
    const policy = await hooks.beforeToolCall.run("allow", action);
    ctx.signal.throwIfAborted();
    if (policy !== "deny") {
      const invalid = await tool.check?.(args, ctx);
      ctx.signal.throwIfAborted();
      if (invalid) return invalid;
    }
    const page = name === "browser_action" ? tool.remember?.(args)?.replace(/^browser:/, "") : undefined;
    const concern = policy === "deny" ? undefined : hooks.origins.concern(name, args, page);
    if (policy === "ask" || concern) {
      const preview = tool.preview?.(args);
      const remember = tool.remember ? tool.remember(args) : tool.risk === "external" ? name : undefined;
      const answer = await approver.approve({ ...action, ...(preview !== undefined && { preview }), ...(concern && { concern }),
        // Restored private values are confirmed every time.
        ...(remember && !(leaves && argsRewritten) && { remember }) }, ctx.signal);
      ctx.signal.throwIfAborted();
      record(answer.approved ? "user_approved" : "user_denied");
      if (answer.approved && answer.trust && concern) hooks.origins.trust(concern.origins.map(originKey));
      if (!answer.approved) return failure("Denied by user" + (answer.reason ? ": " + answer.reason : ""));
    } else if (policy === "allow") {
      record("allow");
    } else {
      return failure("Denied by policy: path is outside the workspace or protected");
    }
    const result = await tool.execute(args, ctx);
    hooks.origins.saw(name, args, result);
    return result;
  }

  let result: ToolResult;
  try {
    result = await execute();
  } catch (error) {
    if (error instanceof AuditFailure) throw error;
    result = failure(error instanceof Refusal ? error.message : "Tool or hook failed");
  }
  if (!recorded) record("deny");
  if (ctx.signal.aborted) result = failure("Cancelled by user");
  try {
    return await hooks.afterToolCall.run(result, name);
  } catch (error) {
    if (error instanceof AuditFailure) throw error;
    return failure("[tool result withheld: hook failed]");
  }
}
