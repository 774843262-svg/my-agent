import type { Audit } from "../audit/log.ts";
import type { Guard } from "../redact/guard.ts";
import { redaction } from "../redact/hooks.ts";
import type { Message } from "../llm/types.ts";
import type { Args, Tool, ToolResult } from "../tools/types.ts";
import { preapproved } from "../security/approval.ts";
import type { Access } from "../security/approval.ts";
import { originTracker } from "../security/origins.ts";
import type { Concern } from "../security/origins.ts";
import { guardedPath } from "../security/workspace-guard.ts";

export interface Action {
  readonly name: string;
  readonly risk: Tool["risk"];
  readonly args: Readonly<Args>;
  /** The arguments carry real private values to an external tool. */
  readonly restored?: boolean;
  /** What the user should see before approving, when the raw arguments are not clear enough. */
  readonly preview?: string;
  /** The session has read text from elsewhere that could have caused this. Always confirmed. */
  readonly concern?: Concern;
  /** Set when the user may allow this tool for the rest of the run. */
  readonly remember?: string;
}

export type Policy = "allow" | "ask" | "deny";
export interface Approver {
  approve(action: Action, signal: AbortSignal): Promise<{ approved: boolean; reason?: string; /** The origins in the concern are fine from now on. */ trust?: boolean }>;
}

type Handler<T, C> = (value: T, context: C) => T | Promise<T>;

function chain<T, C = void>(
  stop?: (value: T) => boolean,
  combine: (previous: T, next: T) => T = (_, next) => next,
) {
  const handlers: Handler<T, C>[] = [];
  return {
    use(handler: Handler<T, C>) {
      handlers.push(handler);
    },
    async run(value: T, context: C) {
      for (const handler of handlers) {
        value = combine(value, await handler(value, context));
        if (stop?.(value)) break;
      }
      return value;
    },
  };
}

export interface CoreHooks {
  onUserInput: ReturnType<typeof chain<string | null>>;
  beforeModelRequest: ReturnType<typeof chain<Message[] | null>>;
  transformToolArgs: ReturnType<typeof chain<Args, string>>;
  afterToolCall: ReturnType<typeof chain<ToolResult, string>>;
}

export function pipeline(root: string, audit: Audit = () => {}, access: () => Access = () => "ask", guard?: () => Guard, origins = originTracker()) {
  const beforeToolCall = chain<Policy, Action>(
    value => value === "deny",
    (previous, next) => previous === "ask" && next === "allow" ? "ask" : next,
  );
  beforeToolCall.use((decision, { args, risk }) => {
    if (risk === "read" || risk === "write") {
      if (args.path !== undefined && typeof args.path !== "string") return "deny";
      try {
        guardedPath(root, args.path ?? ".", risk === "write");
      } catch {
        return "deny";
      }
    }
    return decision;
  });
  beforeToolCall.use((decision, action) => action.risk === "read" || preapproved(access(), action) ? decision : "ask");
  const privacy = redaction(root, audit, guard);
  const hooks = {
    privacy, origins,
    onUserInput: chain<string | null>(value => value === null),
    beforeModelRequest: chain<Message[] | null>(value => value === null),
    transformToolArgs: chain<Args, string>(),
    beforeToolCall,
    afterToolCall: chain<ToolResult, string>(),
  };
  privacy.register(hooks);
  return hooks;
}

export type Hooks = ReturnType<typeof pipeline>;
