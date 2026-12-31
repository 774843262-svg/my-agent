import type { z } from "zod";
import type { Edit } from "../fs/undo.ts";
import type { FileState } from "../fs/file-state.ts";
import type { ToolSpec } from "../llm/types.ts";

export interface Question {
  question: string;
  options?: string[] | undefined;
  /** Markdown to review. The answer is APPROVE_PLAN, or what should change. */
  plan?: string;
  /** The files of a proposed change. plan is then its name. */
  pages?: { path: string; text: string }[];
}

export interface ToolContext {
  edits?: Edit[];
  ask?(question: Question, signal: AbortSignal): Promise<string | undefined>;
  workspaceRoot: string;
  fileState: FileState;
  signal: AbortSignal;
}

export interface ToolResult {
  content: string;
  isError?: boolean;
}

export function failure(content: string): ToolResult {
  return { content, isError: true };
}

export type Args = Record<string, unknown>;
export interface Tool<A extends Args = Args> {
  name: string;
  description: string;
  /**
   * "external" tools belong to MCP servers. They always ask, and the sandbox limits their files.
   * "computer" tools reach other apps, where neither the sandbox nor undo applies.
   */
  risk: "read" | "write" | "exec" | "external" | "computer";
  schema: z.ZodType<A>;
  /** JSON Schema shown to the model instead of one derived from `schema`. */
  parameters?: Record<string, unknown>;
  check?(args: A, ctx: ToolContext): ToolResult | undefined | Promise<ToolResult | undefined>;
  preview?(args: A): string;
  /** What "do not ask again this run" would cover. */
  remember?(args: A): string | undefined;
  execute(args: A, ctx: ToolContext): Promise<ToolResult>;
}

export interface Registry {
  specs: ToolSpec[];
  get(name: string): Tool | undefined;
}

export function defineTool<A extends Args>(tool: Tool<A>): Tool<A> {
  return {
    ...tool,
    async execute(args, ctx) {
      try {
        ctx.signal.throwIfAborted();
        return await tool.execute(args, ctx);
      } catch (error) {
        return failure(ctx.signal.aborted ? "Cancelled by user" : "Tool failed");
      }
    },
  };
}
