/** The OpenSpec file format (https://github.com/Fission-AI/OpenSpec): requirements, change deltas and how a finished change is merged. */

export interface Requirement { name: string; body: string }
export interface Delta { purpose: string; added: Requirement[]; modified: Requirement[]; removed: Requirement[]; renamed: { from: string; to: string }[] }
export interface Task { id: string; title: string; done: boolean }

const same = (name: string) => name.replace(/\s+/g, " ").trim();

/** Splits at headings of one level, leaving code blocks alone. The first part has no title. */
function split(text: string, level: 2 | 3) {
  const heading = new RegExp(`^#{${level}} (?!#)(.+?)\\s*$`);
  const parts: { title: string; lines: string[] }[] = [{ title: "", lines: [] }];
  let fence = "";
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? "";
    if (!fence && mark) fence = mark;
    else if (fence && mark.startsWith(fence)) fence = "";
    const title = fence ? undefined : heading.exec(line)?.[1];
    if (title) parts.push({ title, lines: [] });
    else parts.at(-1)!.lines.push(line);
  }
  return parts.map(({ title, lines }) => ({ title, text: lines.join("\n") }));
}

function requirements(text: string): Requirement[] {
  return split(text, 3).flatMap(({ title, text }) => {
    const name = /^Requirement:\s*(.+)$/i.exec(title)?.[1];
    return name ? [{ name: same(name), body: text.trim() }] : [];
  });
}

export function parseDelta(text: string): Delta {
  const sections = new Map(split(text, 2).map(({ title, text }) => [title.toLowerCase(), text]));
  const get = (kind: string) => requirements(sections.get(kind + " requirements") ?? "");
  const renames = [...(sections.get("renamed requirements") ?? "").matchAll(/^\s*-?\s*(FROM|TO):\s*`?(?:### )?Requirement:\s*(.+?)`?\s*$/gim)];
  const renamed = renames.flatMap(([, kind, name], i) => kind!.toUpperCase() === "FROM" && renames[i + 1]?.[1]!.toUpperCase() === "TO" ? [{ from: same(name!), to: same(renames[i + 1]![2]!) }] : []);
  return { purpose: (sections.get("purpose") ?? "").trim(), added: get("added"), modified: get("modified"), removed: get("removed"), renamed };
}

export function parseTasks(text: string): Task[] {
  return [...text.matchAll(/^\s*[-*] \[([^\]]*)\]\s+(\d+(?:\.\d+)*)\.?\s+(.+?)\s*$/gm)].map(([, box, id, title]) => ({ id: id!, title: title!, done: box!.trim().toLowerCase() === "x" }));
}

/** Checkboxes without a number. They could not be ticked off, and a change would close with them open. */
export const unnumbered = (text: string) => [...text.matchAll(/^[ \t]*[-*] \[[^\]]*\][ \t]+(?!\s|\d+(?:\.\d+)*\.?\s)(.+?)\s*$/gm)].map(([, title]) => title!);

export function tick(text: string, ids: readonly string[], done: boolean) {
  return text.replace(/^(\s*[-*] \[)[^\]]*(\]\s+(\d+(?:\.\d+)*)\.?\s)/gm, (line, open: string, rest: string, id: string) => ids.includes(id) ? open + (done ? "x" : " ") + rest : line);
}

/** What is wrong with one delta file. `main` is the current spec, if there is one. */
export function deltaProblems(capability: string, text: string, main: string | undefined): string[] {
  const delta = parseDelta(text);
  const where = `specs/${capability}/spec.md: `;
  const problems: string[] = [];
  const all = [...delta.added, ...delta.modified, ...delta.removed];
  if (!all.length && !delta.renamed.length) problems.push("needs ## ADDED, ## MODIFIED, ## REMOVED or ## RENAMED Requirements, each with ### Requirement: blocks.");
  for (const { name, body } of [...delta.added, ...delta.modified]) {
    const [statement = "", ...scenarios] = body.split(/^#### Scenario:.*$/m);
    if (!/\b(SHALL|MUST)\b/.test(statement)) problems.push(`"${name}" must say what the system SHALL or MUST do, before its first scenario.`);
    if (!scenarios.length) problems.push(`"${name}" needs at least one "#### Scenario: name" with four #.`);
    if (scenarios.some(steps => !/\b(WHEN|GIVEN)\b/.test(steps) || !/\bTHEN\b/.test(steps))) problems.push(`Every scenario of "${name}" needs a WHEN and a THEN step.`);
    if (statement.trim().length > 500) problems.push(`The description of "${name}" is over 500 characters. Split it or move examples into scenarios.`);
  }
  const names = all.map(item => item.name);
  for (const name of new Set(names.filter((name, i) => names.indexOf(name) !== i))) problems.push(`"${name}" appears more than once.`);
  if (main === undefined && delta.purpose.length < 50) problems.push("is new, so it starts with ## Purpose: one or two sentences, 50 characters or more.");
  if (!problems.length) {
    try {
      merge(capability, main, text);
    } catch (error) {
      problems.push((error as Error).message);
    }
  }
  return problems.map(problem => where + problem);
}

/** Applies a delta to the current spec, in the order the format prescribes: renamed, removed, modified, added. */
export function merge(capability: string, main: string | undefined, text: string): string {
  const delta = parseDelta(text);
  const source = main ?? `# ${capability} Specification\n\n## Purpose\n\n${delta.purpose}\n\n## Requirements\n`;
  const sections = split(source, 2);
  const section = sections.find(({ title }) => title.toLowerCase() === "requirements");
  if (!section) throw Error(`openspec/specs/${capability}/spec.md has no ## Requirements section.`);
  const list = requirements(section.text);
  const at = (name: string) => {
    const index = list.findIndex(item => item.name === name);
    if (index < 0) throw Error(`"${name}" is not in openspec/specs/${capability}/spec.md. Requirement names must match exactly.`);
    return index;
  };
  for (const { from, to } of delta.renamed) list[at(from)]!.name = to;
  for (const { name } of delta.removed) list.splice(at(name), 1);
  for (const { name, body } of delta.modified) list[at(name)]!.body = body;
  for (const item of delta.added) {
    if (list.some(({ name }) => name === item.name)) throw Error(`"${item.name}" is already in openspec/specs/${capability}/spec.md. Use MODIFIED.`);
    list.push(item);
  }
  if (!list.length) throw Error(`This would leave openspec/specs/${capability}/spec.md without requirements. Keep at least one.`);
  const intro = split(section.text, 3)[0]!.text.trim();
  section.text = `\n${intro ? intro + "\n\n" : ""}${list.map(({ name, body }) => `### Requirement: ${name}\n\n${body}\n`).join("\n")}`;
  return sections.map(({ title, text }, i) => (title ? `## ${title}\n` : "") + (i < sections.length - 1 ? text.trimEnd() + "\n\n" : text.trimEnd() + "\n")).join("").trimStart();
}
