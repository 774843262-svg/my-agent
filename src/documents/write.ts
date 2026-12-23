import { AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, LevelFormat, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import ExcelJS from "exceljs";
import pptxgen from "pptxgenjs";
import { parse } from "./markdown.ts";
import type { Block, Span } from "./markdown.ts";

/** Loads an image the document refers to. It throws when the path is not allowed. */
export type LoadImage = (path: string) => { data: Buffer; type: "png" | "jpg"; width: number; height: number };

const font = { ascii: "Calibri", hAnsi: "Calibri", eastAsia: "Microsoft YaHei", cs: "Calibri" };
const mono = { ascii: "Menlo", hAnsi: "Menlo", eastAsia: "Microsoft YaHei", cs: "Menlo" };
// Text width of the page in twentieths of a point.
const PAGE = 9026;
const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6] as const;
const runs = (list: Span[], bold = false) => list.map(({ text, code, italic, ...span }) =>
  new TextRun({ text, bold: bold || !!span.bold, italics: !!italic, ...(code && { font: mono, size: 20 }) }));

export async function docx(markdown: string, image: LoadImage): Promise<Buffer> {
  const edge = { style: BorderStyle.SINGLE, size: 4, color: "D0D5DD" };
  let list = 0;
  let previous: Block | undefined;
  const children = parse(markdown).map(block => {
    // Each ordered list counts from one.
    if (block.kind === "item" && block.ordered && !(previous?.kind === "item")) list++;
    previous = block;
    switch (block.kind) {
      case "heading": return new Paragraph({ heading: levels[block.level - 1]!, children: runs(block.spans) });
      case "paragraph": return new Paragraph({ spacing: { after: 140, line: 340 }, children: runs(block.spans) });
      case "quote": return new Paragraph({ indent: { left: 360 }, spacing: { after: 120, line: 320 }, border: { left: { style: BorderStyle.SINGLE, size: 18, space: 10, color: "5AA7FF" } }, children: runs(block.spans) });
      case "item": return new Paragraph({ numbering: { reference: block.ordered ? "numbers" : "bullets", level: block.depth, instance: list }, spacing: { after: 60, line: 320 }, children: runs(block.spans) });
      case "code": return new Paragraph({ shading: { type: ShadingType.CLEAR, fill: "F4F6F8" }, spacing: { after: 160 }, children: block.text.split("\n").map((text, i) => new TextRun({ text, font: mono, size: 18, ...(i && { break: 1 }) })) });
      case "image": {
        const { data, type, width, height } = image(block.path);
        const scale = Math.min(1, 600 / width);
        return new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 160 }, children: [new ImageRun({ type, data, transformation: { width: width * scale, height: height * scale }, altText: { name: block.alt || "image", title: block.alt, description: block.alt } })] });
      }
      case "break": return new Paragraph({ border: { bottom: edge }, spacing: { after: 160 } });
      case "table": return new Table({
        width: { size: PAGE, type: WidthType.DXA }, columnWidths: block.rows[0]!.map(() => Math.floor(PAGE / block.rows[0]!.length)),
        borders: { top: edge, bottom: edge, left: edge, right: edge, insideHorizontal: edge, insideVertical: edge },
        rows: block.rows.map((row, i) => new TableRow({ tableHeader: !i, cantSplit: true, children: row.map(cell => new TableCell({
          width: { size: Math.floor(PAGE / row.length), type: WidthType.DXA }, margins: { top: 70, bottom: 70, left: 110, right: 110 }, ...(!i && { shading: { type: ShadingType.CLEAR, fill: "EAF3FF" } }),
          children: [new Paragraph({ children: runs(cell, !i) })],
        })) })),
      });
    }
  }).flatMap(item => item instanceof Table ? [item, new Paragraph({ spacing: { after: 80 } })] : [item]);
  const heading = (size: number, before: number) => ({ run: { font, size, bold: true, color: "14213D" }, paragraph: { spacing: { before, after: 120 }, keepNext: true } });
  return Packer.toBuffer(new Document({
    styles: { default: { document: { run: { font, size: 22 } }, heading1: heading(36, 320), heading2: heading(28, 280), heading3: heading(24, 220), heading4: heading(22, 200) } },
    numbering: { config: (["bullets", "numbers"] as const).map(reference => ({ reference, levels: [0, 1, 2, 3].map(level => ({
      level, format: reference === "bullets" ? LevelFormat.BULLET : LevelFormat.DECIMAL, text: reference === "bullets" ? "•◦▪•"[level]! : "%" + (level + 1) + ".",
      alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 460 + level * 400, hanging: 300 } } },
    })) })) },
    sections: [{ children, footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ size: 18, color: "98A2B3", children: [PageNumber.CURRENT] })] })] }) } }],
  }));
}

