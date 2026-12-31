import type { RedactionType } from "../bridge/types";
import { splitPlaceholders } from "./redaction";

// agent 的回复是不可信文本：这里只把它解析成结构，渲染时全部走 React 文本节点，
// 不生成 HTML，也不生成可点击的链接。

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "strong"; inlines: Inline[] }
  | { kind: "em"; inlines: Inline[] }
  | { kind: "link"; inlines: Inline[]; url: string }
  | { kind: "redact"; type: RedactionType; index: number; token: string };

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3; inlines: Inline[] }
  | { kind: "paragraph"; inlines: Inline[] }
  | { kind: "list"; ordered: boolean; start: number; items: Inline[][] }
  | { kind: "code"; lang: string; text: string }
  | { kind: "table"; head: Inline[][]; rows: Inline[][][] }
  | { kind: "rule" };

// 反引号写成 \x60，避免和模板字符串冲突。
const INLINE = /(\x60[^\x60]+\x60)|(\*\*[^*]+\*\*)|(\*[^*\n]+\*)|(\[([^\]]+)\]\(([^)\s]+)\))/g;
// 语言后面可以跟说明文字，例如 title="a.js"，说明不显示。
const FENCE = /^\x60{3}([^\s\x60]*)[^\x60]*$/;
const FENCE_END = /^\x60{3}\s*$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const RULE = /^(-{3,}|\*{3,})$/;
const BULLET = /^\s*[-*]\s+(.*)$/;
const ORDERED = /^\s*\d+\.\s+(.*)$/;

function pushText(out: Inline[], text: string): void {
  for (const segment of splitPlaceholders(text)) {
    if (segment.kind === "redact") out.push({ kind: "redact", type: segment.type, index: segment.index, token: segment.token });
    else if (segment.text.length > 0) out.push({ kind: "text", text: segment.text });
  }
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const start = match.index ?? 0;
    if (start > last) pushText(out, text.slice(last, start));
    const code = match[1];
    const strong = match[2];
    const em = match[3];
    const linkText = match[5];
    const linkUrl = match[6];
    if (code !== undefined) out.push({ kind: "code", text: code.slice(1, -1) });
    else if (strong !== undefined) out.push({ kind: "strong", inlines: parseInline(strong.slice(2, -2)) });
    else if (em !== undefined) out.push({ kind: "em", inlines: parseInline(em.slice(1, -1)) });
    else if (linkText !== undefined && linkUrl !== undefined) {
      out.push({ kind: "link", inlines: parseInline(linkText), url: linkUrl });
    }
    last = start + match[0].length;
  }
  if (last < text.length) pushText(out, text.slice(last));
  return out;
}

function isTableStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  const next = lines[index + 1] ?? "";
  return line.includes("|") && next.includes("-") && /^[\s|:-]+$/.test(next);
}

function startsBlock(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  return line.trim() === "" || [FENCE, HEADING, BULLET, ORDERED].some((pattern) => pattern.test(line))
    || RULE.test(line.trim()) || isTableStart(lines, index);
}

function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim() === "") { index += 1; continue; }

    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !FENCE_END.test(lines[index] ?? "")) {
        body.push(lines[index] ?? "");
        index += 1;
      }
      index += 1;
      blocks.push({ kind: "code", lang: fence[1] ?? "", text: body.join("\n") });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min(3, (heading[1] ?? "#").length) as 1 | 2 | 3;
      blocks.push({ kind: "heading", level, inlines: parseInline(heading[2] ?? "") });
      index += 1;
      continue;
    }

    if (RULE.test(line.trim())) { blocks.push({ kind: "rule" }); index += 1; continue; }

    if (isTableStart(lines, index)) {
      const head = splitRow(line).map(parseInline);
      index += 2;
      const rows: Inline[][][] = [];
      while (index < lines.length && (lines[index] ?? "").includes("|")) {
        rows.push(splitRow(lines[index] ?? "").map(parseInline));
        index += 1;
      }
      blocks.push({ kind: "table", head, rows });
      continue;
    }

    const bullet = BULLET.test(line);
    const ordered = ORDERED.test(line);
    if (bullet || ordered) {
      const items: Inline[][] = [];
      while (index < lines.length) {
        const current = lines[index] ?? "";
        const item = (ordered ? ORDERED : BULLET).exec(current);
        if (!item) break;
        items.push(parseInline(item[1] ?? ""));
        index += 1;
      }
      blocks.push({ kind: "list", ordered, start: Number.parseInt(line, 10) || 1, items });
      continue;
    }

    // 走到这里的行一定归段落，所以每次循环至少前进一行，不会卡住。
    const paragraph: string[] = [];
    do {
      paragraph.push(lines[index] ?? "");
      index += 1;
    } while (index < lines.length && !startsBlock(lines, index));
    blocks.push({ kind: "paragraph", inlines: parseInline(paragraph.join("\n")) });
  }

  return blocks;
}
