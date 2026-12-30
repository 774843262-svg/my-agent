/** 把一段回复拆成几个气泡：空行分开。代码、表格和列表这类成块的内容整段放在一个气泡里。 */
export function bubbles(content: string): string[] {
  const text = content.trim();
  if (!text) return [];
  if (/^(?:```|~~~|\s*\||#{1,6}\s|\s*[-*+]\s|\s*\d+[.)]\s|>)/m.test(text)) return [text];
  return text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
}
