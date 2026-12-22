import { loadConfig } from "../src/config.ts";
import { createOpenAICompatClient } from "../src/llm/openai-compat.ts";
import { LLMError } from "../src/llm/types.ts";

try {
  const client = createOpenAICompatClient(loadConfig());
  const reply = await client.chat({
    messages: [{ role: "user", content: "Reply with exactly: OK" }],
    signal: new AbortController().signal,
  });
  console.log(reply.message.content);
  console.log("finishReason", reply.finishReason);
  console.log("usage", reply.usage);
} catch (error) {
  if (error instanceof LLMError) {
    console.error(`LLM error (${error.code}): ${error.message}`);
  } else {
    console.error(error instanceof Error ? error.message : "Smoke test failed.");
  }
  process.exitCode = 1;
}
