import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createServer } from "vite";

// 用 Vite 读取 TypeScript 源码，不启动网页。
const server = await createServer({ configFile: new URL("../vite.config.ts", import.meta.url).pathname, server: { middlewareMode: true, ws: false }, appType: "custom", logLevel: "error" });
after(() => server.close());
const { parseMarkdown } = await server.ssrLoadModule("/src/lib/markdown.ts");
const { diffLines } = await server.ssrLoadModule("/src/lib/diff.ts");
const { splitVisible } = await server.ssrLoadModule("/src/lib/visibleText.ts");

const { advance, pieces, tidy } = await server.ssrLoadModule("/src/lib/stream.ts");
const { createSpeaker, sentences, spoken } = await server.ssrLoadModule("/src/lib/speech.ts");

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

test("朗读前去掉格式、代码、网址和占位符", () => {
  assert.equal(spoken("## 结论\n\n- **退款**有问题，见 [说明](https://a.example/b)\n\n```js\nconst a = 1;\n```\n\n电话 [[phone:1:ab12]]，官网 https://a.example/x?y=1。", "zh"),
    "结论\n退款有问题，见 说明\n（这里有一段代码。）\n电话 已遮住的内容，官网 链接。");
  assert.equal(spoken("| 项目 | 数量 |\n| --- | ---: |\n| 苹果 | 3 |", "zh"), "项目，数量。\n苹果，3。");
  assert.equal(spoken("a_b_c 和 2 * 3 * 4，`npm test`", "zh"), "a_b_c 和 2 * 3 * 4，npm test");
  assert.equal(spoken("```\n没写完", "en"), "(Code left out.)");
});

test("朗读按句分开，太长的再拆，一个字不少", () => {
  assert.deepEqual(sentences("第一句。第二句！版本 1.25 发布了\n---"), ["第一句。", "第二句！", "版本 1.25 发布了"]);
  const long = "很长的话，".repeat(100);
  assert.ok(sentences(long).every((part) => part.length <= 160));
  assert.equal(sentences(long).join(""), long);
});

test("换速度和暂停都从念到的地方接着来，念完自己停", () => {
  const said = [];
  const synth = { getVoices: () => [{ name: "Tingting", voiceURI: "t", lang: "zh-CN", localService: true }, { name: "Samantha", voiceURI: "s", lang: "en-US", localService: true }], cancel() {}, speak: (line) => said.push(line) };
  const speaker = createSpeaker(synth, (text) => ({ text }));
  speaker.start("今天天气很好。明天下雨。", "zh");
  assert.equal(said[0].voice.name, "Tingting");
  said[0].onboundary({ charIndex: 4 });
  speaker.setRate(1.5);
  assert.deepEqual([said[1].text, said[1].rate], ["很好。", 1.5]);
  said[0].onend();
  assert.equal(speaker.get().now.at, 0);
  speaker.toggle();
  speaker.toggle();
  assert.equal(said[2].text, "很好。");
  said[2].onend();
  assert.equal(said[3].text, "明天下雨。");
  said[3].onend();
  assert.equal(speaker.get().now, undefined);
  speaker.start("```\n```", "zh");
  speaker.start("Hello there.", "en");
  assert.equal(said.at(-1).voice.name, "Samantha");
  said.at(-1).onerror();
  assert.equal(speaker.get().now.problem, true);
});

test("写到一半的格式先补全，看不出是什么的先不显示", () => {
  const cases = { "a **b": "a **b**", "a **": "a ", "a *": "a ", "a **b*": "a **b**", "用 `x": "用 `x`", "用 `": "用 ", "a\n- ": "a\n", "a\n1": "a\n", "a\n##": "a\n", "| 甲 | 乙": "", "| 甲 |\n| -": "| 甲 |\n| -", "见 [说明](https://a": "见 说明", "电话 [[phone:1:a": "电话 ", "a\n``": "a\n", "```js\nx = `1": "```js\nx = `1", "```js\nx\n``": "```js\nx\n", "`**` 和": "`**` 和", "2 * 3": "2 * 3" };
  for (const [from, to] of Object.entries(cases)) assert.equal(tidy(from), to, from);
});

test("流式显示：每一步只往前，格式符号不闪，分段前面不变", () => {
  const text = "## 结论\n\n这是 **重点** 和 `code`，见 [说明](https://a.example)。\n\n| 甲 | 乙 |\n| --- | --- |\n| 1 | **2** |\n\n1. 一\n2. *二*\n\n```js\nlet a = 1;\n```\n";
  const plain = (source) => JSON.stringify(parseMarkdown(source));
  for (let at = 0; at <= text.length; at++) assert.doesNotMatch(plain(tidy(text.slice(0, at))), /\*|`|\]\(|#/, text.slice(0, at));
  const line = "先看 agent 的动作，然后 check it";
  for (let at = 1; at < line.length; at++) { const [a, b] = [pieces(line.slice(0, at)), pieces(line)]; assert.equal(a.join(""), line.slice(0, at)); assert.deepEqual(a.slice(0, -1), b.slice(0, a.length - 1)); }
  let shown = 0, frames = 0;
  while (shown < 400) { const next = advance(shown, 400, 16, false); assert.ok(next > shown); shown = next; frames++; }
  assert.ok(frames > 10 && frames < 60, String(frames));
});

test("内置能力详情里的工具和真正的工具一致", async () => {
  const { FEATURE_NOTES } = await server.ssrLoadModule("/src/lib/plugins.ts");
  const from = async (file) => import(new URL("../../src/tools/" + file + ".ts", import.meta.url));
  const names = (list) => list.map((tool) => tool.name).sort();
  const real = {
    draw: [(await from("draw")).drawTool(async () => ({ error: "" }))], spec: (await from("spec")).specTools(), documents: (await from("documents")).documentTools(async () => {}),
    code: [(await from("run-code")).runCode("")], browser: (await from("browser")).browserTools({}), computer: (await from("computer")).computerTools(),
  };
  for (const [id, tools] of Object.entries(real)) assert.deepEqual(FEATURE_NOTES[id].tools.map(([name]) => name).sort(), names(tools), id);
});
