import { AppWindow, BarChart3, Bug, CalendarCheck, Code2, FileSpreadsheet, FileText, FlaskConical, FolderTree, Globe, Hammer, Presentation, ScanText, SearchCode, Sparkles, type LucideIcon } from "lucide-react";
import type { FeatureId, SkillInfo } from "../bridge/types";
import type { Lang, MessageKey } from "../i18n/messages";

export const FEATURES: Record<FeatureId, { icon: LucideIcon; tone: string; title: MessageKey; hint: MessageKey; missing?: MessageKey }> = {
  documents: { icon: FileText, tone: "blue", title: "featureDocuments", hint: "featureDocumentsHint" },
  code: { icon: Code2, tone: "violet", title: "featureCode", hint: "featureCodeHint", missing: "featureCodeMissing" },
  computer: { icon: AppWindow, tone: "cyan", title: "featureComputer", hint: "featureComputerHint", missing: "featureComputerMissing" },
};

const LOOKS: Record<string, [LucideIcon, string]> = {
  "word-report": [FileText, "blue"], "pdf-report": [FileText, "rose"], "excel-analysis": [FileSpreadsheet, "green"], "make-slides": [Presentation, "amber"],
  "read-papers": [ScanText, "violet"], "code-review": [SearchCode, "cyan"], "write-tests": [FlaskConical, "green"], "web-research": [Globe, "blue"],
  "organize-files": [FolderTree, "amber"], "fix-bug": [Bug, "rose"], "build-feature": [Hammer, "violet"], "weekly-report": [CalendarCheck, "cyan"], "data-to-deck": [BarChart3, "blue"],
};
export const lookOf = (skill: SkillInfo): [LucideIcon, string] => (skill.builtin ? LOOKS[skill.name] : undefined) ?? [Sparkles, "violet"];

// 内置技能的正文是中文，英文界面里换成这里的名字和说明。
const ENGLISH: Record<string, [string, string]> = {
  "word-report": ["Write a Word document", "Reports, proposals, notices, resumes and meeting papers, properly laid out."],
  "pdf-report": ["Write a PDF", "For documents that will be printed or are final."],
  "excel-analysis": ["Analyze a spreadsheet", "Checks the data, calculates, and builds an Excel file with formulas and charts."],
  "make-slides": ["Make slides", "A PowerPoint deck with one point per page, charts and speaker notes."],
  "read-papers": ["Read long documents", "Key points from PDFs, papers and contracts, with page numbers."],
  "code-review": ["Review code", "Finds real problems and checks each one before reporting it."],
  "write-tests": ["Write tests", "Follows the project's own framework and proves the tests can fail."],
  "web-research": ["Research on the web", "Reads the original pages and gives a source for every claim."],
  "organize-files": ["Organize files", "Sorts and renames, never deletes, and keeps a record of every move."],
  "fix-bug": ["Fix a bug", "Reproduce, locate, write a test, fix, verify."],
  "build-feature": ["Build a feature", "From requirements to tested, finished code."],
  "weekly-report": ["Weekly report", "Turns a week of commits and notes into a report."],
  "data-to-deck": ["From data to deck", "Raw data to an Excel result and a PowerPoint presentation."],
};
export function skillText(skill: SkillInfo, lang: Lang) {
  const [title, description] = (skill.builtin && lang === "en" && ENGLISH[skill.name]) || [skill.title, skill.description];
  return { title, description };
}

export const SERVERS: Record<string, [zh: string, en: string]> = {
  exa: ["搜索网页，读网页正文", "Searches the web and reads pages"],
  context7: ["查开源库的最新文档和示例", "Current docs and examples for open source libraries"],
  deepwiki: ["问 GitHub 仓库的结构和做法", "Answers questions about GitHub repositories"],
  grep: ["在公开的 GitHub 代码里搜索写法", "Searches public code on GitHub"],
  mslearn: ["查微软官方文档：Azure、.NET、Office", "Microsoft docs: Azure, .NET, Office"],
  openaidocs: ["查 OpenAI 官方开发文档", "OpenAI developer docs"],
  cfdocs: ["查 Cloudflare 官方文档", "Cloudflare docs"],
  awsdocs: ["查 AWS 官方文档", "AWS docs"],
  huggingface: ["找模型、数据集和论文", "Finds models, datasets and papers"],
  gitmcp: ["读 GitHub 项目的说明文档", "Reads the docs of GitHub projects"],
  coingecko: ["查加密货币行情，只能看", "Cryptocurrency prices, read only"],
};
