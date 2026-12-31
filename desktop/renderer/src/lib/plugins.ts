import { AppWindow, BookCheck, GitBranch, BadgeCheck, Feather, GraduationCap, ListChecks, Workflow, BarChart3, Bug, Frame, MessagesSquare, Network, NotebookPen, Palette, PenLine, Scissors, ShieldHalf, Stethoscope, CalendarCheck, Code2, FileSpreadsheet, FileText, FlaskConical, FolderTree, Globe, Hammer, Presentation, ScanText, SearchCode, Sparkles, type LucideIcon } from "lucide-react";
import type { FeatureId, Origin, SkillInfo } from "../bridge/types";
import type { Lang, MessageKey } from "../i18n/messages";

export const FEATURES: Record<FeatureId, { icon: LucideIcon; tone: string; title: MessageKey; hint: MessageKey; missing?: MessageKey }> = {
  agents: { icon: GitBranch, tone: "violet", title: "featureAgents", hint: "featureAgentsHint" },
  draw: { icon: Palette, tone: "rose", title: "featureDraw", hint: "featureDrawHint" },
  spec: { icon: BookCheck, tone: "green", title: "featureSpec", hint: "featureSpecHint" },
  documents: { icon: FileText, tone: "blue", title: "featureDocuments", hint: "featureDocumentsHint" },
  code: { icon: Code2, tone: "violet", title: "featureCode", hint: "featureCodeHint", missing: "featureCodeMissing" },
  browser: { icon: Globe, tone: "blue", title: "featureBrowser", hint: "featureBrowserHint" },
  computer: { icon: AppWindow, tone: "cyan", title: "featureComputer", hint: "featureComputerHint", missing: "featureComputerMissing" },
};

const LOOKS: Record<string, [LucideIcon, string]> = {
  "word-report": [FileText, "blue"], "pdf-report": [FileText, "rose"], "excel-analysis": [FileSpreadsheet, "green"], "make-slides": [Presentation, "amber"],
  "read-papers": [ScanText, "violet"], "code-review": [SearchCode, "cyan"], "write-tests": [FlaskConical, "green"], "web-research": [Globe, "blue"],
  "organize-files": [FolderTree, "amber"], "fix-bug": [Bug, "rose"], "build-feature": [Hammer, "violet"], "weekly-report": [CalendarCheck, "cyan"], "data-to-deck": [BarChart3, "blue"],
  "frontend-design": [Palette, "rose"], "security-threat-model": [ShieldHalf, "amber"], "obsidian-markdown": [NotebookPen, "violet"], "json-canvas": [Frame, "cyan"],
  "systematic-debugging": [Stethoscope, "rose"], "verification-before-completion": [BadgeCheck, "green"], "code-simplification": [Scissors, "cyan"], "api-and-interface-design": [Network, "blue"],
  "draw": [Palette, "rose"], "openspec": [BookCheck, "green"], "grilling": [MessagesSquare, "amber"], "humanizer": [PenLine, "violet"],
  "svg-diagram": [Workflow, "blue"], "megacave": [Feather, "amber"], "i-have-adhd": [ListChecks, "cyan"], "teach": [GraduationCap, "rose"],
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
  "frontend-design": ["Design an interface", "Gives pages a look of their own instead of a template."],
  "security-threat-model": ["Threat model", "Finds trust boundaries, attack paths and mitigations in a codebase."],
  "obsidian-markdown": ["Write Obsidian notes", "Wikilinks, callouts, properties and other Obsidian syntax."],
  "json-canvas": ["Draw on a canvas", "Mind maps, flowcharts and diagrams as .canvas files."],
  "systematic-debugging": ["Debug systematically", "Finds the root cause before changing anything."],
  "verification-before-completion": ["Verify before finishing", "Runs the check and shows the evidence before calling it done."],
  "code-simplification": ["Simplify code", "Easier to read and change, with the same behavior."],
  "api-and-interface-design": ["Design an API", "Stable interfaces that are hard to misuse."],
  "grilling": ["Grill a plan", "Asks round after round until every decision is settled."],
  "humanizer": ["Remove the AI tone", "Rewrites text so that it reads like a person wrote it."],
  "draw": ["Draw a picture", "Illustrations, posters, icons and logos, drawn with code and checked before you see them."],
  "openspec": ["Spec-driven development", "Agree on requirements in the OpenSpec format first, then build and keep them."],
  "svg-diagram": ["Draw a diagram", "Clean SVG figures of flows, architectures and relations."],
  "megacave": ["Classical Chinese mode", "Terse answers in Classical Chinese. Say normal mode to stop."],
  "i-have-adhd": ["Next step first", "Starts with one thing to do now, then small steps. Say normal mode to stop."],
  "teach": ["Learn by doing", "Short lessons, exercises and a record of progress in your project."],
  "data-to-deck": ["From data to deck", "Raw data to an Excel result and a PowerPoint presentation."],
};
export function skillText(skill: SkillInfo, lang: Lang) {
  const [title, description] = (skill.builtin && lang === "en" && ENGLISH[skill.name]) || [skill.title, skill.description];
  return { title, description };
}

