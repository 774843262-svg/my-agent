import type { z } from "zod";
import type { Edit } from "../fs/undo.ts";
import type { FileState } from "../fs/file-state.ts";
import type { ToolSpec } from "../llm/types.ts";

export interface Question {
  question: string;
  options?: string[] | undefined;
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
  risk: "read" | "write" | "exec";
  schema: z.ZodType<A>;
  check?(args: A, ctx: ToolContext): ToolResult | undefined | Promise<ToolResult | undefined>;
  preview?(args: A): string;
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
