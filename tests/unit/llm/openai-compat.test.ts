import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { text } from "node:stream/consumers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOpenAICompatClient } from "../../../src/llm/openai-compat.ts";
import type { OpenAICompatOptions } from "../../../src/llm/openai-compat.ts";
import { LLMError } from "../../../src/llm/types.ts";
import type { Message, ToolSpec } from "../../../src/llm/types.ts";

const apiKey = "sk-private-test-123456";
const messages: Message[] = [{ role: "user", content: "Hello" }];
const tools: ToolSpec[] = [{
  type: "function",
  function: { name: "read", description: "Read a file", parameters: { type: "object" } },
}];
const success = JSON.stringify({
  choices: [{
    message: { role: "assistant", content: "OK", reasoning_content: "hidden" },
    finish_reason: "stop",
  }],
  usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
});

describe("OpenAI compatible client", () => {
  let server: Server;
  let baseURL: string;
  let controller: AbortController;
  let delays: number[];
  let attempts: number;
  let respond: (res: ServerResponse, req: IncomingMessage, body: string) => void;

  beforeEach(async () => {
    controller = new AbortController();
    delays = [];
    attempts = 0;
    respond = res => res.end(success);
    server = createServer(async (req, res) => {
      const body = await text(req);
      attempts++;
      respond(res, req, body);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing TCP address");
    baseURL = `http://127.0.0.1:${address.port}/v1/`;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  });

  function chat(overrides: Partial<OpenAICompatOptions> = {}, specs: ToolSpec[] = []) {
    const client = createOpenAICompatClient({
      baseURL, apiKey, model: "test-model",
      random: () => 0.25,
      sleep: async (ms, signal) => {
        signal.throwIfAborted();
        delays.push(ms);
      },
      ...overrides,
    });
    return client.chat({ messages, tools: specs, signal: controller.signal });
  }

  it("maps text and usage and preserves reasoning_content", async () => {
    expect(await chat()).toStrictEqual({
      message: { role: "assistant", content: "OK", reasoning_content: "hidden" },
      finishReason: "stop",
      usage: { promptTokens: 5, completionTokens: 2, totalTokens: 7 },
    });
  });

  it("preserves tool calls and their raw argument strings", async () => {
    const call = { id: "1", type: "function", function: { name: "read", arguments: '{"path":"a"}' } };
    const message = { role: "assistant", content: null, tool_calls: [call] };
    respond = res => res.end(JSON.stringify({ choices: [{ message, finish_reason: "tool_calls" }] }));
    expect(await chat({}, tools)).toStrictEqual({ message, finishReason: "tool_calls" });
  });

  it.each([false, true])("posts the expected request with nonempty tools = %s", async enabled => {
    let request: unknown;
    respond = (res, req, body) => {
      request = {
        method: req.method, path: req.url, authorization: req.headers.authorization,
        contentType: req.headers["content-type"], body: JSON.parse(body),
      };
      res.end(success);
    };
    await chat({}, enabled ? tools : []);
    expect(request).toEqual({
      method: "POST", path: "/v1/chat/completions", authorization: `Bearer ${apiKey}`,
      contentType: "application/json",
      body: { model: "test-model", messages, stream: true, stream_options: { include_usage: true }, ...(enabled ? { tools } : {}) },
    });
  });

  it("sends the thinking switch only when configured", async () => {
    const bodies: unknown[] = [];
    respond = (res, _req, body) => {
      bodies.push(JSON.parse(body));
      res.end(success);
    };
    await chat({ thinking: "disabled" });
    await chat();
    expect(bodies[0]).toMatchObject({ thinking: { type: "disabled" } });
    expect(bodies[1]).not.toHaveProperty("thinking");
  });

  it.each([
    [null, 750],
    ["2", 2000],
    ["120", 60_000],
    ["Wed, 01 Jan 2025 00:00:05 GMT", 5000],
  ] as const)("recovers from 429 with Retry-After %s", async (header, expected) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2025, 0, 1));
    respond = res => {
      if (attempts === 1) {
        if (header) res.setHeader("Retry-After", header);
        res.writeHead(429).end("wait");
      } else res.end(success);
    };
    expect((await chat()).message.content).toBe("OK");
    expect(attempts).toBe(2);
    expect(delays).toEqual([expected]);
  });

  it("exhausts three retries on HTTP 500", async () => {
    respond = res => res.writeHead(500).end("unavailable");
    await expect(chat()).rejects.toMatchObject({ code: "server", status: 500, retryable: true });
    expect(attempts).toBe(4);
    expect(delays).toEqual([750, 1500, 3000]);
  });

  it.each([[401, "auth"], [403, "auth"], [400, "bad_request"]] as const)(
    "does not retry HTTP %i", async (status, code) => {
      respond = res => res.writeHead(status).end("denied");
      await expect(chat()).rejects.toMatchObject({ code, status, retryable: false });
      expect(attempts).toBe(1);
    },
  );

  it("retries a dropped connection", async () => {
    respond = res => {
      if (attempts === 1) res.destroy();
      else res.end(success);
    };
    expect((await chat()).finishReason).toBe("stop");
    expect(delays).toEqual([750]);
  });

  it("stops a pending response on caller abort", async () => {
    respond = res => {
      res.write("{");
      controller.abort(new Error(apiKey));
    };
    await expect(chat()).rejects.toMatchObject({ code: "aborted", retryable: false });
    expect(attempts).toBe(1);
  });

  it("interrupts the default backoff timer promptly", async () => {
    respond = res => res.writeHead(429, { "Retry-After": "60" }).end();
    const client = createOpenAICompatClient({
      baseURL, model: "test", apiKey,
      fetch: async (url, init) => {
        const response = await fetch(url, init);
        const body = await response.text();
        setImmediate(() => controller.abort());
        return new Response(body, { status: response.status, headers: response.headers });
      },
    });
    await expect(client.chat({ messages, signal: controller.signal })).rejects.toMatchObject({
      code: "aborted", retryable: false,
    });
    expect(attempts).toBe(1);
  }, 1500);

  it("uses a fresh timeout for each attempt", async () => {
    respond = () => {};
    await expect(chat({ timeoutMs: 100, maxRetries: 1 })).rejects.toMatchObject({
      code: "timeout", retryable: true,
    });
    expect(attempts).toBe(2);
    expect(delays).toEqual([750]);
  });

  it.each(["{", '{"choices":[]}', '{"choices":[{"message":{"content":42},"finish_reason":"stop"}]}'])(
    "rejects malformed responses without retrying: %s", async body => {
      respond = res => res.end(body);
      await expect(chat()).rejects.toMatchObject({ code: "invalid_response", retryable: false });
      expect(attempts).toBe(1);
    },
  );

  it("bounds the error excerpt and redacts echoed credentials", async () => {
    respond = res => res.writeHead(401).end(`denied ${apiKey} ${"x".repeat(400)} tail`);
    const error: unknown = await chat().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(LLMError);
    if (!(error instanceof LLMError)) throw new Error("Expected LLMError");
    expect(error.message).toContain("HTTP 401: denied");
    expect(error.message.length).toBeLessThanOrEqual("HTTP 401: ".length + 300);
    expect(error.message).not.toContain(apiKey);
    expect(JSON.stringify(error)).not.toContain(apiKey);
    expect(error.cause).toBeUndefined();
  });
});
