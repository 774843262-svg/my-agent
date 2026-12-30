import { AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, HeadingLevel, ImageRun, LevelFormat, LineRuleType, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType } from "docx";
import type { ParagraphChild } from "docx";
import ExcelJS from "exceljs";
import pptxgen from "pptxgenjs";
import { evaluate } from "./formula.ts";
import { clean, parse, plain, spans } from "./markdown.ts";
import type { Block, Span } from "./markdown.ts";

/** Loads an image the document refers to. It throws when the path is not allowed. */
export type LoadImage = (path: string) => { data: Buffer; type: "png" | "jpg"; width: number; height: number };

const font = { ascii: "Calibri", hAnsi: "Calibri", eastAsia: "Microsoft YaHei", cs: "Calibri" };
const mono = { ascii: "Menlo", hAnsi: "Menlo", eastAsia: "Microsoft YaHei", cs: "Menlo" };
const ink = "14213D";
const blue = "1F66F0";
// Text area of an A4 page with one inch margins, in twentieths of a point and in pixels.
const PAGE = 9026;
const PICTURE = { width: 600, height: 860 };
const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6] as const;
const align = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT };

/** Latin letters count one, Chinese characters two. */
export const measure = (text: string) => Math.max(...text.split("\n").map(line => line.replace(/[\u2e80-\uffff]/g, "xx").length));

/** Shares the width by content, so that a column of short numbers does not take as much as a column of sentences. */
function columns(rows: string[][], total: number) {
  const need = rows[0]!.map((_, n) => Math.min(40, Math.max(7, ...rows.map(row => measure(row[n] ?? "")))) + 3);
  const sum = need.reduce((a, b) => a + b, 0);
  return need.map(width => Math.floor(total * width / sum));
}

const run = ({ text, code, italic, bold }: Span, extra: { bold?: boolean; link?: boolean } = {}) => text.split("\n").map((part, i) => new TextRun({
  text: part, ...(i && { break: 1 }), ...((bold || extra.bold) && { bold: true }), ...(italic && { italics: true }),
  ...(code && { font: mono, size: 20, shading: { type: ShadingType.CLEAR, fill: "EEF2F8" } }), ...(extra.link && { color: blue, underline: {} }),
}));
const runs = (list: Span[], bold = false): ParagraphChild[] => list.flatMap((span): ParagraphChild[] => span.url
  ? [new ExternalHyperlink({ link: span.url, children: run(span, { bold, link: true }) })] : run(span, { bold }));

