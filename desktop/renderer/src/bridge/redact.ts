import type { RedactionType } from "./types";

export interface RedactionItem { type: RedactionType; count: number }

// 模拟内核在把文本交给模型之前做的脱敏：命中就换成占位符，原文不离开本进程。
const PATTERNS: readonly { type: RedactionType; re: RegExp }[] = [
  { type: "api_key", re: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { type: "id_card", re: /\b\d{17}[\dXx]\b/g },
  { type: "bank_card", re: /\b62\d{14,17}\b/g },
  { type: "phone", re: /\b1[3-9]\d{9}\b/g },
  { type: "email", re: /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g },
];
const PLACEHOLDER = /\[\[([a-z_]+):(\d+)\]\]/g;

export interface Masked { masked: string; items: RedactionItem[] }

// 同一个会话里，同样的原文总是同一个编号，不同的原文编号不同。
export function createVault(): ((raw: string) => Masked) & { original(token: string): string | undefined } {
  const known = new Map<string, string>();
  const used = new Map<RedactionType, number>();
  const mask = (raw: string) => {
    const counts = new Map<RedactionType, number>();
    let masked = raw;
    for (const { type, re } of PATTERNS) {
      masked = masked.replace(re, (value) => {
        counts.set(type, (counts.get(type) ?? 0) + 1);
        let placeholder = known.get(value);
        if (!placeholder) {
          const next = (used.get(type) ?? 0) + 1;
          used.set(type, next);
          placeholder = `[[${type}:${next}]]`;
          known.set(value, placeholder);
        }
        return placeholder;
      });
    }
    return { masked, items: [...counts].map(([type, count]) => ({ type, count })) };
  };
  return Object.assign(mask, { original: (token: string) => [...known].find(([, placeholder]) => placeholder === token)?.[0] });
}

// 预置内容里已经写好了占位符，这里只统计数量，用来生成隐私记录。
export function itemsFromPlaceholders(text: string): RedactionItem[] {
  const counts = new Map<RedactionType, number>();
  for (const match of text.matchAll(PLACEHOLDER)) {
    const type = match[1] as RedactionType;
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return [...counts].map(([type, count]) => ({ type, count }));
}
