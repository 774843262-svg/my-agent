import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import ExcelJS from "exceljs";
import { expect, it } from "vitest";
import { parse, plain, spans } from "../../src/documents/markdown.ts";
import { slideProblem } from "../../src/documents/write.ts";
import { documentTools } from "../../src/tools/documents.ts";
import { temp } from "./temp.ts";

function setup() {
  const ctx = temp();
  const tools = documentTools();
  const run = async (name: string, args: Record<string, unknown>) => {
    const tool = tools.find(item => item.name === name)!;
    return await tool.check?.(args as never, ctx) ?? tool.execute(args as never, ctx);
  };
  const part = (file: string, name: string) => execFileSync("/usr/bin/unzip", ["-p", ctx.path(file), name], { encoding: "utf8" });
  const names = (file: string) => execFileSync("/usr/bin/unzip", ["-Z1", ctx.path(file)], { encoding: "utf8" }).trim().split("\n");
  return { ctx, run, part, names };
}

/** A plain grey picture, valid down to its checksums. */
function png(width: number, height: number) {
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE((body.reduce((crc, byte) => table[(crc ^ byte) & 255]! ^ (crc >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0);
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8;
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.alloc((width + 1) * height, 0))), chunk("IEND", Buffer.alloc(0))]);
}

it("reads lists, fences, escapes and tables the way people write them", () => {
  const items = (text: string) => parse(text).flatMap(block => block.kind === "item" ? [[block.depth, block.number, block.list, plain(block.spans)]] : []);
  expect(items("- A\n    - B\n      - C\n        - D\n- E").map(([depth]) => depth)).toEqual([0, 1, 2, 3, 0]);
  expect(items("3. A\n1. B")).toEqual([[0, 3, 1, "A"], [0, 4, 1, "B"]]);
  // A list of another kind, or text in between, starts a new count.
  expect(items("1. A\n- B\n1. C").map(([, number, list]) => [number, list])).toEqual([[1, 1], [0, 2], [1, 3]]);
  expect(items("1. A\n\n中间\n\n1. B").map(([, number]) => number)).toEqual([1, 1]);
  expect(items("1. A\n   接着说")).toEqual([[0, 1, 1, "A 接着说"]]);
  expect(parse("````\nx\n```\ny\n````\n# Next").map(block => block.kind)).toEqual(["code", "heading"]);
  const [table, heading] = parse("a|b\n---|---\nx|y\\|\n# A | B");
  expect(table).toMatchObject({ kind: "table", rows: [[[{ text: "a" }], [{ text: "b" }]], [[{ text: "x" }], [{ text: "y|" }]]] });
  expect(heading).toMatchObject({ kind: "heading" });
  expect(parse("名|数\n---|---\n甲|1,200\n乙|-3.5%")[0]).toMatchObject({ align: ["left", "right"] });
  expect(spans("\\*x\\* **a *b* c** [站](https://e.org) `*` 2*3*4")).toEqual([
    { text: "*x* " }, { text: "a ", bold: true }, { text: "b", bold: true, italic: true }, { text: " c", bold: true }, { text: " " },
    { text: "站", url: "https://e.org" }, { text: " " }, { text: "*", code: true }, { text: " 2*3*4" },
  ]);
});

it("writes real links, separate numbering and pictures that fit the page", async () => {
  const { ctx, run, part } = setup();
  writeFileSync(ctx.path("tall.png"), png(80, 2400));
  writeFileSync(ctx.path("cut.png"), png(80, 80).subarray(0, 40));
  await run("create_document", { path: "a.docx", markdown: "# 标题\n\n[站](https://example.org)\n\n5. 五\n6. 六\n\n说明\n\n1. 一\n\n![图](tall.png)\n\na\u000bb" });
  expect(part("a.docx", "word/_rels/document.xml.rels")).toContain('Target="https://example.org" TargetMode="External"');
  expect(part("a.docx", "word/numbering.xml")).toContain('<w:start w:val="5"/>');
  const document = part("a.docx", "word/document.xml");
  expect(Number(/<wp:extent cx="\d+" cy="(\d+)"/.exec(document)![1]) / 12700).toBeLessThan(697);
  expect(new Set([...document.matchAll(/<w:numId w:val="(\d+)"/g)].map(match => match[1])).size).toBe(2);
  // A title keeps the weight of its style.
  expect(document).not.toContain('<w:b w:val="false"/>');
  expect(await run("create_document", { path: "b.docx", markdown: "![图](cut.png)" })).toMatchObject({ isError: true, content: expect.stringContaining("cut.png") });
});

