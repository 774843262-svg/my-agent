export interface VisibleSegment { text: string; escaped: boolean }

// 控制字符、零宽字符、双向覆盖字符和看起来是空白的填充字符：出现时，实际内容和看到的不一样。
// 换行和制表符照常显示。
const HIDDEN = /(?!\r?\n|\t)[\p{Cc}\p{Cf}\u2028\u2029\u115F\u1160\u3164\uFFA0]/gu;

function escapeCode(char: string): string {
  const code = char.codePointAt(0) ?? 0;
  const hex = code.toString(16).padStart(4, "0");
  return hex.length > 4 ? "\\u{" + hex + "}" : "\\u" + hex;
}

export function splitVisible(text: string): VisibleSegment[] {
  const segments: VisibleSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(HIDDEN)) {
    const start = match.index ?? 0;
    if (start > last) segments.push({ text: text.slice(last, start), escaped: false });
    segments.push({ text: escapeCode(match[0]), escaped: true });
    last = start + match[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), escaped: false });
  return segments;
}

export function countHidden(text: string): number {
  return [...text.matchAll(HIDDEN)].length;
}
