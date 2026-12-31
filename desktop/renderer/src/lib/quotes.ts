export interface Quote { id: number; text: string; /** 就地写下的回复，跟着引用一起发。 */ reply: string }

/** 引用写在消息最前面，用 Markdown 的引用格式，agent 和界面都认得。 */
export function withQuotes(text: string, quotes: readonly Pick<Quote, "text" | "reply">[]) {
  return [...quotes.map(({ text, reply }) => text.trim().split("\n").map((line) => ("> " + line).trimEnd()).join("\n") + (reply.trim() ? "\n\n" + reply.trim() : "")), text].filter(Boolean).join("\n\n");
}

/** 把消息拆成引用和正文，按原来的顺序。 */
export function splitQuotes(content: string): { quoted: boolean; text: string }[] {
  const parts: { quoted: boolean; text: string }[] = [];
  for (const line of content.split("\n")) {
    const quoted = /^>( |$)/.test(line);
    const last = parts.at(-1);
    const text = quoted ? line.slice(2) : line;
    if (last && last.quoted === quoted) last.text += "\n" + text;
    else parts.push({ quoted, text });
  }
  return parts.map((part) => ({ ...part, text: part.text.replace(/^\n+|\n+$/g, "") })).filter((part) => part.text);
}

/** 选中的文字。遮住的号码换回占位符，不会变成“手机号 1”这样的字。 */
export function selectedText(range: Range): string {
  const copy = range.cloneContents();
  for (const mark of copy.querySelectorAll("[data-token]")) mark.replaceWith(mark.getAttribute("data-token")!);
  for (const hidden of copy.querySelectorAll(".sr-only, button")) hidden.remove();
  for (const line of copy.querySelectorAll("br")) line.replaceWith("\n");
  // 表格的格子之间留个分隔，不然字会连在一起。
  for (const cell of copy.querySelectorAll("td + td, th + th, th + td")) cell.prepend(" | ");
  for (const block of copy.querySelectorAll("p, li, h1, h2, h3, h4, pre, tr, blockquote")) block.append("\n");
  return (copy.textContent ?? "").replace(/\n{2,}/g, "\n").trim();
}
