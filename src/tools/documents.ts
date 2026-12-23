import { mkdirSync } from "node:fs";
import { dirname, extname } from "node:path";
import ExcelJS from "exceljs";
import { z } from "zod";
import { docx, html, pptx, xlsx } from "../documents/write.ts";
import type { LoadImage } from "../documents/write.ts";
import { atomicWrite } from "../fs/atomic-write.ts";
import { hash, readBytes } from "../fs/file-state.ts";
import { helper } from "../native/helper.ts";
import { runSandboxed } from "../sandbox/run.ts";
import { guardedPath } from "../security/workspace-guard.ts";
import { defineTool, failure } from "./types.ts";
import type { Tool, ToolContext } from "./types.ts";

/** Prints a self-contained HTML page. Only the desktop app can do this. */
export type RenderPdf = (html: string, signal: AbortSignal) => Promise<Buffer>;

const path = z.string().min(1).max(500);
const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** An existing file may be replaced only after it was read or written in this session, like edit_file. */
function target(path: string, extensions: string[], ctx: ToolContext) {
  const real = guardedPath(ctx.workspaceRoot, path, true);
  if (!extensions.includes(extname(real).toLowerCase())) return failure("path must end in " + extensions.join(" or "));
  let before: ReturnType<typeof readBytes> | undefined;
  try {
    before = readBytes(real);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return failure("That path cannot be replaced.");
  }
  if (before && ctx.fileState.get(real) !== hash(before.bytes)) return failure("File already exists. Read it with read_document first, or choose another name.");
  return { real, before };
}

function save(path: string, extensions: string[], data: Buffer, ctx: ToolContext) {
  // Checked again, because the approval may have taken a while.
  const plan = target(path, extensions, ctx);
  if ("content" in plan) return plan;
  const { real, before } = plan;
  mkdirSync(dirname(real), { recursive: true });
  atomicWrite(real, data, before?.mode, () => {
    if (guardedPath(ctx.workspaceRoot, path, true) !== real) throw Error("Path changed");
  });
  const digest = hash(data);
  ctx.edits?.push({ path: real, digest, ...(before && { before }) });
  ctx.fileState.set(real, digest);
  return { content: "Saved " + path + " (" + Math.ceil(data.length / 1024) + " KB)" };
}