it("keeps numbers, times and long text readable in Excel", async () => {
  const { ctx, run, part } = setup();
  await run("create_spreadsheet", { path: "a.xlsx", sheets: [
    { name: "数据", rows: [["项", "数", "时间"], ["甲", 0, 0.5], ["乙", 3, 45292.5], ["合计", "=SUM(B2:B3)", null]], formats: [null, null, "yyyy-mm-dd hh:mm"] },
    { name: "备注", rows: [["说明"], ["第一行\n第二行"], ["很".repeat(60)], ["=数据!B4*2"], ["=VLOOKUP(1,A1:A2,1)"]] },
  ] });
  const { content } = await run("read_document", { path: "a.xlsx" });
  expect(content).toContain("3 (=SUM(B2:B3))");
  expect(content).toContain("2024-01-01 12:00");
  expect(content).toContain("6 (=数据!B4*2)");
  expect(content).toMatch(/\t \(=VLOOKUP/);
  await run("create_spreadsheet", { path: "b.xlsx", sheets: [{ name: "t", header: false, rows: [[0.5]], formats: ["hh:mm"] }] });
  expect((await run("read_document", { path: "b.xlsx" })).content).toContain("12:00");
  expect(part("a.xlsx", "xl/styles.xml")).toContain('wrapText="1"');
  expect(readFileSync(ctx.path("a.xlsx")).length).toBeGreaterThan(1000);
});

it("tells the agent what its formulas work out to", async () => {
  const { ctx, run } = setup();
  const { content } = await run("create_spreadsheet", { path: "a.xlsx", sheets: [{ name: "表", rows: [["项", "数", "占比"], ["甲", 3, "=B2/$B$4"], ["乙", 1, "=B3/$B$9"], ["合计", "=SUM(B2:B3)", "=VLOOKUP(1,A1:B2,2)"]] }] });
  expect(content).toContain("表!C2=0.75, 表!C3=#DIV/0! (=B3/$B$9), 表!B4=4");
  expect(content).toContain("Not worked out here: 表!C4");
  await run("create_spreadsheet", { path: "b.xlsx", sheets: [{ name: "表", rows: [["项", "数"], ["甲", 3], ["占比", "=B2/4"]], cellFormats: { "B3": "0.0%" } }] });
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(ctx.path("b.xlsx"));
  expect([2, 3].map(row => book.worksheets[0]!.getCell(row, 2).numFmt)).toEqual([undefined, "0.0%"]);
  // Another program may drop the results. They are worked out again for reading.
  book.worksheets[0]!.getCell("B3").value = { formula: "B2/4" } as ExcelJS.CellValue;
  await book.xlsx.writeFile(ctx.path("c.xlsx"));
  expect((await run("read_document", { path: "c.xlsx" })).content).toContain("0.75 (=B2/4)");
});

it("keeps chart zeros and reads the numbers of a chart back", async () => {
  const { ctx, run, part, names } = setup();
  const chart = { type: "bar", labels: ["一月", "二月"], series: [{ name: "华东", values: [0, 5] }] };
  await run("create_slides", { path: "a.pptx", subtitle: "副标题", slides: [{ title: "封面\u000b标题", notes: "a\u000bb" }, { title: "图", bullets: ["一条\n两行"], chart }, { title: "表", table: [["A", "B"], ["1"]] }, { title: "要点", bullets: ["甲", "乙"] }] });
  const { content } = await run("read_document", { path: "a.pptx" });
  expect(content).toContain("[Chart] 华东: 一月=0, 二月=5");
  expect(content).toContain("副标题");
  const book = names("a.pptx").find(name => name.endsWith(".xlsx"))!;
  const inner = join(ctx.workspaceRoot, "inner.xlsx");
  writeFileSync(inner, execFileSync("/usr/bin/unzip", ["-p", ctx.path("a.pptx"), book]));
  expect(part("inner.xlsx", "xl/worksheets/sheet1.xml")).toContain('<c r="B2"><v>0</v></c>');
  // The package names only parts that exist, and every part is well-formed.
  const parts = new Set(names("a.pptx"));
  for (const [, name] of part("a.pptx", "\\[Content_Types\\].xml").matchAll(/PartName="\/([^"]+)"/g)) expect(parts).toContain(name);
  for (const name of parts) if (/\.(xml|rels)$/.test(name)) execFileSync("/usr/bin/xmllint", ["--noout", "-"], { input: part("a.pptx", name.replaceAll("[", "\\[")) });
  expect(part("a.pptx", "ppt/slides/slide3.xml").match(/<a:tc>|<a:tc /g)).toHaveLength(4);
});

it("says what to change when a slide cannot work", () => {
  const bar = { type: "bar" as const, labels: ["A", "B"], series: [{ name: "S", values: [1, 2] }] };
  expect(slideProblem([{ title: "T", bullets: ["短"], chart: bar }])).toBeUndefined();
  expect(slideProblem([{ title: "T", chart: bar, table: [["x"]] }])).toContain("not both");
  expect(slideProblem([{ title: "T", chart: { ...bar, labels: ["A"] } }])).toContain("2 values for 1 labels");
  expect(slideProblem([{ title: "T", chart: { ...bar, type: "pie", series: [...bar.series, ...bar.series] } }])).toContain("pie");
  expect(slideProblem([{ title: "T", table: [["A"], ["1", "2"]] }])).toContain("row 2");
  expect(slideProblem([{ title: "T", table: [["A"], ["x\n".repeat(30)]] }])).toContain("too tall");
  expect(slideProblem([{ title: "T", bullets: ["字".repeat(500), "字".repeat(500)], chart: bar }])).toContain("too much text");
  expect(slideProblem([{ title: "T" }], "a\nb\nc\nd")).toContain("three lines");
});
