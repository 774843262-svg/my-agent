import type { AgentBridge, Origin, Plugins } from "./types";

const skill = (name: string, title: string, description: string, workflow = false) => ({ name, title, description, workflow, builtin: true, on: true, origin: "own" as Origin });

type Methods = Pick<AgentBridge, "openFile" | "getPlugins" | "setPlugin" | "testServer" | "addServer" | "removeServer" | "readSkill" | "saveSkill" | "importSkill" | "removeSkill" | "allowComputer">;

/** 只用于界面开发和检查。 */
export function mockPlugins(): Methods {
  const plugins: Plugins = {
    features: [{ id: "agents", on: true, ready: true }, { id: "draw", on: true, ready: true }, { id: "spec", on: true, ready: true }, { id: "documents", on: true, ready: true }, { id: "code", on: true, ready: true }, { id: "browser", on: true, ready: true }, { id: "computer", on: true, ready: false }],
    skills: [
      skill("word-report", "写 Word 文档", "写一份排好版的 Word 文档：报告、方案、通知、简历、会议材料。"),
      skill("excel-analysis", "分析表格数据", "分析 Excel 或 CSV 数据，算出结果，做成带公式的 Excel 表和图。"),
      skill("make-slides", "做 PPT", "做 PPT 演示文稿，每页一个结论，带图表和讲稿。"),
      skill("read-papers", "读长文档", "读 PDF、论文、合同或长文档，提炼要点并注明出处页码。"),
      skill("code-review", "审查代码", "审查代码或改动，找出真正的问题。"),
      { ...skill("frontend-design", "设计界面", "让网页和界面有自己的风格，不像套模板。做新页面或改版时使用。"), origin: "official", source: { by: "Anthropic", license: "Apache-2.0", url: "https://github.com/anthropics/skills" } },
      { ...skill("grilling", "拷问方案", "一轮一轮追问你的计划，直到每个决定都想清楚。"), origin: "open", source: { by: "Matt Pocock", license: "MIT", url: "https://github.com/mattpocock/skills" } },
      skill("draw", "画图", "用代码画图并存成 PNG 和 SVG：插画、海报、图标、logo、示意图。"),
      skill("openspec", "规范驱动开发", "先定需求再写代码，格式和 OpenSpec 通用。", true),
      skill("fix-bug", "修复 bug", "一步步找到并修好一个 bug。", true),
      skill("weekly-report", "写周报", "根据一周的 git 提交、文件和用户口述，写周报。", true),
    ],
    servers: [{ name: "files", on: true, command: "node server-filesystem demo-shop" }, { name: "exa", on: true, url: "https://mcp.exa.ai/mcp", known: true }, { name: "context7", on: false, url: "https://mcp.context7.com/mcp", known: true }],
    catalog: [{ name: "huggingface", url: "https://huggingface.co/mcp" }, { name: "awsdocs", url: "https://knowledge-mcp.global.api.aws" }],
  };
  const bodies = new Map<string, string>();
  return {
    async openFile() {},
    async getPlugins() { return structuredClone(plugins); },
    async setPlugin(kind, name, on) {
      const item = kind === "feature" ? plugins.features.find((f) => f.id === name) : (kind === "skill" ? plugins.skills : plugins.servers).find((s) => s.name === name);
      if (item) item.on = on;
    },
    async testServer(name) {
      if (name === "files") throw new Error("Connection closed");
      return [{ name: "web_search_exa", description: "Search the web and get clean text from the results." }, { name: "web_fetch_exa", description: "Read the full text of a page." }];
    },
    async addServer(name, url) {
      if (plugins.servers.some((s) => s.name === name)) throw new Error("已经有同名的连接：" + name);
      plugins.servers.push({ name, on: true, url });
      plugins.catalog = plugins.catalog.filter((s) => s.name !== name);
      return true;
    },
    async removeServer(name) { plugins.servers = plugins.servers.filter((s) => s.name !== name); },
    async readSkill(name) {
      const item = plugins.skills.find((s) => s.name === name);
      return { description: item?.description ?? "", body: bodies.get(name) ?? `# ${item?.title ?? name}\n\n先用 update_plan 列出步骤，做完一步更新一步。\n\n1. **重现**：找到能稳定触发问题的命令。\n2. **定位**：一次验证一个猜想，说出证据。\n3. **验证**：运行 \`npm test\`。`, files: name === "frontend-design" ? ["examples/landing.html"] : [], };
    },
    async saveSkill({ name, description, body }, replace) {
      bodies.set(name, body);
      const old = replace && plugins.skills.find((s) => s.name === name);
      if (old) { Object.assign(old, { description, title: /^#\s+(.+)$/m.exec(body)?.[1] ?? name }); return; }
      plugins.skills.push({ name, description, title: /^#\s+(.+)$/m.exec(body)?.[1] ?? name, workflow: false, builtin: false, on: true, origin: "mine" });
    },
    async importSkill() { return false; },
    async removeSkill(name) { plugins.skills = plugins.skills.filter((s) => s.name !== name); },
    async allowComputer() { plugins.features.find((item) => item.id === "computer")!.ready = true; return true; },
  };
}
