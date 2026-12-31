import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { APPROVE_PLAN } from "../../src/agent/modes.ts";
import type { Edit } from "../../src/fs/undo.ts";
import { undo } from "../../src/fs/undo.ts";
import { deltaProblems, merge, parseTasks, tick } from "../../src/spec/openspec.ts";
import { specTools } from "../../src/tools/spec.ts";
import type { Question, ToolContext } from "../../src/tools/types.ts";

const purpose = "Lets people pick the look of the pages and keeps their choice for later.";
const requirement = (name: string, text = "The system SHALL do it.") => `### Requirement: ${name}\n\n${text}\n\n#### Scenario: Works\n\n- **WHEN** it is used\n- **THEN** it happens\n`;
const main = `# ui Specification\n\n## Purpose\n\n${purpose}\n\n## Requirements\n\n${requirement("Theme")}\n${requirement("Old way")}\n## Notes\n\nKeep me.\n`;

test("合并：先改名、删除，再修改、追加，别的内容不动", () => {
  const delta = `## ADDED Requirements\n\n${requirement("Contrast")}\n## MODIFIED Requirements\n\n${requirement("Look", "The system MUST remember it.")}\n## REMOVED Requirements\n\n### Requirement: Old way\n**Reason**: unused\n\n## RENAMED Requirements\n\n- FROM: \`### Requirement: Theme\`\n- TO: \`### Requirement: Look\`\n`;
  expect(deltaProblems("ui", delta, main)).toEqual([]);
  const merged = merge("ui", main, delta);
  expect(merged.match(/^### .*/gm)).toEqual(["### Requirement: Look", "### Requirement: Contrast"]);
  expect(merged).toContain("MUST remember it");
  expect(merged).toContain("## Notes\n\nKeep me.");
  expect(merged.startsWith("# ui Specification\n\n## Purpose\n\n" + purpose)).toBe(true);
});

test("不合格式的说清哪里不对", () => {
  const bad = (text: string) => deltaProblems("ui", text, main).join("\n");
  expect(bad("随便写写")).toContain("needs ## ADDED");
  expect(bad("## ADDED Requirements\n\n### Requirement: A\n\nIt should work.\n")).toMatch(/SHALL or MUST[\s\S]*at least one "#### Scenario/);
  expect(bad("## ADDED Requirements\n\n" + requirement("Theme"))).toContain("Use MODIFIED");
  expect(bad("## MODIFIED Requirements\n\n" + requirement("theme"))).toContain("must match exactly");
  expect(deltaProblems("ui", "## ADDED Requirements\n\n" + requirement("A"), undefined).join()).toContain("## Purpose");
  expect(bad("## REMOVED Requirements\n\n### Requirement: Theme\n\n### Requirement: Old way\n")).toContain("Keep at least one");
  // 代码块里的标题不算。
  expect(bad("```\n## ADDED Requirements\n" + requirement("A") + "```\n")).toContain("needs ## ADDED");
});

test("任务打勾只动那个框", () => {
  const text = "# Tasks\n\n## 1. A\n\n- [ ] 1.1 One [x] here\n- [x] 1.2 Two\n- [ ] 1.10 Ten\n- plain\n";
  expect(tick(text, ["1.1"], true)).toBe(text.replace("[ ] 1.1", "[x] 1.1"));
  expect(parseTasks(text)).toEqual([{ id: "1.1", title: "One [x] here", done: false }, { id: "1.2", title: "Two", done: true }, { id: "1.10", title: "Ten", done: false }]);
});

const change = {
  change: "add-theme", proposal: "# Proposal\n\n## Why\n\nToo bright.\n\n## What Changes\n\n- A switch",
  specs: [{ capability: "ui/theme", content: `# Spec Delta\n\n## Purpose\n\n${purpose}\n\n## ADDED Requirements\n\n${requirement("Theme")}` }], tasks: "# Tasks\n\n## 1. Theme\n\n- [ ] 1.1 Store it\n- [ ] 1.2 Show it",
};
function setup(answer: string | undefined = APPROVE_PLAN) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "spec-")));
  const asked: Question[] = [];
  const edits: Edit[] = [];
  const ctx: ToolContext = { workspaceRoot: root, fileState: new Map(), signal: new AbortController().signal, edits, ask: async question => { asked.push(question); return answer; } };
  const run = async (name: string, input: object) => {
    const tool = specTools().find(item => item.name === name)!;
    const args = tool.schema.parse(input);
    return await tool.check?.(args, ctx) ?? await tool.execute(args, ctx);
  };
  return { root, ctx, asked, edits, run, text: (path: string) => readFileSync(join(root, path), "utf8") };
}

