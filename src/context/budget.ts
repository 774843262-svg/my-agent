import type { Message, ToolSpec } from "../llm/types.ts";
import { token } from "../redact/vault.ts";

function cost(text: string) {
  let units = 0;
  for (const c of text) units += c.charCodeAt(0) < 128 ? 1 : 2;
  return units * 0.3;
}

export function size(m: Message) {
  let total = 5 + cost(m.content ?? "");
  if (m.role === "assistant") {
    total += cost(m.reasoning_content ?? "");
    if (m.tool_calls) total += cost(JSON.stringify(m.tool_calls));
  }
  if (m.role === "tool") total += cost(m.tool_call_id);
  return Math.ceil(total);
}

export function estimate(messages: Message[], tools: ToolSpec[] = []) {
  return messages.reduce((sum, m) => sum + size(m), tools.length ? Math.ceil(cost(JSON.stringify(tools))) : 0);
}

function boundary(text: string, index: number, direction: number) {
  if (/[\udc00-\udfff]/.test(text[index] ?? "")) index += direction;
  for (const match of text.matchAll(token)) {
    if (match.index >= index) break;
    const end = match.index + match[0].length;
    if (end > index) return direction < 0 ? match.index : end;
  }
  return index;
}

export function prefix(text: string, chars: number) {
  return text.length <= chars ? text : text.slice(0, boundary(text, chars, -1));
}

export function cap(text: string, limit = 48 * 1024) {
  const bytes = Buffer.from(text);
  if (bytes.length <= limit) return text;
  if (limit < 48) return "";
  let left = Math.floor((limit - 40) / 2);
  let right = bytes.length - left;
  while ((bytes[left]! & 192) === 128) left--;
  while ((bytes[right]! & 192) === 128) right++;
  const start = boundary(text, bytes.toString("utf8", 0, left).length, -1);
  const end = boundary(text, text.length - bytes.toString("utf8", right).length, 1);
  const omitted = Buffer.byteLength(text.slice(start, end));
  return text.slice(0, start) + "\n[" + omitted + " bytes omitted]\n" + text.slice(end);
}
