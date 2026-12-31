const FENCE = /^\x60{3}/;

/**
 * 正在写的回答只到一半，格式符号常常缺另一半。这里把它补成能直接显示的样子：
 * 没写完的加粗先当加粗，还看不出是什么的符号先不显示，免得闪一下又变样。
 */
export function tidy(text: string): string {
  const lines = text.split("\n");
  const last = lines.pop() ?? "";
  const before = lines.length ? lines.join("\n") + "\n" : "";
  if (lines.filter((line) => FENCE.test(line)).length % 2) return /^\x60{1,3}$/.test(last) ? before : text;
  // 只有一个开头：列表、标题、分隔线还是代码，下一个字才知道。
  if (/^\s*([-*]{1,2}|\d{1,3}\.?|#{1,6}|\x60{1,3}\S*)\s*$/.test(last)) return before;
  // 表头要等到下面那行横线，才知道是不是表格。
  if (/^\s*\|/.test(last) && !/^\s*\|/.test(lines.at(-1) ?? "")) return before;
  if (/^[\s|:]*$/.test(last)) return before;
  return before + closed(last);
}

function closed(line: string): string {
  let text = line.replace(/\[\[[^\]]*\]?$/, "").replace(/!?\[$/, "").replace(/\[([^\][]+)\](\([^)\s]*)?$/, "$1").replace(/\[([^\][]*)$/, "$1");
  if (((text.match(/\x60/g)?.length ?? 0) % 2)) return text.endsWith("\x60") ? text.slice(0, -1) : text + "\x60";
  const plain = text.replace(/\x60[^\x60]*\x60/g, (code) => "c".repeat(code.length));
  if ((plain.match(/\*\*/g)?.length ?? 0) % 2) {
    if (plain.endsWith("**")) return text.slice(0, -2);
    return text.replace(/\*$/, "").trimEnd() + "**";
  }
  const single = plain.replace(/\*\*[^*]+\*\*/g, (bold) => "b".repeat(bold.length));
  if ((single.match(/\*/g)?.length ?? 0) % 2) {
    if (single.endsWith("*")) return text.slice(0, -1);
    if (/(^|[\s（(，。：])\*[^*\s][^*]*$/.test(single)) return text.trimEnd() + "*";
  }
  return text;
}

/** 分成一小段一小段，新出来的淡入。后面再加字，前面的分法不变。 */
export function pieces(text: string): string[] {
  return text.match(/\s*(?:\p{Script=Han}{1,2}|[^\s\p{Script=Han}]{1,12}|$)/gu)?.filter(Boolean) ?? [];
}

/** 过了 ms 毫秒以后显示到第几个字。积得越多出得越快，所以总是匀速往前，又不会落后太多。 */
export function advance(shown: number, total: number, ms: number, writing: boolean): number {
  const speed = Math.max(40, (total - shown) * (writing ? 6 : 12));
  return Math.min(total, shown + speed * Math.min(ms, 100) / 1000);
}
