import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { LLMError } from "./types.ts";
import type { ChatResponse, LLMClient, LLMErrorCode } from "./types.ts";

export interface OpenAICompatOptions {
  baseURL: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
  maxRetries?: number;
  /** DeepSeek turns thinking on by default; with tools it then requires reasoning_content to be sent back. */
  thinking?: "enabled" | "disabled";
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  random?: () => number;
}

const choiceSchema = z.object({
  message: z.object({
    role: z.literal("assistant").optional(),
    content: z.string().nullable(),
    tool_calls: z.array(z.object({
      id: z.string(),
      type: z.literal("function"),
      function: z.object({ name: z.string(), arguments: z.string() }),
    })).optional(),
  }),
  finish_reason: z.string(),
});

const responseSchema = z.object({
  choices: z.tuple([choiceSchema]).rest(z.unknown()),
  usage: z.object({
    prompt_tokens: z.number(),
    completion_tokens: z.number(),
    total_tokens: z.number(),
  }).optional(),
});

function parseResponse(text: string): ChatResponse | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const result = responseSchema.safeParse(json);
  if (!result.success) return undefined;

  const { choices: [choice], usage } = result.data;
  const { content, tool_calls } = choice.message;
  const response: ChatResponse = {
    message: { role: "assistant", content },
    finishReason: choice.finish_reason,
  };
  if (tool_calls) response.message.tool_calls = tool_calls;
  if (usage) {
    response.usage = {
      promptTokens: usage.prompt_tokens,
      completionTokens: usage.completion_tokens,
      totalTokens: usage.total_tokens,
    };
  }
  return response;
}

function httpCode(status: number): LLMErrorCode {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if ([500, 502, 503, 504].includes(status)) return "server";
  if (status >= 400 && status < 500) return "bad_request";
  return "invalid_response";
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const ms = /^\d+(?:\.\d+)?$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  if (Number.isNaN(ms)) return undefined;
  return Math.min(60_000, Math.max(0, ms));
}

function aborted(): LLMError {
  return new LLMError("aborted", "Request aborted by caller.");
}

export function createOpenAICompatClient(opts: OpenAICompatOptions): LLMClient {
  const {
    baseURL, apiKey, model, timeoutMs = 120_000, maxRetries = 3, thinking,
    fetch = globalThis.fetch, random = Math.random,
    sleep = (ms, signal) => delay(ms, undefined, { signal }),
  } = opts;
  const url = baseURL.replace(/\/+$/, "") + "/chat/completions";

  return {
    async chat({ messages, tools, signal }) {
      if (signal.aborted) throw aborted();
      const body = JSON.stringify({
        model, messages, stream: false,
        ...(thinking ? { thinking: { type: thinking } } : {}),
        ...(tools?.length ? { tools } : {}),
      });

      for (let attempt = 0; ; attempt++) {
        const timeout = AbortSignal.timeout(timeoutMs);
        const combined = AbortSignal.any([signal, timeout]);
        let response: Response | undefined;
        let text: string | undefined;
        try {
          response = await fetch(url, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body,
            signal: combined,
          });
          text = await response.text();
        } catch {
          // Transport errors and abort reasons can contain credentials.
        }

        if (signal.aborted) throw aborted();
        let error: LLMError;
        if (!response || text === undefined) {
          // Only a failed transfer can be a timeout; a body that arrived in time is judged on its content.
          error = timeout.aborted
            ? new LLMError("timeout", `Request timed out after ${timeoutMs} ms.`)
            : new LLMError("network", "Failed to fetch the model response.");
        } else {
          if (response.ok) {
            const parsed = parseResponse(text);
            if (parsed) return parsed;
          }
          const code = httpCode(response.status);
          const excerpt = code === "auth" ? "denied" : text.replaceAll(apiKey, "[REDACTED]").slice(0, 300);
          error = new LLMError(code, `HTTP ${response.status}: ${excerpt}`, response.status);
        }

        if (!error.retryable || attempt >= maxRetries) throw error;
        const wait = retryAfterMs(response?.headers.get("Retry-After") ?? null)
          ?? 1000 * 2 ** attempt * (0.5 + random());
        try {
          await sleep(wait, signal);
        } catch {
          if (signal.aborted) throw aborted();
          throw new LLMError("network", "Retry delay failed.");
        }
        if (signal.aborted) throw aborted();
      }
    },
  };
}
