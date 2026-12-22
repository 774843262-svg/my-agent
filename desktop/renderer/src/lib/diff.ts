export interface DiffLine {
  kind: "ctx" | "add" | "del";
  oldNo?: number;
  newNo?: number;
  text: string;
}

// 两边都以换行结尾时去掉它；只有一边有时保留，让末尾换行的增删也看得见。
function splitLines(text: string, trim: boolean): string[] {
  if (text === "") return [];
  return (trim ? text.replace(/\n$/, "") : text).split("\n");
}

// 审批用的行级对比：先算最长公共子序列，行号从 startLine 开始。
export function diffLines(oldText: string, newText: string, startLine: number): DiffLine[] {
  const ends = (text: string) => text === "" || text.endsWith("\n");
  const trim = ends(oldText) && ends(newText);
  const a = splitLines(oldText, trim);
  const b = splitLines(newText, trim);

  const dp: number[][] = [];
  for (let i = 0; i <= a.length; i += 1) dp.push(new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    const row = dp[i];
    const next = dp[i + 1];
    if (!row || !next) continue;
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const diagonal = next[j + 1] ?? 0;
      const down = next[j] ?? 0;
      const right = row[j + 1] ?? 0;
      row[j] = a[i] === b[j] ? diagonal + 1 : Math.max(down, right);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldNo = startLine;
  let newNo = startLine;
  while (i < a.length && j < b.length) {
    const left = a[i] ?? "";
    const right = b[j] ?? "";
    if (left === right) {
      out.push({ kind: "ctx", oldNo, newNo, text: left });
      i += 1; j += 1; oldNo += 1; newNo += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      out.push({ kind: "del", oldNo, text: left });
      i += 1; oldNo += 1;
    } else {
      out.push({ kind: "add", newNo, text: right });
      j += 1; newNo += 1;
    }
  }
  while (i < a.length) { out.push({ kind: "del", oldNo, text: a[i] ?? "" }); i += 1; oldNo += 1; }
  while (j < b.length) { out.push({ kind: "add", newNo, text: b[j] ?? "" }); j += 1; newNo += 1; }
  return out;
}
