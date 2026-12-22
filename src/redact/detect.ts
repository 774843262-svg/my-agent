import { numbers } from "./numbers.ts";
import { secrets } from "./secrets.ts";

export type Kind = "phone" | "id_card" | "bank_card" | "email" | "api_key";
export interface Span { start: number; end: number; type: Kind; rule: string }

const email = /(?<![\w.%+-])([\w.%+-]{1,64})@([\w.-]{1,253})/g;

export function detect(input: string): Span[] {
  if (!/[0-9０-９@_=:\-\n]|eyJ|AKI|ASIA|LTAI|AIza/.test(input)) return [];
  const text = input.replace(/[０-９＋]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const byStart = new Map<number, Span>();
  function better(a: Span, b: Span) {
    if (a.type !== b.type && (a.type === "api_key" || b.type === "api_key")) return a.type === "api_key";
    return a.end - a.start > b.end - b.start;
  }
  function add(span: Span) {
    const old = byStart.get(span.start);
    if (!old || better(span, old)) byStart.set(span.start, span);
  }
  secrets(text, add);
  if (/\d/.test(text)) numbers(text, add);
  if (text.includes("@")) {
    for (const m of text.matchAll(email)) {
      const host = m[2]!.toLowerCase().replace(/\.$/, "");
      if (m[1]!.toLowerCase() === "git" || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host)
        || /(?:^|\.)example\.(com|org|net)$|\.(test|invalid|localhost)$/.test(host)) continue;
      add({ start: m.index, end: m.index + m[1]!.length + 1 + host.length, type: "email", rule: "email" });
    }
  }
  const result: Span[] = [];
  if (!byStart.size) return result;
  for (let i = 0; i < text.length; i++) {
    const span = byStart.get(i);
    if (!span) continue;
    const prev = result.at(-1);
    if (prev && prev.end > i) {
      if (!better(span, prev)) continue;
      result.pop();
    }
    result.push(span);
  }
  return result;
}
