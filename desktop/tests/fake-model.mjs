import { createServer } from "node:http";

export const call = (name, args) => ({ tool_calls: [{ index: 0, id: "call_0", type: "function", function: { name, arguments: JSON.stringify(args) } }] });

// 本机的假模型：每次请求按顺序给出下一步。
export async function fakeModel(steps) {
  const bodies = [];
  const keys = new Set();
  const model = createServer(async (request, response) => {
  if (request.url === "/models") {
    response.end(JSON.stringify({ data: [{ id: "fake", name: "Fake 1", effort: { supported_levels: ["low", "high", "max"] } }, { id: "fake-2" }] }));
    return;
  }
  let body = "";
  for await (const chunk of request) body += chunk;
  bodies.push(body);
  keys.add(request.headers.authorization);
  const delta = (steps.shift() ?? (() => ({ content: "没有更多步骤" })))();
  response.writeHead(200, { "content-type": "text/event-stream" });
  const write = (choice, usage) => response.write("data: " + JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: choice ? [{ index: 0, ...choice }] : [], ...(usage && { usage }) }) + "\n\n");
  if (delta.content) for (const part of delta.content.match(/.{1,4}/gsu)) {
    write({ delta: { content: part }, finish_reason: null });
    await new Promise((done) => setTimeout(done, 25));
  } else write({ delta, finish_reason: null });
  write({ delta: {}, finish_reason: delta.tool_calls ? "tool_calls" : "stop" });
  write(undefined, { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });
  response.end("data: [DONE]\n\n");
});
await new Promise((done) => model.listen(0, "127.0.0.1", done));
  return { model, bodies, keys };
}
