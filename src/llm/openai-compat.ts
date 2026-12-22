import { setTimeout as delay } from "node:timers/promises";
import { assemble, bytes } from "./sse.ts";
import { parseResponse } from "./response.ts";
import type { Effort } from "./models.ts";
import { LLMError } from "./types.ts";
import type { ChatResponse, LLMClient, LLMErrorCode } from "./types.ts";

export interface OpenAICompatOptions {
  baseURL: string;
  apiKey: string;
  model: string;
  idleTimeoutMs?: number;
  timeoutMs?: number;
  maxRetries?: number;
  /** DeepSeek turns thinking on by default; with tools it then requires reasoning_content to be sent back. */
  thinking?: "enabled" | "disabled";
  /** Only sent while thinking is on. */
  effort?: Effort | undefined;
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  random?: () => number;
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

async function headers(pending: Promise<Response>, signal: AbortSignal) {
  const cancelled = Promise.withResolvers<never>();
  const rejectAbort = () => cancelled.reject(aborted());
  if (signal.aborted) rejectAbort();
  signal.addEventListener("abort", rejectAbort);
  try {
    return await Promise.race([pending, cancelled.promise]);
  } finally {
    signal.removeEventListener("abort", rejectAbort);
  }
}

function aborted(): LLMError {
  return new LLMError("aborted", "Request aborted by caller.");
}

export function createOpenAICompatClient(opts: OpenAICompatOptions): LLMClient {
  const {
    baseURL, apiKey, model, timeoutMs = 120_000, maxRetries = 3, thinking, effort,
    fetch = globalThis.fetch, random = Math.random,
    sleep = (ms, signal) => delay(ms, undefined, { signal }),
  } = opts;
  const url = baseURL.replace(/\/+$/, "") + "/chat/completions";

  return {
    async chat({ messages, tools, signal, thinking: mode = thinking, toolChoice, onDelta, onRestart }) {
      if (signal.aborted) throw aborted();
      const body = JSON.stringify({
        model, messages, stream: true, stream_options: { include_usage: true }, tool_choice: toolChoice,
        ...(mode ? { thinking: { type: mode } } : {}),
        ...(mode === "enabled" && effort ? { reasoning_effort: effort } : {}),
        ...(tools?.length ? { tools } : {}),
      });

      for (let attempt = 0; ; attempt++) {
        if (signal.aborted) throw aborted();
        const controller = new AbortController();
        const timeout = controller.signal;
        let timer = setTimeout(() => controller.abort(), timeoutMs);
        const reset = () => {
          clearTimeout(timer);
          timer = setTimeout(() => controller.abort(), opts.idleTimeoutMs ?? opts.timeoutMs ?? 60_000);
        };
        let emitted = false;
        const combined = AbortSignal.any([signal, timeout]);
        let response: Response | undefined;
        let text: string | undefined;
        let parsed: ChatResponse | undefined;
        let callbackFailure: unknown;
        try {
          response = await headers(fetch(url, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body,
            signal: combined,
          }), combined);
          reset();
          const source = bytes(response, combined, reset);
          if (response.ok && response.headers.get("content-type")?.toLowerCase().includes("text/event-stream")) {
            parsed = parseResponse(await assemble(source, delta => {
              try {
                onDelta?.(delta);
              } catch (error) {
                callbackFailure = error;
                throw error;
              }
            }, () => { emitted = true; }));
            if (parsed) text = "";
          } else {
            let bodyText = "";
            for await (const part of source) bodyText += part;
            text = bodyText;
          }
        } catch {
          if (callbackFailure) throw callbackFailure;
          // Transport errors and abort reasons can contain credentials.
        } finally {
          clearTimeout(timer);
        }

        if (signal.aborted) throw aborted();
        let error: LLMError;
        if (!response || text === undefined) {
          // Only a failed transfer can be a timeout; a body that arrived in time is judged on its content.
          error = timeout.aborted
            ? new LLMError("timeout", `Request timed out.`)
            : new LLMError("network", "Failed to fetch the model response.");
        } else {
          if (response.ok) {
            if (!parsed) {
              try {
                parsed = parseResponse(JSON.parse(text));
              } catch {
                throw new LLMError("invalid_response", "Invalid response.");
              }
            }
            if (parsed && !["insufficient_system_resource", "aborted"].includes(parsed.finishReason)) return parsed;
            if (!parsed) throw new LLMError("invalid_response", "Invalid response.");
          }
          const code = response.ok ? "server" : httpCode(response.status);
          const excerpt = response.ok ? "Generation interrupted" : code === "auth" ? "denied" : text.replaceAll(apiKey, "[REDACTED]").slice(0, 300);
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
        if (emitted) onRestart?.();
      }
    },
  };
}
