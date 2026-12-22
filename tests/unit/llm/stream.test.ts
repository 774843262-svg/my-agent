import { expect, it, vi } from "vitest";
import { createOpenAICompatClient } from "../../../src/llm/openai-compat.ts";

const headers = { "content-type": "text/event-stream; charset=utf-8" };
const usage = { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16, prompt_cache_hit_tokens: 8 };
const chunk = (delta: object, finish_reason: string | null = null) =>
  "data: " + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + "\r\n\r\n";
const signal = new AbortController().signal;

function client(fetch: typeof globalThis.fetch, idleTimeoutMs = 2000) {
  return createOpenAICompatClient({
    model: "m", apiKey: "secret", baseURL: "https://test.invalid", fetch,
    maxRetries: 1, sleep: async () => {}, idleTimeoutMs,
  });
}

it("decodes byte splits, CRLF, multi-line data, keep-alives, interleaved calls and separate usage", async () => {
  const body = ": keep-alive\r\n\r\n" + chunk({ reasoning_content: "思考" }) +
    chunk({ content: "回答😀", tool_calls: [
      { index: 1, id: "b", function: { name: "second", arguments: "[" } },
      { index: 0, id: "a", function: { name: "first", arguments: "{" } },
    ] }) + chunk({ tool_calls: [
      { index: 0, function: { arguments: "}" } }, { index: 1, function: { arguments: "]" } },
    ] }, "tool_calls") +
    'data: {"choices":[],\r\ndata: "usage":' + JSON.stringify(usage) + "}\r\n\r\ndata: [DONE]\n\n";
  const onDelta = vi.fn();
  let request;
  const response = await client(async (_, init) => {
    request = JSON.parse(String(init?.body));
    return new Response(new ReadableStream({
      start(controller) {
        for (const byte of Buffer.from(body)) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }), { headers });
  }).chat({ messages: [], signal, onDelta, thinking: "enabled" });
  expect(request).toMatchObject({ stream: true, stream_options: { include_usage: true }, thinking: { type: "enabled" } });
  expect(onDelta.mock.calls).toEqual([[{ reasoning: true }], [{ content: "回答😀" }]]);
  expect(response).toMatchObject({
    message: { reasoning_content: "思考", content: "回答😀", tool_calls: [
      { id: "a", function: { name: "first", arguments: "{}" } },
      { id: "b", function: { name: "second", arguments: "[]" } },
    ] }, usage: { cachedTokens: 8, totalTokens: 16 },
  });
});

it.each(["", "data: {\n\n", chunk({}, "aborted"), chunk({}, "insufficient_system_resource"),
  chunk({ tool_calls: [{ index: 0, function: { name: "x" } }] }, "tool_calls")])(
  "restarts after incomplete or invalid output %s", async suffix => {
    const onRestart = vi.fn();
    let attempts = 0;
    const result = await client(async () => new Response(attempts++ ? chunk({ content: "ok" }, "stop")
      : chunk({ content: "discard" }) + suffix, { headers })).chat({ messages: [], signal, onRestart });
    expect(result.message.content).toBe("ok");
    expect(onRestart).toHaveBeenCalledOnce();
  },
);

it("cancels stalled readers on idle timeout or mid-stream abort", async () => {
  for (const abort of [true, false]) {
    const cancel = vi.fn();
    const controller = new AbortController();
    const llm = client(async () => new Response(new ReadableStream({
      start(c) { c.enqueue(Buffer.from(chunk({ content: "x" }))); }, cancel,
    }), { headers }), 15);
    await expect(llm.chat({
      messages: [], signal: controller.signal, onDelta() { if (abort) controller.abort(); },
    })).rejects.toMatchObject({ code: abort ? "aborted" : "timeout" });
    expect(cancel).toHaveBeenCalledTimes(abort ? 1 : 2);
  }
});

it("handles final-chunk usage and JSON fallback", async () => {
  for (const stream of [true, false]) {
    const choice = { finish_reason: "stop", [stream ? "delta" : "message"]: { content: "yes", reasoning_content: "why" } };
    const json = JSON.stringify({ choices: [choice], usage });
    const result = await client(async () => stream ? new Response("data: " + json + "\n\ndata: [DONE]\n\n", { headers })
      : Response.json(JSON.parse(json))).chat({ messages: [], signal });
    expect(result.message.reasoning_content).toBe("why");
    expect(result.usage?.cachedTokens).toBe(8);
  }
});

it("bounds the whole stream and times out even if injected fetch ignores abort", async () => {
  const body = new Uint8Array(16 * 1024 * 1024 + 1);
  await expect(client(async () => new Response(body, { headers })).chat({ messages: [], signal }))
    .rejects.toMatchObject({ retryable: true });
  const stalled = createOpenAICompatClient({
    model: "m", apiKey: "private", baseURL: "https://test.invalid", maxRetries: 0,
    fetch: () => new Promise(() => {}), timeoutMs: 15,
  });
  await expect(stalled.chat({ messages: [], signal })).rejects.toMatchObject({ code: "timeout" });
});
