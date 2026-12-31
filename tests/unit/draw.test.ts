import { existsSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { polish } from "../../src/agent/polish.ts";
import type { ChatRequest, LLMClient } from "../../src/llm/types.ts";
import { drawTool } from "../../src/tools/draw.ts";
import type { Picture } from "../../src/tools/draw.ts";

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]);
const good: Picture = { svg: "<svg xmlns='x'><rect/></svg>", png, problems: [], facts: "1 shapes." };
const input = { path: "a", kind: "icon", width: 100, height: 100, design: "一个简单的方形图标，居中，主色 #2b7bff，没有文字", svg: "<svg/>" };

function setup(results: (Picture | { error: string })[]) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "draw-")));
  const ctx = { workspaceRoot: root, fileState: new Map<string, string>(), signal: new AbortController().signal };
  const tool = drawTool(async () => results.shift() ?? good);
  return { root, async run(change: object = {}) {
    const args = tool.schema.parse({ ...input, ...change });
    return await tool.check!(args, ctx) ?? await tool.execute(args, ctx);
  } };
}

test("有问题的稿子退回去改，不打扰用户；改不好时最后一稿照样给，并说明", async () => {
  const bad: Picture = { ...good, problems: ["字超出了画布"] };
  const t = setup([bad, { error: "The script stopped" }, bad, good]);
  expect(await t.run()).toMatchObject({ isError: true, content: expect.stringContaining("Draft 1 was not saved") });
  expect(existsSync(join(t.root, "a.png"))).toBe(false);
  expect((await t.run()).content).toBe("The script stopped");
  expect((await t.run()).content).toContain("Draft 2");
  expect((await t.run()).content).toMatch(/^Saved a\.png[\s\S]*Saved a\.svg/);
  const stuck = setup([bad, bad, bad, bad]);
  for (let i = 0; i < 3; i++) expect((await stuck.run()).isError).toBe(true);
  expect((await stuck.run()).content).toMatch(/Saved a\.png[\s\S]*Still not right[\s\S]*字超出了画布/);
});

test("不覆盖没见过的文件，不存带程序的图", async () => {
  const t = setup([]);
  writeFileSync(join(t.root, "a.svg"), "别人的");
  expect((await t.run()).content).toContain("already exists");
  expect((await t.run({ path: "b.svg", script: "x" })).content).toBe("Give either svg or script.");
  for (const svg of ["<svg><script>1</script></svg>", "<svg onload='x'></svg>", "<html></html>"]) expect((await setup([{ ...good, svg }]).run()).isError).toBe(true);
  expect((await setup([{ ...good, png: Buffer.from("no") }]).run()).isError).toBe(true);
});

const client = (answer: (request: ChatRequest) => string, finishReason = "stop"): LLMClient => ({ async chat(request) { return { message: { role: "assistant", content: answer(request) }, finishReason }; } });
const signal = new AbortController().signal;

test("优化提示词：号码遮住再发，改完还原；漏了就不用这次的结果", async () => {
  let sent = "";
  const counts: object[] = [];
  const text = await polish(client(request => {
    sent = JSON.stringify(request.messages);
    return "<request>给 " + /\[\[phone[^\]]+\]\]/.exec(request.messages[1]!.content!)![0] + " 写一条短信</request>";
  }), "给13800138000发短信", signal, found => counts.push(found));
  expect(text).toBe("给 13800138000 写一条短信");
  expect(sent).not.toContain("13800138000");
  expect(counts).toEqual([{ phone: 1 }]);
  await expect(polish(client(() => "写一条短信"), "给13800138000发短信", signal)).rejects.toThrow("漏掉");
  await expect(polish(client(() => "半句", "length"), "写", signal)).rejects.toThrow("完整");
});
