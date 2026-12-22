import { z } from "zod";
import type { ChatResponse } from "./types.ts";

export const usageSchema = z.object({
  prompt_cache_hit_tokens: z.number().optional(),
  prompt_tokens: z.number(),
  completion_tokens: z.number(),
  total_tokens: z.number(),
});

const choiceSchema = z.object({
  message: z.object({
    role: z.literal("assistant").optional(),
    reasoning_content: z.string().nullish(),
    content: z.string().nullable(),
    tool_calls: z.array(z.object({
      id: z.string().min(1),
      type: z.literal("function"),
      function: z.object({ name: z.string().min(1), arguments: z.string() }),
    })).optional(),
  }),
  finish_reason: z.string().min(1),
});

const responseSchema = z.object({
  choices: z.tuple([choiceSchema]).rest(z.unknown()),
  usage: usageSchema.optional(),
});

export function parseResponse(json: unknown): ChatResponse | undefined {
  const result = responseSchema.safeParse(json);
  if (!result.success) return undefined;

  const { choices: [choice], usage } = result.data;
  const { content, tool_calls } = choice.message;
  const response: ChatResponse = {
    message: { role: "assistant", content },
    finishReason: choice.finish_reason,
  };
  if (choice.message.reasoning_content != null) response.message.reasoning_content = choice.message.reasoning_content;
  if (tool_calls) response.message.tool_calls = tool_calls;
  if (usage) {
    response.usage = {
      ...(usage.prompt_cache_hit_tokens !== undefined && { cachedTokens: usage.prompt_cache_hit_tokens }),
      promptTokens: usage.prompt_tokens,
      completionTokens: usage.completion_tokens,
      totalTokens: usage.total_tokens,
    };
  }
  return response;
}