const escape = (text: string) => text.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const inline = (list: Span[]) => list.map(({ text, bold, italic, code }) => {
  const body = escape(text);
  return code ? `<code>${body}</code>` : bold ? `<b>${body}</b>` : italic ? `<i>${body}</i>` : body;
}).join("");

/** A page to print as PDF. It holds no scripts and refers to nothing outside itself. */
export function html(markdown: string, image: LoadImage) {
  const body = parse(markdown).map(block => {
    switch (block.kind) {
      case "heading": return `<h${block.level}>${inline(block.spans)}</h${block.level}>`;
      case "paragraph": return `<p>${inline(block.spans)}</p>`;
      case "quote": return `<blockquote>${inline(block.spans)}</blockquote>`;
      case "item": return `<div class="li" style="margin-left:${block.depth * 1.6 + 1.5}em"><span>${block.ordered ? block.number + "." : "•"}</span>${inline(block.spans)}</div>`;
      case "code": return `<pre>${escape(block.text)}</pre>`;
      case "break": return "<hr>";
      case "image": {
        const { data, type } = image(block.path);
        return `<img alt="${escape(block.alt)}" src="data:image/${type === "jpg" ? "jpeg" : type};base64,${data.toString("base64")}">`;
      }
      case "table": return `<table>${block.rows.map((row, i) => `<tr>${row.map(cell => i ? `<td>${inline(cell)}</td>` : `<th>${inline(cell)}</th>`).join("")}</tr>`).join("")}</table>`;
    }
  }).join("\n");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>
body{font:11pt/1.75 -apple-system,"PingFang SC",sans-serif;color:#1d2433;margin:0}h1{font-size:21pt;line-height:1.35;margin:0 0 .7em}h2{font-size:15pt;margin:1.5em 0 .5em}h3{font-size:12.5pt;margin:1.3em 0 .4em}
h1,h2,h3,h4{color:#14213d;break-after:avoid}p{margin:.5em 0}.li{position:relative;margin:.25em 0}.li span{position:absolute;right:100%;margin-right:.5em;color:#1677ff}
table{border-collapse:collapse;width:100%;margin:1em 0;font-size:10pt}th,td{border:1px solid #d9dfe8;padding:6px 10px;text-align:left;vertical-align:top}th{background:#eaf3ff}tr,img,pre{break-inside:avoid}
pre{background:#f5f7fa;border-radius:6px;padding:10px 12px;font:9pt/1.55 Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}code{font:.9em Menlo,monospace;background:#f1f4f8;border-radius:3px;padding:.1em .3em}
blockquote{margin:.8em 0;padding:.1em 1em;border-left:3px solid #5aa7ff;color:#475467}img{display:block;max-width:100%;margin:1em auto}hr{border:0;border-top:1px solid #d9dfe8;margin:1.5em 0}</style>${body}`;
}

export interface Sheet { name: string; rows: (string | number | boolean | null)[][]; header?: boolean | undefined; formats?: (string | null)[] | undefined }

export async function xlsx(sheets: Sheet[]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  // Nothing here computes formulas, so the spreadsheet app does it on opening.
  book.calcProperties.fullCalcOnLoad = true;
  for (const { name, rows, header = true, formats } of sheets) {
    const sheet = book.addWorksheet(name, header && rows.length > 1 ? { views: [{ state: "frozen", ySplit: 1 }] } : {});
    for (const row of rows) sheet.addRow(row.map(value => typeof value === "string" && /^=./.test(value) ? { formula: value.slice(1) } : value));
    const width = Math.max(0, ...rows.map(row => row.length));
    for (let column = 1; column <= width; column++) {
      const size = Math.max(...rows.slice(0, 500).map(row => String(row[column - 1] ?? "").replace(/^=.*/, "0000000000").replace(/[\u2e80-\uffff]/g, "xx").length));
      sheet.getColumn(column).width = Math.min(60, Math.max(9, size + 3));
      const format = formats?.[column - 1];
      if (format) sheet.getColumn(column).eachCell((cell, row) => { if (row > 1 || !header) cell.numFmt = format; });
    }
    sheet.eachRow((row, index) => row.eachCell(cell => {
      cell.alignment = { vertical: "middle", wrapText: String(cell.value ?? "").length > 40 };
      if (header && index === 1) {
        cell.font = { bold: true, color: { argb: "FF14213D" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF3FF" } };
        cell.border = { bottom: { style: "thin", color: { argb: "FF9CC7FF" } } };
      }
    }));
    if (header && rows.length > 1 && width) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length, column: width } };
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

export interface Slide {
  title: string; bullets?: string[] | undefined; notes?: string | undefined; table?: string[][] | undefined;
  chart?: { type: "bar" | "line" | "pie"; labels: string[]; series: { name: string; values: number[] }[] } | undefined;
}

export async function pptx(slides: Slide[], subtitle = ""): Promise<Buffer> {
  // The package is CommonJS, so its class can arrive wrapped.
  const Deck = pptxgen as unknown as new () => import("pptxgenjs").default;
  const deck = new Deck();
  deck.layout = "LAYOUT_WIDE";
  deck.theme = { headFontFace: "Microsoft YaHei", bodyFontFace: "Microsoft YaHei" };
  const colors = ["1677FF", "20C4E8", "7A5CFF", "FF8A3D", "21B573", "F2557A"];
  for (const [index, { title, bullets = [], notes, chart, table }] of slides.entries()) {
    const slide = deck.addSlide();
    if (notes) slide.addNotes(notes);
    if (!index && !chart && !table && bullets.length < 3) {
      slide.background = { color: "0B1B3F" };
      slide.addShape("rect", { x: 0.9, y: 2.35, w: 0.9, h: 0.08, fill: { color: "20C4E8" } });
      slide.addText(title, { x: 0.8, y: 2.6, w: 11.7, h: 1.4, fontSize: 40, bold: true, color: "FFFFFF", valign: "top", fit: "shrink" });
      slide.addText([subtitle, ...bullets].filter(Boolean).join("\n"), { x: 0.8, y: 4.2, w: 11.7, h: 1.4, fontSize: 18, color: "A9C6FF", valign: "top" });
      continue;
    }
    slide.addShape("rect", { x: 0.6, y: 0.62, w: 0.09, h: 0.62, fill: { color: "1677FF" } });
    slide.addText(title, { x: 0.85, y: 0.45, w: 11.8, h: 0.95, fontSize: 27, bold: true, color: "14213D", valign: "middle", fit: "shrink" });
    const side = chart || table;
    if (bullets.length) {
      slide.addText(bullets.map(text => ({ text, options: { bullet: { indent: 18 }, breakLine: true, paraSpaceAfter: 12 } })),
        { x: 0.7, y: 1.7, w: side ? 4.7 : 11.9, h: 5, fontSize: bullets.length > 6 ? 16 : 20, color: "344054", valign: "top", fit: "shrink" });
    }
    const box = { x: bullets.length ? 5.7 : 0.8, y: 1.7, w: bullets.length ? 7 : 11.7 };
    if (chart) {
      slide.addChart(chart.type, chart.series.map(({ name, values }) => ({ name, labels: chart.labels, values })), {
        ...box, h: 5, chartColors: chart.type === "pie" ? colors : colors.slice(0, chart.series.length), showLegend: chart.type === "pie" || chart.series.length > 1, legendPos: "b", showValue: chart.type !== "line", showPercent: chart.type === "pie",
      });
    } else if (table) {
      slide.addTable(table.map((row, i) => row.map(text => ({ text, options: i ? {} : { bold: true, fill: { color: "EAF3FF" } } }))),
        { ...box, fontSize: 14, color: "344054", border: { type: "solid", pt: 0.75, color: "D9DFE8" }, autoPage: false });
    }
    slide.addText(String(index + 1), { x: 12.2, y: 6.95, w: 0.6, h: 0.3, fontSize: 10, color: "98A2B3", align: "right" });
  }
  return await deck.write({ outputType: "nodebuffer" }) as Buffer;
}