test("从提案到归档：批准前不写文件，做完才能收尾", async () => {
  const no = setup("改成三种主题");
  expect((await no.run("propose_spec", change)).content).toContain("改成三种主题");
  expect(existsSync(join(no.root, "openspec"))).toBe(false);

  const t = setup();
  expect((await t.run("propose_spec", { ...change, proposal: "没有标题", tasks: "- 做" })).content).toMatch(/"## Why"[\s\S]*tasks needs/);
  expect((await t.run("propose_spec", { ...change, tasks: "- [ ]  1.1 Store it\n- [ ] Write the docs" })).content).toMatch(/these do not: Write the docs$/);
  expect(t.asked).toHaveLength(0);
  expect((await t.run("propose_spec", change)).isError).toBeUndefined();
  expect(t.asked[0]!.pages!.map(page => page.path)).toEqual(["proposal.md", "specs/ui/theme/spec.md", "tasks.md"]);
  expect(t.text("openspec/changes/add-theme/.openspec.yaml")).toMatch(/^schema: spec-driven\ncreated: \d{4}-/);

  expect((await t.run("finish_spec", { change: "add-theme" })).content).toBe("Still open: 1.1 Store it; 1.2 Show it");
  expect((await t.run("update_spec", { change: "add-theme", done: ["1.1"] })).content).toBe("1/2 done. Next:\n- 1.2 Show it");
  expect((await t.run("update_spec", { change: "add-theme", done: ["9"] })).isError).toBe(true);
  await t.run("update_spec", { change: "add-theme", done: ["1.2"] });
  const done = await t.run("finish_spec", { change: "add-theme" });
  expect(done.content).toContain("openspec/specs/ui/theme/spec.md: new, 1 added");
  expect(existsSync(join(t.root, "openspec/changes/add-theme"))).toBe(false);
  expect(t.text("openspec/specs/ui/theme/spec.md")).toContain(`## Purpose\n\n${purpose}\n\n## Requirements\n\n### Requirement: Theme`);
  const day = new Date().toLocaleDateString("sv-SE");
  expect(t.text(`openspec/changes/archive/${day}-add-theme/tasks.md`)).toContain("[x] 1.2");
});

test("改提案时去掉的规格不会悄悄并进去", async () => {
  const t = setup();
  await t.run("propose_spec", change);
  const other = { ...change, specs: [{ ...change.specs[0]!, capability: "ui/look" }] };
  expect((await t.run("propose_spec", other)).content).toContain("openspec/changes/add-theme/specs/ui/theme/spec.md is left from an earlier version");
  expect(t.asked).toHaveLength(1);
  rmSync(join(t.root, "openspec/changes/add-theme/specs/ui/theme"), { recursive: true });
  expect((await t.run("propose_spec", other)).isError).toBeUndefined();
});

test("撤销能把提案的文件都收回，名字和链接不能跑到别处", async () => {
  const t = setup();
  await t.run("propose_spec", change);
  expect([...undo(t.edits, t.ctx).values()].every(Boolean)).toBe(true);
  expect(existsSync(join(t.root, "openspec/changes/add-theme/proposal.md"))).toBe(false);
  for (const name of ["../x", "archive", "Add_X", "a/b"]) await expect(t.run("propose_spec", { ...change, change: name })).rejects.toThrow();
  const other = setup();
  const outside = mkdtempSync(join(tmpdir(), "outside-"));
  symlinkSync(outside, join(other.root, "openspec"));
  await expect(other.run("propose_spec", change)).rejects.toThrow();
  expect(existsSync(join(outside, "changes"))).toBe(false);
});