export async function docx(markdown: string, image: LoadImage): Promise<Buffer> {
  const line = { style: BorderStyle.SINGLE, size: 4, color: "DCE3EE" };
  const none = { style: BorderStyle.NONE, size: 0, color: "auto" };
  const blocks = parse(markdown);
  const lists = new Map<number, { ordered: boolean; start: number; depth: number }>();
  const children = blocks.flatMap((block, index): (Paragraph | Table)[] => {
    switch (block.kind) {
      case "heading": return [new Paragraph({
        heading: levels[block.level - 1]!, children: runs(block.spans),
        // The document title gets a rule under it.
        ...(!index && block.level === 1 && { spacing: { before: 0, after: 260 }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, space: 10, color: blue } } }),
      })];
      case "paragraph": return [new Paragraph({ spacing: { after: 160, line: 350 }, children: runs(block.spans) })];
      case "quote": return [new Paragraph({ indent: { left: 240 }, spacing: { after: 140, line: 340 }, shading: { type: ShadingType.CLEAR, fill: "F3F7FF" }, border: { left: { style: BorderStyle.SINGLE, size: 24, space: 10, color: "7FB0FF" } }, children: runs(block.spans) })];
      case "item": {
        if (!lists.has(block.list)) lists.set(block.list, { ordered: block.ordered, start: block.number, depth: block.depth });
        return [new Paragraph({ numbering: { reference: "list" + block.list, level: block.depth }, spacing: { after: 80, line: 330 }, children: runs(block.spans) })];
      }
      case "code": return [new Paragraph({
        shading: { type: ShadingType.CLEAR, fill: "F4F6FA" }, spacing: { before: 60, after: 180, line: 280, lineRule: LineRuleType.AUTO }, indent: { left: 120, right: 120 },
        children: block.text.split("\n").map((text, i) => new TextRun({ text, font: mono, size: 18, ...(i && { break: 1 }) })),
      })];
      case "image": {
        const { data, type, width, height } = image(block.path);
        const scale = Math.min(1, PICTURE.width / width, PICTURE.height / height);
        return [
          new Paragraph({ alignment: AlignmentType.CENTER, keepNext: !!block.alt, spacing: { before: 80, after: block.alt ? 60 : 180 }, children: [new ImageRun({ type, data, transformation: { width: Math.round(width * scale), height: Math.round(height * scale) }, altText: { name: block.alt || "image", title: block.alt, description: block.alt } })] }),
          ...(block.alt ? [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: block.alt, size: 19, color: "667085" })] })] : []),
        ];
      }
      case "break": return [new Paragraph({ border: { bottom: line }, spacing: { after: 200 } })];
      case "table": {
        const widths = columns(block.rows.map(row => row.map(plain)), PAGE);
        return [new Table({
          width: { size: PAGE, type: WidthType.DXA }, columnWidths: widths,
          borders: { top: { ...line, size: 8, color: "9DBDF5" }, bottom: { ...line, size: 8, color: "9DBDF5" }, left: none, right: none, insideHorizontal: line, insideVertical: none },
          rows: block.rows.map((row, i) => new TableRow({ tableHeader: !i, cantSplit: true, children: row.map((cell, n) => new TableCell({
            width: { size: widths[n]!, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, margins: { top: 90, bottom: 90, left: 130, right: 130 },
            ...((!i || i % 2 === 0) && { shading: { type: ShadingType.CLEAR, fill: i ? "F8FAFD" : "E6EFFF" } }),
            children: [new Paragraph({ alignment: align[block.align[n]!], children: runs(cell, !i) })],
          })) })),
        }), new Paragraph({ spacing: { after: 120 } })];
      }
    }
  });
  const heading = (size: number, before: number, color = ink) => ({ run: { font, size, bold: true, color }, paragraph: { spacing: { before, after: 130 }, keepNext: true } });
  return Packer.toBuffer(new Document({
    styles: { default: {
      document: { run: { font, size: 22, color: "1D2433" } },
      heading1: heading(38, 360), heading2: heading(29, 320), heading3: heading(25, 240), heading4: heading(23, 200), heading5: heading(22, 180), heading6: heading(22, 180, "475467"),
    } },
    numbering: { config: [...lists].map(([list, { ordered, start, depth }]) => ({ reference: "list" + list, levels: [0, 1, 2, 3].map(level => ({
      level, start: level === depth ? start : 1, format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET, text: ordered ? "%" + (level + 1) + "." : "•◦▪•"[level]!,
      alignment: AlignmentType.LEFT, style: { run: { color: blue }, paragraph: { indent: { left: 460 + level * 420, hanging: 320 } } },
    })) })) },
    sections: [{ children, footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ size: 18, color: "98A2B3", children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES] })] })] }) } }],
  }));
}

const escape = (text: string) => text.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const inline = (list: Span[]) => list.map(({ text, bold, italic, code, url }) => {
  let body = escape(text);
  if (code) body = `<code>${body}</code>`;
  if (italic) body = `<i>${body}</i>`;
  if (bold) body = `<b>${body}</b>`;
  return url ? `<a href="${escape(url)}">${body}</a>` : body;
}).join("");

