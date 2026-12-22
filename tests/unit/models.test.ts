import { describe, expect, it } from "vitest";
import { listModels } from "../../src/llm/models.ts";
import { createOpenAICompatClient } from "../../src/llm/openai-compat.ts";

const server = { baseURL: "https://example.test/v1/", apiKey: "k" };
const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

describe("models", () => {
  it("keeps names and known effort levels, and falls back to the id", async () => {
    let seen: unknown;
    const list = await listModels(server, async (url, init) => {
      seen = [url, new Headers(init?.headers).get("authorization"), init?.redirect];
      return reply({ data: [{ id: "a", name: "A", effort: { supported_levels: ["low", "high", "max", "new"] } }, { id: "b" }] })();
    });
    expect(seen).toEqual(["https://example.test/v1/models", "Bearer k", "error"]);
    expect(list).toEqual([{ id: "a", name: "A", efforts: ["low", "high", "max"] }, { id: "b", name: "b", efforts: [] }]);
  });

  it("rejects errors and unexpected bodies", async () => {
    await expect(listModels(server, reply({}, 401))).rejects.toThrow("HTTP 401");
    await expect(listModels(server, reply({ nope: 1 }))).rejects.toThrow();
  });

  it("sends the effort only while thinking is on", async () => {
    const bodies: Record<string, unknown>[] = [];
    const client = createOpenAICompatClient({
      ...server, model: "a", thinking: "enabled", effort: "max", maxRetries: 0,
      fetch: async (_, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return reply({}, 400)();
      },
    });
    const request = { messages: [], signal: new AbortController().signal };
    await client.chat(request).catch(() => {});
    await client.chat({ ...request, thinking: "disabled" }).catch(() => {});
    expect(bodies.map(b => b.reasoning_effort)).toEqual(["max", undefined]);
  });
});