export const ORIGINS: Record<Origin, MessageKey> = { own: "originOwn", official: "originOfficial", open: "originOpen", mine: "pluginsMine" };
/** 推荐列表里只有它是社区做的，其余都由服务商自己提供。 */
export const serverOrigin = (name: string): Origin => name === "gitmcp" ? "open" : "official";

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

type Both = [zh: string, en: string];
/** 内置能力的详情：什么时候先问，用哪些工具。名字和 src/tools 里的一致，有测试对着。 */
export const FEATURE_NOTES: Record<FeatureId, { asks: Both; tools: [name: string, ...Both][] }> = {
  agents: { asks: ["派出去不用批准，它们只能看。用到外部连接时，除了“全部自动”都先问你。", "Sending them out needs no approval, because they only read. Outside connections ask first, except in full auto."], tools: [["delegate", "派出 1 到 4 个小助手，收回它们的报告", "Sends out one to four helpers and collects their reports"]] },
  draw: { asks: ["检查没问题的那一稿，保存前先给你看方案。选了“项目内自动”或“全部自动”就直接保存。", "You see the plan before the finished draft is saved. It is saved directly in the automatic modes."], tools: [["draw", "画一稿，检查，存成 PNG 和 SVG", "Paints a draft, checks it and saves PNG and SVG"]] },
  spec: { asks: ["规范每次都要你批准，批准前不写任何文件。", "You approve every spec. Nothing is written before that."], tools: [["propose_spec", "写好规范，交给你批准", "Hands you a spec to approve"], ["update_spec", "做完一项勾一项", "Ticks off finished tasks"], ["finish_spec", "并入项目的规范，然后归档", "Merges the change into the project's specs and archives it"]] },
  documents: { asks: ["读文件不问。生成文件先问你，选了“项目内自动”或“全部自动”就直接写。", "Reading does not ask. Creating files does, except in the automatic modes."], tools: [["create_document", "生成 Word 或 PDF", "Creates Word or PDF files"], ["create_spreadsheet", "生成带公式和图的 Excel", "Creates Excel files with formulas and charts"], ["create_slides", "生成 PPT", "Creates PowerPoint files"], ["read_document", "读 Word、Excel、PPT、PDF、RTF 和网页文件", "Reads Word, Excel, PowerPoint, PDF, RTF and HTML files"]] },
  code: { asks: ["运行前先问你，选了“项目内自动”或“全部自动”就直接运行。", "Asks before running, except in the automatic modes."], tools: [["run_code", "运行一段 Python 或 JavaScript", "Runs a piece of Python or JavaScript"]] },
  browser: { asks: ["除了“全部自动”，每个网站都先问你，可以选这次运行不再问。要填你的真实信息时每次都问。", "Except in full auto it asks for each site, and you can choose not to be asked again. Filling in your real details asks every time."], tools: [["browser_open", "打开网页", "Opens a page"], ["browser_read", "读当前网页", "Reads the open page"], ["browser_action", "在网页上点击、填写、选择", "Clicks, types and selects on the page"]] },
  computer: { asks: ["读窗口和每一步操作都先问你，“全部自动”时也一样。", "Reading a window and every step ask first, even in full auto."], tools: [["list_apps", "看打开了哪些应用", "Lists open apps"], ["computer_read", "读一个应用的窗口", "Reads an app's windows"], ["computer_action", "点击、输入、按键", "Clicks, types and presses keys"]] },
};
