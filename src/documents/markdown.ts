/** The subset of Markdown that documents use. Text is never treated as HTML. */
export type Span = { text: string; bold?: true; italic?: true; code?: true; url?: string };
export type Align = "left" | "center" | "right";
export type Block =
  | { kind: "heading"; level: number; spans: Span[] }
  | { kind: "paragraph" | "quote"; spans: Span[] }
  /** list numbers every separate ordered list, so that each one counts on its own. */
  | { kind: "item"; ordered: boolean; depth: number; number: number; list: number; spans: Span[] }
  | { kind: "code"; text: string }
  | { kind: "table"; rows: Span[][][]; align: Align[] }
  | { kind: "image"; alt: string; path: string }
  | { kind: "break" };

const inline = /\\([\\`*_{}[\]()#+\-.!|>~])|(`+)([\s\S]*?[^`])\2(?!`)|\[([^\]]+)\]\((https?:[^)\s]+)\)|(\*\*\*|\*\*)(?=\S)([\s\S]*?\S)\6(?!\*)|(?<![\w*])\*(?=[^\s*])((?:\*\*[^*]+\*\*|[^*])*[^\s*])\*(?![\w*])/g;

export function spans(text: string, style: Omit<Span, "text"> = {}): Span[] {
  const out: Span[] = [];
  const add = (span: Span) => {
    const last = out.at(-1);
    if (last && last.bold === span.bold && last.italic === span.italic && last.code === span.code && last.url === span.url) last.text += span.text;
    else if (span.text) out.push(span);
  };
  let from = 0;
  for (const match of text.matchAll(inline)) {
    add({ ...style, text: text.slice(from, match.index) });
    const [whole, escaped, , code, label, url, marks, strong, soft] = match;
    if (escaped) add({ ...style, text: escaped });
    else if (code) add({ ...style, text: code.trim() || code, code: true });
    else if (url) spans(label!, { ...style, url }).forEach(add);
    else if (strong) spans(strong, { ...style, bold: true, ...(marks === "***" && { italic: true }) }).forEach(add);
    else spans(soft!, { ...style, italic: true }).forEach(add);
    from = match.index + whole.length;
  }
  add({ ...style, text: text.slice(from) });
  return out;
}

export const plain = (list: Span[]) => list.map(span => span.text).join("");

const cells = (line: string) => line.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map(cell => spans(cell.trim()));
const rule = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const opener = /^(#{1,6}\s|\s*```|>|!\[[^\]]*\]\([^)]+\)\s*$)/;
const numeric = /^[-+−(]?[¥$€£]?\s?\d[\d,]*(\.\d+)?\s?(%|[a-zA-Z]{1,3}|元|万|亿|个|人|台|次|天)?\)?$/;

/** Numbers line up on the right unless the author chose otherwise. */
function alignment(line: string, rows: Span[][][]): Align[] {
  const marks = line.trim().replace(/^\||\|$/g, "").split("|").map(mark => mark.trim());
  return rows[0]!.map((_, n) => {
    const mark = marks[n] ?? "";
    if (/^:.*:$/.test(mark)) return "center";
    if (/:$/.test(mark)) return "right";
    if (/^:/.test(mark)) return "left";
    const body = rows.slice(1).map(row => plain(row[n]!)).filter(Boolean);
    return body.length && body.every(text => numeric.test(text)) ? "right" : "left";
  });
}

export function parse(markdown: string): Block[] {
  // Control characters are not allowed in Office files. Vertical tabs come from pasted soft breaks.
  const lines = clean(markdown).split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let levels: { indent: number; ordered: boolean; number: number; list: number }[] = [];
  let lists = 0;
  function flush() {
    // Chinese lines join without a space.
    if (paragraph.length) {
      blocks.push({ kind: "paragraph", spans: spans(paragraph.reduce((a, b) => a + (/[\u2e80-\uffff]$/.test(a) ? "" : " ") + b)) });
      levels = [];
    }
    paragraph = [];
  }
  function push(block: Block) {
    flush();
    levels = [];
    blocks.push(block);
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    let match;
    if ((match = /^\s*(`{3,}|~{3,})/.exec(line))) {
      const fence = match[1]!;
      const end = new RegExp("^\\s*" + fence[0] + "{" + fence.length + ",}\\s*$");
      const body = [];
      while (++i < lines.length && !end.test(lines[i]!)) body.push(lines[i]!);
      push({ kind: "code", text: body.join("\n") });
    } else if (!line.trim()) flush();
    else if ((match = /^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/.exec(line))) push({ kind: "heading", level: match[1]!.length, spans: spans(match[2]!) });
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) push({ kind: "break" });
    else if ((match = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(line))) push({ kind: "image", alt: match[1]!, path: match[2]! });
    else if (line.includes("|") && rule.test(lines[i + 1] ?? "")) {
      const marks = lines[i + 1]!;
      const rows = [cells(line)];
      for (i += 2; i < lines.length && lines[i]!.includes("|") && !opener.test(lines[i]!); i++) rows.push(cells(lines[i]!));
      i--;
      const width = rows[0]!.length;
      const even = rows.map(row => Array.from({ length: width }, (_, n) => row[n] ?? []));
      push({ kind: "table", rows: even, align: alignment(marks, even) });
    } else if ((match = /^(\s*)(?:[-*+]|(\d{1,9})[.)])\s+(.+)$/.exec(line))) {
      flush();
      const indent = match[1]!.replaceAll("\t", "    ").length;
      const ordered = match[2] !== undefined;
      while (levels.length && levels.at(-1)!.indent > indent + 1) levels.pop();
      let level = levels.at(-1);
      if (!level || indent > level.indent + 1) levels.push(level = { indent, ordered, number: Number(match[2] ?? 0), list: ++lists });
      else if (level.ordered !== ordered) Object.assign(level, { ordered, number: Number(match[2] ?? 0), list: ++lists });
      else level.number++;
      blocks.push({ kind: "item", ordered, depth: Math.min(3, levels.length - 1), number: level.number, list: level.list, spans: spans(match[3]!) });
    } else if ((match = /^>\s?(.*)$/.exec(line))) push({ kind: "quote", spans: spans(match[1]!) });
    else if (levels.length && !paragraph.length && /^\s+\S/.test(line) && blocks.at(-1)?.kind === "item") {
      // An indented line continues the item above.
      const item = blocks.at(-1) as Extract<Block, { kind: "item" }>;
      item.spans = [...item.spans, ...spans((/[\u2e80-\uffff]$/.test(plain(item.spans)) ? "" : " ") + line.trim())];
    } else paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

/** Text that Office accepts: newlines and tabs are the only control characters left. */
export function clean(text: string) {
  return text.replace(/\r\n?|[\u000b\u000c\u0085\u2028\u2029]/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000e-\u001f\ufffe\uffff]/g, "").toWellFormed();
}
