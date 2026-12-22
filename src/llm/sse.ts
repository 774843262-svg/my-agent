import { z } from "zod";
import { usageSchema } from "./response.ts";
import type { ChatRequest, ToolCall } from "./types.ts";

const piece = z.object({
  index: z.int().nonnegative(), id: z.string().optional(), type: z.literal("function").optional(),
  function: z.object({ name: z.string().optional(), arguments: z.string().optional() }).optional(),
});
const chunk = z.object({
  choices: z.array(z.object({
    index: z.literal(0).optional(),
    delta: z.object({
      role: z.literal("assistant").optional(), content: z.string().nullish(),
      reasoning_content: z.string().nullish(), tool_calls: z.array(piece).nullish(),
    }),
    finish_reason: z.string().min(1).nullish(),
  })).max(1),
  usage: usageSchema.nullish(),
});

export async function* bytes(response: Response, signal: AbortSignal, reset: () => void) {
  const reader = response.body?.getReader();
  if (!reader) return;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel);
  let total = 0;
  const decoder = new TextDecoder("utf8", { fatal: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (!value.length) continue;
      reset();
      total += value.length;
      if (total > 16 * 1024 * 1024) throw Error();
      yield decoder.decode(value, { stream: true });
    }
    yield decoder.decode();
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}

async function* events(source: AsyncIterable<string>) {
  let line = "";
  let data: string[] = [];
  for await (const part of source) {
    if (!part.includes("\n")) {
      line += part;
      continue;
    }
    const lines = part.split("\n");
    lines[0] = line + lines[0];
    line = lines.pop()!;
    for (const raw of lines) {
      const field = raw.replace(/\r$/, "");
      if (!field && data.length) {
        yield data.join("\n");
        data = [];
      } else if (field.startsWith("data:")) data.push(field.slice(5).replace(/^ /, ""));
      else if (field === "data") data.push("");
    }
  }
  if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
  if (data.length) yield data.join("\n");
}

export async function assemble(source: AsyncIterable<string>, emit: NonNullable<ChatRequest["onDelta"]>, mark: () => void) {
  const calls = new Map<number, ToolCall>();
  let content: string | null = null;
  let reasoning = "";
  let finish: string | undefined;
  let usage: unknown;
  for await (const data of events(source)) {
    if (data.trim() === "[DONE]") break;
    const parsed = chunk.parse(JSON.parse(data));
    usage = parsed.usage ?? usage;
    const choice = parsed.choices[0];
    if (!choice) {
      if (!parsed.usage) throw Error();
      continue;
    }
    if (finish) throw Error();
    const { delta, finish_reason } = choice;
    if (Object.keys(delta).length) mark();
    if (delta.reasoning_content) {
      reasoning += delta.reasoning_content;
      emit({ reasoning: true });
    }
    if (delta.content != null) {
      content = (content ?? "") + delta.content;
      emit({ content: delta.content });
    }
    for (const part of delta.tool_calls ?? []) {
      const call = calls.get(part.index) ?? { id: "", type: "function", function: { name: "", arguments: "" } };
      if (part.id && call.id && part.id !== call.id) throw Error();
      call.id ||= part.id ?? "";
      call.function.name += part.function?.name ?? "";
      call.function.arguments += part.function?.arguments ?? "";
      calls.set(part.index, call);
    }
    finish = finish_reason ?? undefined;
  }
  if (!finish || (finish === "tool_calls" && !calls.size)) throw Error();
  const tool_calls = [...calls.keys()].sort((a,b) => a-b).map(index => calls.get(index)!);
  const message = { content, ...(reasoning && { reasoning_content: reasoning }), ...(calls.size && { tool_calls }) };
  return { choices: [{ message, finish_reason: finish }], usage };
}