/** A page to print as PDF. It holds no scripts and loads nothing from outside itself. */
export function html(markdown: string, image: LoadImage) {
  const body = parse(markdown).map((block: Block) => {
    switch (block.kind) {
      case "heading": return `<h${block.level}>${inline(block.spans)}</h${block.level}>`;
      case "paragraph": return `<p>${inline(block.spans)}</p>`;
      case "quote": return `<blockquote>${inline(block.spans)}</blockquote>`;
      case "item": return `<div class="li" style="margin-left:${block.depth * 1.6 + 1.5}em"><span>${block.ordered ? block.number + "." : "•"}</span>${inline(block.spans)}</div>`;
      case "code": return `<pre>${escape(block.text)}</pre>`;
      case "break": return "<hr>";
      case "image": {
        const { data, type } = image(block.path);
        return `<figure><img alt="${escape(block.alt)}" src="data:image/${type === "jpg" ? "jpeg" : type};base64,${data.toString("base64")}">${block.alt && `<figcaption>${escape(block.alt)}</figcaption>`}</figure>`;
      }
      case "table": {
        const row = (cells: Span[][], tag: string) => `<tr>${cells.map((cell, n) => `<${tag} class="${block.align[n]}">${inline(cell)}</${tag}>`).join("")}</tr>`;
        return `<table${block.rows[0]!.length > 8 ? ' class="wide"' : ""}><thead>${row(block.rows[0]!, "th")}</thead><tbody>${block.rows.slice(1).map(cells => row(cells, "td")).join("")}</tbody></table>`;
      }
    }
  }).join("\n");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>
body{font:11pt/1.75 -apple-system,"PingFang SC",sans-serif;color:#1d2433;margin:0;overflow-wrap:anywhere}h1{font-size:22pt;line-height:1.35;margin:1.2em 0 .7em}h1:first-of-type{margin-top:0;padding-bottom:.45em;border-bottom:2px solid #1f66f0}h2{font-size:15.5pt;margin:1.6em 0 .5em}h3{font-size:13pt;margin:1.4em 0 .4em}h4,h5,h6{font-size:11.5pt;margin:1.2em 0 .3em}
h1,h2,h3,h4,h5,h6{color:#14213d;break-after:avoid}p{margin:.55em 0}a{color:#1f66f0;text-decoration:none}.li{position:relative;margin:.3em 0}.li span{position:absolute;right:100%;margin-right:.5em;color:#1f66f0;font-weight:600;white-space:nowrap}
table{border-collapse:collapse;width:100%;margin:1.1em 0;font-size:10pt;border-block:1.5px solid #9dbdf5}th,td{border-bottom:1px solid #e3e9f2;padding:7px 11px;vertical-align:top}th{background:#e6efff;color:#14213d}tbody tr:nth-child(even){background:#f8fafd}.left{text-align:left}.center{text-align:center}.right{text-align:right;font-variant-numeric:tabular-nums}.wide{font-size:7.5pt}.wide th,.wide td{padding:4px 5px}thead{display:table-header-group}tr,figure,pre{break-inside:avoid}
pre{background:#f4f6fa;border-radius:8px;padding:11px 14px;font:9pt/1.55 Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}code{font:.9em Menlo,monospace;background:#eef2f8;border-radius:4px;padding:.1em .35em}
blockquote{margin:.9em 0;padding:.5em 1em;border-left:3px solid #7fb0ff;border-radius:0 8px 8px 0;background:#f3f7ff;color:#344054}figure{margin:1.1em 0;text-align:center}img{max-width:100%;max-height:235mm}figcaption{font-size:9.5pt;color:#667085}hr{border:0;border-top:1px solid #dce3ee;margin:1.6em 0}</style>${body}`;
}

export interface Sheet { name: string; rows: (string | number | boolean | null)[][]; header?: boolean | undefined; formats?: (string | null)[] | undefined; cellFormats?: Record<string, string> | undefined }

const tidySheets = (sheets: Sheet[]) => sheets.map(sheet => ({ ...sheet, rows: sheet.rows.map(row => row.map(value => typeof value === "string" ? clean(value) : value)) }));

/** What the formulas work out to, so that nobody has to open the file to check them. */
export function formulaResults(sheets: Sheet[]) {
  const result = evaluate(sheets = tidySheets(sheets));
  const found: string[] = [];
  const unknown: string[] = [];
  let total = 0;
  for (const { name, rows } of sheets) for (const [r, row] of rows.entries()) for (const [c, value] of row.entries()) {
    if (typeof value !== "string" || !/^=./.test(value)) continue;
    total++;
    const known = result(name, r, c);
    const at = name + "!" + String.fromCharCode(...(c > 25 ? [64 + Math.floor(c / 26)] : []), 65 + c % 26) + (r + 1);
    if (known === undefined) unknown.push(at);
    else if (found.length < 60) found.push(at + "=" + (known !== null && typeof known === "object" ? known.error + " (" + value + ")" : typeof known === "number" ? Number(known.toPrecision(10)) : known ?? 0));
  }
  if (!total) return "";
  const more = total - unknown.length - found.length;
  return "\nFormula results: " + found.join(", ") + (more > 0 ? ", and " + more + " more" : "") + (unknown.length ? "\nNot worked out here: " + unknown.slice(0, 20).join(", ") + (unknown.length > 20 ? " and more" : "") + ". Check that they do not refer to themselves. Otherwise the spreadsheet app calculates them." : "");
}

export async function xlsx(sheets: Sheet[]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  // Results are filled in for previews that cannot calculate. Spreadsheet apps work them out again on opening.
  book.calcProperties.fullCalcOnLoad = true;
  const tidy = tidySheets(sheets);
  const result = evaluate(tidy);
  for (const { name, rows, header = true, formats, cellFormats = {} } of tidy) {
    const sheet = book.addWorksheet(name, { views: [{ showGridLines: false, ...(header && rows.length > 1 && { state: "frozen" as const, ySplit: 1 }) }] });
    for (const [r, row] of rows.entries()) sheet.addRow(row.map((value, c) => {
      if (typeof value !== "string" || !/^=./.test(value)) return value;
      const known = result(name, r, c);
      return { formula: value.slice(1), ...(known !== undefined && known !== null && { result: known }) };
    }));
    const width = Math.max(0, ...rows.map(row => row.length));
    const widths = Array.from({ length: width }, (_, column) => {
      const longest = rows.reduce((most, row) => Math.max(most, measure(String(row[column] ?? "").replace(/^=[^]*/, "0000000000"))), 0);
      return Math.min(60, Math.max(10, longest + 4));
    });
    widths.forEach((size, n) => { sheet.getColumn(n + 1).width = size; });
    const numeric = widths.map((_, n) => rows.slice(1).some(row => typeof row[n] === "number" || typeof row[n] === "string" && /^=./.test(row[n])));
    const edge = { style: "thin" as const, color: { argb: "FFE3E9F2" } };
    sheet.eachRow((row, index) => {
      row.height = header && index === 1 ? 26 : undefined as unknown as number;
      row.eachCell({ includeEmpty: true }, (cell, column) => {
        const text = String(rows[index - 1]?.[column - 1] ?? "");
        const format = formats?.[column - 1];
        const head = header && index === 1;
        if (format && !head) cell.numFmt = format;
        cell.border = { bottom: edge };
        const number = !head && (typeof rows[index - 1]?.[column - 1] === "number" || typeof cell.result === "number");
        cell.alignment = { vertical: "middle", ...((number || head && numeric[column - 1]) && { horizontal: "right" }), wrapText: text.includes("\n") || !text.startsWith("=") && measure(text) + 2 > widths[column - 1]! };
        if (head) {
          cell.font = { bold: true, color: { argb: "FF14213D" } };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE6EFFF" } };
          cell.border = { bottom: { style: "medium", color: { argb: "FF7FB0FF" } } };
        }
      });
      const first = rows[index - 1]?.[0];
      // A closing total stands out.
      if (index > 2 && index === rows.length && typeof first === "string" && /^(合计|总计|总和|total|grand total|sum)$/i.test(first.trim())) row.eachCell(cell => {
        cell.font = { bold: true };
        cell.border = { top: { style: "thin", color: { argb: "FF7FB0FF" } }, bottom: edge };
      });
    });
    for (const [range, format] of Object.entries(cellFormats)) {
      const [from, to = from] = range.toUpperCase().split(":").map(ref => sheet.getCell(ref));
      for (let r = Number(from!.row); r <= Math.min(Number(to!.row), rows.length); r++) for (let c = Number(from!.col); c <= Math.min(Number(to!.col), width); c++) sheet.getCell(r, c).numFmt = format;
    }
    if (header && rows.length > 1 && width) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length, column: width } };
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

export interface Slide {
  title: string; bullets?: string[] | undefined; notes?: string | undefined; table?: string[][] | undefined;
  chart?: { type: "bar" | "line" | "pie"; labels: string[]; series: { name: string; values: number[] }[] } | undefined;
}

/** Why these slides cannot be built as asked, in words that say what to change. */
export function slideProblem(slides: Slide[], subtitle = "") {
  for (const [i, { chart, table, bullets = [] }] of slides.entries()) {
    const at = "Slide " + (i + 1) + ": ";
    if (chart && table) return at + "use a chart or a table, not both. Put the other one on its own slide.";
    if (chart?.type === "pie" && chart.series.length > 1) return at + "a pie shows one series. Use a bar chart to compare several.";
    const odd = chart?.series.find(({ values }) => values.length !== chart.labels.length);
    if (odd) return at + 'series "' + odd.name + '" has ' + odd.values.length + " values for " + chart!.labels.length + " labels.";
    if (table) {
      const width = table[0]!.length;
      const bad = table.findIndex(row => row.length > width);
      if (bad > 0) return at + "table row " + (bad + 1) + " has more cells than the header.";
      if (tableSize(table, bullets.length ? 6.6 : 11.9).height > 5.1) return at + "the table is too tall for one slide. Split it over several slides or shorten the text.";
    }
    const room = chart || table ? 5 : 11.4;
    if (bullets.length && bulletSize(bullets, room) < 12) return at + "too much text. Move details to notes or to another slide.";
  }
  if (subtitle.split("\n").length > 3) return "The subtitle can have three lines at most.";
  return undefined;
}

const lines = (text: string, size: number, width: number) => text.split("\n").reduce((sum, part) => sum + Math.max(1, Math.ceil(measure(part) * size * 0.52 / (width * 72))), 0);
/** The largest size at which the points fit in a five inch column. */
function bulletSize(bullets: string[], width: number) {
  let size = 22;
  while (size > 8 && bullets.reduce((sum, text) => sum + lines(text, size, width - 0.6) * size * 1.35 + 13, 0) > 5 * 72) size--;
  return size;
}
function tableSize(table: string[][], total: number) {
  const widths = columns(table, total * 1000).map(width => width / 1000);
  for (let size = 15; ; size--) {
    const heights = table.map(row => Math.max(...row.map((text, n) => lines(text, size, widths[n]! - 0.25))) * size * 1.3 / 72 + 0.18);
    const height = heights.reduce((a, b) => a + b, 0);
    if (height <= 5.1 || size === 10) return { size, widths, height };
  }
}

export async function pptx(slides: Slide[], subtitle = ""): Promise<Buffer> {
  const issue = slideProblem(slides, subtitle);
  if (issue) throw Error(issue);
  // The package is CommonJS, so its class can arrive wrapped.
  const Deck = pptxgen as unknown as new () => import("pptxgenjs").default;
  const deck = new Deck();
  deck.layout = "LAYOUT_WIDE";
  deck.theme = { headFontFace: "Microsoft YaHei", bodyFontFace: "Microsoft YaHei" };
  const colors = ["1F66F0", "12B5D8", "7A5CFF", "FF8A3D", "21B573", "F2557A"];
  const rich = (text: string, options: object = {}) => {
    const list = spans(clean(text).replaceAll("\n", " "));
    return list.map(({ text: part, bold, italic }, i) => ({ text: part, options: { ...options, ...(bold && { bold: true }), ...(italic && { italic: true }), ...(i === list.length - 1 && { breakLine: true }) } }));
  };
  for (const [index, { title: rawTitle, bullets: rawBullets = [], notes, chart, table }] of slides.entries()) {
    const slide = deck.addSlide();
    const title = clean(rawTitle).replaceAll("\n", " ");
    const bullets = rawBullets.filter(text => text.trim());
    if (notes) slide.addNotes(clean(notes));
    if (!index && !chart && !table && bullets.length < 3) {
      slide.background = { color: "0B1B3F" };
      for (const [x, y, w, color, transparency] of [[8.7, -1.9, 6.6, "1F66F0", 35], [10.6, 3.2, 5.2, "12B5D8", 55], [7.6, 5.3, 3.4, "7A5CFF", 60]] as const) slide.addShape("ellipse", { x, y, w, h: w, fill: { color, transparency } });
      slide.addShape("roundRect", { x: 0.9, y: 2.2, w: 0.7, h: 0.1, rectRadius: 0.05, fill: { color: "4FD1F0" } });
      slide.addText(title, { x: 0.8, y: 2.45, w: 9.4, h: 1.75, fontSize: measure(title) > 60 ? 30 : measure(title) > 34 ? 36 : 44, bold: true, color: "FFFFFF", valign: "top", fit: "shrink" });
      const under = [clean(subtitle), ...bullets.map(clean)].filter(Boolean).join("\n");
      if (under) slide.addText(under, { x: 0.8, y: 4.35, w: 9, h: 1.5, fontSize: 18, color: "BFD6FF", valign: "top", fit: "shrink", lineSpacingMultiple: 1.25 });
      continue;
    }
    slide.background = { color: "FFFFFF" };
    slide.addShape("ellipse", { x: 11.9, y: -1.25, w: 2.7, h: 2.7, fill: { color: "E6EFFF" } });
    slide.addText(title, { x: 0.65, y: 0.42, w: 11.2, h: 0.95, margin: 0, fontSize: measure(title) > 56 ? 23 : 28, bold: true, color: ink, valign: "middle", fit: "shrink" });
    if (!index && subtitle) slide.addText(clean(subtitle).replaceAll("\n", " "), { x: 0.65, y: 1.28, w: 11.2, h: 0.35, margin: 0, fontSize: 14, color: "667085", valign: "middle", fit: "shrink" });
    const side = chart || table;
    const top = 1.78;
    if (bullets.length && !side && bullets.length <= 6) {
      // Numbered rows: easier to follow from the back of a room than one block of text.
      const size = Math.min(20, bulletSize(bullets, 11.4));
      const height = Math.min(1.4, 5 / bullets.length);
      for (const [n, text] of bullets.entries()) {
        const y = top + n * height;
        if (n) slide.addShape("line", { x: 1.45, y, w: 11.2, h: 0, line: { color: "E3E9F2", width: 0.75 } });
        slide.addText(String(n + 1), { shape: "ellipse", x: 0.65, y: y + height / 2 - 0.23, w: 0.46, h: 0.46, margin: 0, fontSize: 14, bold: true, color: "FFFFFF", fill: { color: colors[0]! }, align: "center", valign: "middle" });
        slide.addText(rich(text), { x: 1.4, y: y + 0.03, w: 11.25, h: height - 0.06, fontSize: size, color: "344054", valign: "middle", fit: "shrink" });
      }
    } else if (bullets.length) {
      const width = side ? 5 : 11.9;
      slide.addText(bullets.flatMap(text => rich(text).map((part, n) => ({ ...part, options: { ...part.options, ...(!n && { bullet: { indent: 16 } }), paraSpaceAfter: 11 } }))),
        { x: 0.7, y: top, w: width, h: 5, fontSize: Math.min(side ? 18 : 20, bulletSize(bullets, width)), color: "344054", valign: "top", fit: "shrink" });
    }
    const box = bullets.length ? { x: 5.95, w: 6.75 } : { x: 0.65, w: 12.05 };
    if (chart) {
      slide.addShape("roundRect", { ...box, y: top, h: 5, rectRadius: 0.14, fill: { color: "F7F9FD" }, line: { color: "E3E9F2", width: 0.75 } });
      const pie = chart.type === "pie";
      const labels = chart.labels.map(label => clean(label).replaceAll("\n", " "));
      slide.addChart(chart.type, chart.series.map(({ name, values }) => ({ name: clean(name), labels, values })), {
        x: box.x + 0.15, y: top + 0.15, w: box.w - 0.3, h: 4.7, chartColors: pie ? colors : colors.slice(0, chart.series.length),
        showLegend: pie || chart.series.length > 1, legendPos: "b", legendFontSize: 12, legendColor: "667085",
        ...(pie ? { showPercent: true, showValue: false, dataLabelColor: "FFFFFF", dataLabelFontSize: 13, dataLabelFontBold: true, dataBorder: { pt: 2, color: "FFFFFF" } } : {
          showValue: labels.length * chart.series.length <= 16, dataLabelColor: "475467", dataLabelFontSize: 11, dataLabelFormatCode: "General",
          catAxisLabelColor: "667085", catAxisLabelFontSize: 12, valAxisLabelColor: "98A2B3", valAxisLabelFontSize: 11, valGridLine: { color: "E3E9F2", size: 0.75 }, valAxisLineShow: false, barGapWidthPct: 55, lineSize: 3, lineDataSymbolSize: 8,
        }),
      });
    } else if (table) {
      const even = table.map(row => table[0]!.map((_, n) => clean(row[n] ?? "")));
      const { size, widths } = tableSize(even, box.w);
      const right = table[0]!.map((_, n) => even.length > 1 && even.slice(1).every(row => !row[n] || /^[-+−]?[¥$€]?\d[\d,.]*\s?(%|[万亿元个人台次])?$/.test(row[n]!)));
      slide.addTable(even.map((row, i) => row.map((text, n) => ({ text, options: {
        align: right[n] ? "right" as const : "left" as const, valign: "middle" as const,
        ...(i ? { fill: { color: i % 2 ? "FFFFFF" : "F7F9FD" } } : { bold: true, color: "FFFFFF", fill: { color: colors[0]! } }),
      } }))), { x: box.x, y: top, w: box.w, colW: widths, rowH: Math.min(0.55, 5 / even.length), fontSize: size, color: "344054", border: { type: "solid", pt: 0.75, color: "E3E9F2" }, margin: [0.07, 0.12, 0.07, 0.12], autoPage: false });
    }
    slide.addText(String(index + 1), { x: 12, y: 6.98, w: 0.75, h: 0.3, margin: 0, fontSize: 10, color: "98A2B3", align: "right" });
  }
  return await deck.write({ outputType: "nodebuffer" }) as Buffer;
}
