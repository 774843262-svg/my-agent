/** 附件写在消息末尾，一行一个路径。agent 直接读得懂，界面再认出来画成小标签。 */
const HEAD = "附件：";
const block = /(?:^|\n\n)附件：((?:\n- `[^`\n]+`)+)$/;

export function withFiles(text: string, files: readonly string[]) {
  return files.length ? (text ? text + "\n\n" : "") + HEAD + files.map((path) => `\n- \`${path}\``).join("") : text;
}

export function splitFiles(content: string): { text: string; files: string[] } {
  const match = block.exec(content);
  if (!match) return { text: content, files: [] };
  return { text: content.slice(0, match.index), files: [...match[1]!.matchAll(/`([^`]+)`/g)].map(([, path]) => path!) };
}
