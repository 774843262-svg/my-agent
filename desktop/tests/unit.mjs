import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

// 用 Vite 读取 TypeScript 源码，不启动网页。
const server = await createServer({ configFile: new URL("../vite.config.ts", import.meta.url).pathname, server: { middlewareMode: true, ws: false }, appType: "custom", logLevel: "error" });
after(() => server.close());
const { parseMarkdown } = await server.ssrLoadModule("/src/lib/markdown.ts");
const { diffLines } = await server.ssrLoadModule("/src/lib/diff.ts");
const { splitVisible } = await server.ssrLoadModule("/src/lib/visibleText.ts");

const kinds = (source) => parseMarkdown(source).map((block) => block.kind);
const marks = (...args) => diffLines(...args).map((line) => ({ add: "+", del: "-", ctx: " " })[line.kind] + line.text);

test("代码块开头带说明文字时能正常解析", () => {
  assert.deepEqual(parseMarkdown('```js title="a b"\nx\n```\nend').map((b) => b.text ?? b.kind), ["x", "paragraph"]);
  assert.equal(parseMarkdown("```js title\nx")[0].lang, "js");
});

test("任意开头的行都能解析完，内容不丢", () => {
  const starts = ["#", "# ", "#### x", "####### x", "```", "``` a b", "```a`b", "-", "- ", "* ", "1.", "1. ", "|", "| a |", "|-|", "---", "***", ">", "  - x", "\t", "**", "[x](", "\u00a0", "#\u00a0"];
  for (const a of starts) for (const b of starts) parseMarkdown(a + "\n" + b + "\nend");
  assert.deepEqual(kinds("```a`b\nend"), ["paragraph"]);
});

test("编号列表被代码块隔开后接着编号，四级标题也是标题", () => {
  assert.deepEqual(parseMarkdown("1. a\n```\nx\n```\n2. b").filter((b) => b.kind === "list").map((b) => b.start), [1, 2]);
  assert.deepEqual(kinds("#### a\n###### b"), ["heading", "heading"]);
});

test("审批对比如实显示新文件和末尾换行", () => {
  assert.deepEqual(marks("", "a\nb\n", 1), ["+a", "+b"]);
  assert.deepEqual(marks("a\n", "", 1), ["-a"]);
  assert.deepEqual(marks("a\n", "b\n", 1), ["-a", "+b"]);
  assert.deepEqual(marks("a\n", "a", 1), [" a", "-"]);
  assert.deepEqual(marks("a", "a\n", 1), [" a", "+"]);
});

test("不可见字符会显示出来", () => {
  assert.equal(splitVisible("a\u202eb\u200b\x1b\n").map((part) => part.text).join(""), "a\\u202eb\\u200b\\u001b\n");
});
