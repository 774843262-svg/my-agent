import type { Lang } from "../i18n/messages";
import type { RedactionItem } from "./redact";
import type { AgentEvent, ApprovalAction, HookPoint, OutcomeStatus } from "./types";

export interface ApprovalInput {
  name: string;
  args: Record<string, unknown>;
  action: ApprovalAction;
  result: string;
  ms: number;
  isError?: boolean;
}

export interface ApprovalResult { approved: boolean; reason?: string }

// 一个故事 = 一串带分支的事件。实时播放和生成历史会话共用同一份故事代码：
// 实时播放会真的停下来等审批，历史会话用录制器按预设决定一次走完。
export interface StoryContext {
  turnId: string;
  lang: Lang;
  recorded: boolean;
  attempt: number;
  cancelled(): boolean;
  emit(event: AgentEvent): void;
  wait(ms: number): Promise<void>;
  tool(name: string, args: Record<string, unknown>, result: string, opts?: { ms?: number; isError?: boolean }): Promise<void>;
  approval(input: ApprovalInput): Promise<ApprovalResult | null>;
  blocked(name: string, args: Record<string, unknown>, reason: string, items?: RedactionItem[]): void;
  redact(at: HookPoint, items: RedactionItem[]): void;
  say(zh: string, en: string): void;
  pick(zh: string, en: string): string;
  finish(status: OutcomeStatus, tokens: number, error?: string): void;
}

export type StoryFn = (ctx: StoryContext) => Promise<void>;

export interface RecorderOptions {
  turnId: string;
  lang: Lang;
  attempt?: number;
  decisions?: ApprovalResult[];
  emit: (event: AgentEvent) => void;
}

export function createRecorder(opts: RecorderOptions): StoryContext {
  const { turnId, lang, emit } = opts;
  const decisions = [...(opts.decisions ?? [])];
  let callSeq = 0;
  const nextCallId = () => `r-${++callSeq}`;

  return {
    turnId,
    lang,
    recorded: true,
    attempt: opts.attempt ?? 1,
    cancelled: () => false,
    emit,
    wait: async () => {},
    pick: (zh, en) => (lang === "zh" ? zh : en),
    say: (zh, en) => emit({ type: "reply", turnId, content: lang === "zh" ? zh : en }),
    redact: (at, items) => emit({ type: "redacted", turnId, at, items }),
    finish: (status, tokens, error) => {
      emit({ type: "turn_finished", turnId, status, tokens, ...(error !== undefined ? { error } : {}) });
    },
    tool: async (name, args, result, toolOpts) => {
      const callId = nextCallId();
      emit({ type: "tool_started", turnId, callId, name, args });
      emit({
        type: "tool_finished", turnId, callId, content: result,
        isError: toolOpts?.isError ?? false, ms: toolOpts?.ms ?? 120,
      });
    },
    approval: async (input) => {
      const callId = nextCallId();
      const decision = decisions.shift() ?? { approved: true };
      emit({ type: "tool_started", turnId, callId, name: input.name, args: input.args });
      emit({ type: "approval_requested", turnId, callId, action: input.action });
      emit({
        type: "tool_decided", turnId, callId,
        decision: decision.approved ? "user_approved" : "user_denied",
        ...(decision.reason !== undefined ? { reason: decision.reason } : {}),
      });
      if (decision.approved) {
        emit({ type: "tool_finished", turnId, callId, content: input.result, isError: input.isError ?? false, ms: input.ms });
      }
      return decision;
    },
    blocked: (name, args, reason, items) => {
      const callId = nextCallId();
      if (items && items.length > 0) emit({ type: "redacted", turnId, at: "tool_args", action: "blocked", items });
      emit({ type: "tool_started", turnId, callId, name, args });
      emit({ type: "tool_decided", turnId, callId, decision: "deny", reason });
    },
  };
}
