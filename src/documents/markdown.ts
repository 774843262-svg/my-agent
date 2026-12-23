/** The subset of Markdown that documents use. Text is never treated as HTML. */
export type Span = { text: string; bold?: boolean; italic?: boolean; code?: boolean };
export type Block =
  | { kind: "heading"; level: number; spans: Span[] }
  | { kind: "paragraph" | "quote"; spans: Span[] }
  | { kind: "item"; ordered: boolean; depth: number; number: number; spans: Span[] }
  | { kind: "code"; text: string }
  | { kind: "table"; rows: Span[][][] }
  | { kind: "image"; alt: string; path: string }
  | { kind: "break" };

export function spans(text: string): Span[] {
  const out: Span[] = [];
  let last = 0;
  const plain = (end: number) => { if (end > last) out.push({ text: text.slice(last, end) }); };
  for (const match of text.matchAll(/`([^`]+)`|\*\*(.+?)\*\*|(?<![\w*])\*([^*\s][^*]*)\*(?![\w*])|\[([^\]]+)\]\((https?:[^)\s]+)\)/g)) {
    plain(match.index);
    const [whole, code, bold, italic, label, url] = match;
    if (code) out.push({ text: code, code: true });
    else if (bold) out.push({ text: bold, bold: true });
    else if (italic) out.push({ text: italic, italic: true });
    else out.push({ text: label === url ? url! : label + " (" + url + ")" });
    last = match.index + whole.length;
  }
  plain(text.length);
  return out;
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => spans(cell.trim().replaceAll("\\|", "|")));

export function parse(markdown: string): Block[] {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  function flush() {
    // Chinese lines join without a space.
    if (paragraph.length) blocks.push({ kind: "paragraph", spans: spans(paragraph.reduce((a, b) => a + (/[\u2e80-\uffff]$/.test(a) ? "" : " ") + b)) });
    paragraph = [];
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    let match;
    if (/^\s*```/.test(line)) {
      flush();
      const body = [];
      while (++i < lines.length && !/^\s*```\s*$/.test(lines[i]!)) body.push(lines[i]!);
      blocks.push({ kind: "code", text: body.join("\n") });
    } else if (!line.trim()) flush();
    else if ((match = /^(#{1,6})\s+(.+)$/.exec(line))) {
      flush();
      blocks.push({ kind: "heading", level: match[1]!.length, spans: spans(match[2]!) });
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      blocks.push({ kind: "break" });
    } else if ((match = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(line))) {
      flush();
      blocks.push({ kind: "image", alt: match[1]!, path: match[2]! });
    } else if (line.includes("|") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? "")) {
      flush();
      const rows = [cells(line)];
      for (i += 2; i < lines.length && lines[i]!.includes("|") && lines[i]!.trim(); i++) rows.push(cells(lines[i]!));
      i--;
      const width = rows[0]!.length;
      blocks.push({ kind: "table", rows: rows.map(row => Array.from({ length: width }, (_, n) => row[n] ?? [])) });
    } else if ((match = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(.+)$/.exec(line))) {
      flush();
      blocks.push({ kind: "item", ordered: !!match[2], number: Number(match[2] ?? 0), depth: Math.min(3, Math.floor(match[1]!.replaceAll("\t", "  ").length / 2)), spans: spans(match[3]!) });
    } else if ((match = /^>\s?(.*)$/.exec(line))) {
      flush();
      blocks.push({ kind: "quote", spans: spans(match[1]!) });
    } else paragraph.push(line.trim());
  }
  flush();
  return blocks;
}