function images(root: string): LoadImage {
  return path => {
    const data = readBytes(guardedPath(root, path)).bytes;
    if (data.subarray(1, 4).toString("latin1") === "PNG") return { data, type: "png", width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
    for (let i = 2; data[0] === 0xff && data[1] === 0xd8 && i + 9 < data.length && data[i] === 0xff;) {
      const marker = data[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { data, type: "jpg", height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) };
      i += 2 + data.readUInt16BE(i + 2);
    }
    throw Error("Not a PNG or JPEG image: " + path);
  };
}

const problem = (error: unknown) => failure("Could not build the file: " + (error instanceof Error ? error.message.slice(0, 300) : "unknown error"));

const sheets = z.strictObject({
  path, sheets: z.array(z.strictObject({
    name: z.string().min(1).max(31).regex(/^[^\\/*?:[\]]+$/), rows: z.array(z.array(cell).max(200)).max(20_000),
    header: z.boolean().optional(), formats: z.array(z.string().max(60).nullable()).optional(),
  })).min(1).max(20),
});
const deck = z.strictObject({
  path, subtitle: z.string().max(200).optional(), slides: z.array(z.strictObject({
    title: z.string().min(1).max(200), bullets: z.array(z.string().max(500)).max(12).optional(), notes: z.string().max(5000).optional(),
    table: z.array(z.array(z.string().max(300)).max(8)).max(14).optional(),
    chart: z.strictObject({
      type: z.enum(["bar", "line", "pie"]), labels: z.array(z.string()).min(1).max(40),
      series: z.array(z.strictObject({ name: z.string(), values: z.array(z.number()).min(1).max(40) })).min(1).max(6),
    }).optional(),
  })).min(1).max(60),
});

export function documentTools(renderPdf?: RenderPdf): Tool[] {
  const formats = renderPdf ? [".docx", ".pdf"] : [".docx"];
  const createDocument = defineTool({
    name: "create_document",
    description: "Create a " + (renderPdf ? "Word (.docx) or PDF (.pdf)" : "Word (.docx)") + " file from Markdown. The extension of path decides the format. Supports headings, bold, italic, lists, tables, quotes, code blocks, links and images: ![caption](workspace/image.png) on its own line. Start with one # title. Put all the text in markdown: do not write it to a file first.",
    risk: "write", schema: z.strictObject({ path, markdown: z.string().min(1).max(300_000) }),
    check(args, ctx) {
      const plan = target(args.path, formats, ctx);
      return "content" in plan ? plan : undefined;
    },
    preview: args => args.path + "\n\n" + args.markdown,
    async execute(args, ctx) {
      try {
        const load = images(ctx.workspaceRoot);
        const pdf = /\.pdf$/i.test(args.path);
        return save(args.path, formats, pdf ? await renderPdf!(html(args.markdown, load), ctx.signal) : await docx(args.markdown, load), ctx);
      } catch (error) {
        return problem(error);
      }
    },
  });
  const createSpreadsheet = defineTool({
    name: "create_spreadsheet",
    description: "Create an Excel (.xlsx) file. rows holds plain values: use numbers for numbers. Text starting with = is a formula, for example =SUM(B2:B9). The first row is styled as a header unless header is false. formats gives an Excel number format per column, such as \"0.0%\", \"#,##0.00\" or null. To check the result, read_document is enough. To change it, call this tool again instead of editing the file with code.",
    risk: "write", schema: sheets,
    check(args, ctx) {
      const plan = target(args.path, [".xlsx"], ctx);
      return "content" in plan ? plan : undefined;
    },
    preview: args => [args.path, ...args.sheets.map(s => "\n[" + s.name + "] " + s.rows.length + " 行\n" + s.rows.slice(0, 30).map(row => row.map(value => value ?? "").join(" | ")).join("\n") + (s.rows.length > 30 ? "\n…其余 " + (s.rows.length - 30) + " 行" : ""))].join("\n"),
    async execute(args, ctx) {
      try {
        return save(args.path, [".xlsx"], await xlsx(args.sheets), ctx);
      } catch (error) {
        return problem(error);
      }
    },
  });
  const createSlides = defineTool({
    name: "create_slides",
    description: "Create a PowerPoint (.pptx) file. The first slide is the cover: give it a title and subtitle only. Every other slide has a title that states its point, plus short bullets, a chart or a table (first row is the header). notes are speaker notes. To check the result, read_document is enough. To change it, call this tool again instead of editing the file with code.",
    risk: "write", schema: deck,
    check(args, ctx) {
      const plan = target(args.path, [".pptx"], ctx);
      return "content" in plan ? plan : undefined;
    },
    preview: args => [args.path, ...args.slides.map((s, i) => "\n" + (i + 1) + ". " + s.title + (s.chart ? "（" + s.chart.type + " 图表）" : "") + (s.table ? "（表格）" : "") + (s.bullets ?? []).map(b => "\n   • " + b).join(""))].join("\n"),
    async execute(args, ctx) {
      try {
        return save(args.path, [".pptx"], await pptx(args.slides, args.subtitle), ctx);
      } catch (error) {
        return problem(error);
      }
    },
  });
  return [createDocument, createSpreadsheet, createSlides, readDocument];
}

function show(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "object") return String(value);
  if ("richText" in value) return value.richText.map(part => part.text).join("");
  if ("formula" in value || "sharedFormula" in value) return show((value.result ?? null) as ExcelJS.CellValue) + " (=" + ("formula" in value ? value.formula : value.sharedFormula) + ")";
  if ("text" in value) return String(value.text);
  return "error" in value ? value.error : "";
}

const commands: Record<string, string> = {
  text: 'exec /usr/bin/textutil -convert txt -stdout "$1"',
  slides: 'for ((i = 1; i <= 300; i++)); do /usr/bin/unzip -p "$1" "ppt/slides/slide$i.xml" 2>/dev/null || break; printf "\\f"; done',
  pdf: 'exec "$2" pdf "$1"',
};

export const readDocument = defineTool({
  name: "read_document",
  description: "Read the text of a Word, Excel, PowerPoint, PDF, RTF or HTML file in the workspace. offset skips characters, to continue a long file. Scanned PDFs have no text.",
  risk: "read",
  schema: z.strictObject({ path, offset: z.int().min(0).optional() }),
  async execute({ path, offset = 0 }, ctx) {
    const real = guardedPath(ctx.workspaceRoot, path);
    const { bytes } = readBytes(real);
    const kind = extname(real).toLowerCase();
    let text: string;
    if (kind === ".xlsx") {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(bytes as unknown as ExcelJS.Buffer);
      text = book.worksheets.map(sheet => {
        const rows: string[] = [];
        sheet.eachRow((row, n) => rows.push(n + "\t" + (row.values as ExcelJS.CellValue[]).slice(1).map(show).join("\t")));
        return "[" + sheet.name + "] " + sheet.rowCount + " rows, " + sheet.columnCount + " columns\n" + rows.join("\n");
      }).join("\n\n");
    } else {
      const command = kind === ".pdf" ? "pdf" : kind === ".pptx" ? "slides" : [".docx", ".doc", ".rtf", ".odt", ".html", ".htm"].includes(kind) ? "text" : undefined;
      if (!command) return failure("Unsupported file type. Use read_file for plain text.");
      const tool = command === "pdf" ? helper() : undefined;
      if (command === "pdf" && !tool) return failure("Reading PDFs needs the desktop app.");
      // The parsers see untrusted files, so they run in the sandbox without network or write access.
      const { code, reason, output } = await runSandboxed({
        root: ctx.workspaceRoot, command: commands[command]!, args: [real, ...(tool ? [tool] : [])], timeout: 60, signal: ctx.signal,
        access: { workspace: "read", ...(tool && { read: [tool] }) }, limit: 8 * 1024 * 1024,
      });
      if (reason || code) return failure("Could not read the file. " + (reason || output.slice(0, 300)));
      text = command !== "slides" ? output : output.split("\f").slice(0, -1).map((xml, i) => "[Slide " + (i + 1) + "]\n"
        + xml.split("</a:p>").map(p => [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]).join("")).filter(Boolean).join("\n")
          .replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[name]!)).join("\n\n");
    }
    ctx.fileState.set(real, hash(bytes));
    const part = text.slice(offset, offset + 30_000);
    const rest = text.length - offset - part.length;
    return { content: part.trim() ? part + (rest > 0 ? "\n[" + rest + " more characters, continue with offset " + (offset + part.length) + "]" : "") : "(no text found)" };
  },
});
