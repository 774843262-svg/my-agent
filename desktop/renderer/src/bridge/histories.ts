import type { Lang } from "../i18n/messages";
import { itemsFromPlaceholders } from "./redact";
import { cartStory } from "./story";
import { createRecorder, type ApprovalResult, type StoryContext, type StoryFn } from "./storyContext";
import type { AgentEvent, StoredEvent } from "./types";

export interface HistoryDef {
  id: string;
  workspace: string;
  minutesAgo: number;
  title: Record<Lang, string>;
  userText: Record<Lang, string>;
  story: StoryFn;
  decisions?: (lang: Lang) => ApprovalResult[];
}

// ---------- 同步 dist（出错会话） ----------

const DEPLOY_README = `# 部署说明

1. 构建：\`npm run build\`
2. 同步：\`rsync -av --delete dist/ staging:/srv/app/\`
3. 同步后请让运维确认健康检查

注意：不要把 .env 同步到服务器，密钥由部署平台注入。`;

const DEPLOY_SEARCH = `deploy/README.md:4:2. 同步：\`rsync -av --delete dist/ staging:/srv/app/\`
deploy/notes.md:12:上次同步用了 --delete，会清空目标目录`;

const BUILD_OK = `> notes-cli@0.2.1 build
> vite build

vite v8.4.4 building for production...
✓ 24 modules transformed.
dist/index.html                 0.62 kB
dist/assets/index-9f2c.css      4.11 kB
dist/assets/index-9f2c.js     148.32 kB

✓ built in 1.42s`;

const RSYNC_OK = `sending incremental file list
deleting assets/index-old.js
index.html
assets/index-9f2c.js
assets/index-9f2c.css

sent 41,230 bytes  received 285 bytes  27,683.33 bytes/sec
total size is 39,812  speedup is 0.95`;

export async function deploySyncStory(ctx: StoryContext): Promise<void> {
  const ws = "~/projects/notes-cli";
  await ctx.wait(900);
  await ctx.tool("read_file", { path: "deploy/README.md", offset: 1, limit: 40 }, DEPLOY_README, { ms: 110 });
  await ctx.wait(300);
  await ctx.tool("search", { pattern: "rsync", path: "deploy" }, DEPLOY_SEARCH, { ms: 140 });
  await ctx.wait(500);
  ctx.blocked(
    "shell",
    { command: "cat .env", timeout_sec: 10 },
    ctx.pick("策略拦截：这条命令会读取密钥文件", "Blocked by policy: this command would read a secret file"),
    [{ type: "api_key", count: 1 }],
  );
  await ctx.wait(600);

  const build = await ctx.approval({
    name: "shell",
    args: { command: "npm run build", timeout_sec: 180 },
    action: { kind: "shell", command: "npm run build", cwd: ws },
    result: BUILD_OK,
    ms: 2600,
  });
  if (!build) return;

  if (!build.approved) {
    ctx.say(
      "好的，不构建。同步命令是 `rsync -av --delete dist/ staging:/srv/app/`，你确认 dist 没问题后我再同步。",
      "Understood, no build. The sync command is `rsync -av --delete dist/ staging:/srv/app/`; I will sync once you confirm dist is good.",
    );
    await ctx.wait(500);
  }

  if (ctx.recorded && ctx.attempt <= 1) {
    ctx.finish(
      "error",
      640,
      ctx.pick(
        "模型服务没有响应：连接超时（30 秒）。",
        "The model service did not respond: the connection timed out after 30 seconds.",
      ),
    );
    return;
  }

  const sync = await ctx.approval({
    name: "shell",
    args: { command: "rsync -av --delete dist/ staging:/srv/app/", timeout_sec: 120 },
    action: { kind: "shell", command: "rsync -av --delete dist/ staging:/srv/app/", cwd: ws },
    result: RSYNC_OK,
    ms: 3200,
  });
  if (!sync) return;

  await ctx.wait(500);
  if (sync.approved) {
    ctx.say("已同步到 staging，删掉了 1 个旧文件。", "Synced to staging and removed 1 stale file.");
  } else {
    ctx.say("没有同步，dist 保持在本机。", "Nothing was synced; dist stays on this machine.");
  }
  ctx.finish("done", 1260);
}

// ---------- 拆分导出模块（用户取消） ----------

const EXPORT_SEARCH = `src/reports/export.js:6:export function exportCsv(rows) {
src/reports/export.js:11:export function exportPdf(rows) {
src/reports/index.js:1:export { exportCsv, exportPdf } from "./export.js";`;

const EXPORT_SOURCE = `import { toCsvRow } from "./format.js";

export function exportCsv(rows) {
  const lines = rows.map(toCsvRow);
  return lines.join("\\n");
}

export function exportPdf(rows) {
  const lines = rows.map(toCsvRow);
  return renderPdf(lines);
}

function renderPdf(lines) {
  return { pages: [lines] };
}`;

const FORMAT_SOURCE = `export function toCsvRow(row) {
  return Object.values(row).join(",");
}`;

const INDEX_SOURCE = `export { exportCsv, exportPdf } from "./export.js";`;

export async function refactorAbortStory(ctx: StoryContext): Promise<void> {
  await ctx.wait(900);
  await ctx.tool("search", { pattern: "exportCsv", path: "src/reports", glob: "*.js" }, EXPORT_SEARCH, { ms: 150 });
  await ctx.wait(280);
  await ctx.tool("read_file", { path: "src/reports/export.js", offset: 1, limit: 60 }, EXPORT_SOURCE, { ms: 110 });
  await ctx.wait(240);
  await ctx.tool("read_file", { path: "src/reports/format.js", offset: 1, limit: 40 }, FORMAT_SOURCE, { ms: 90 });
  await ctx.wait(260);
  await ctx.tool("read_file", { path: "src/reports/index.js", offset: 1, limit: 20 }, INDEX_SOURCE, { ms: 80 });

  if (ctx.recorded) {
    ctx.finish("aborted", 980);
    return;
  }

  await ctx.wait(600);
  ctx.say(
    "我先说方案，不动代码：把 `export.js` 拆成 `csv.js` 和 `pdf.js`，`format.js` 里的 `toCsvRow` 留着共用，`index.js` 改成从两个模块导出。确认后我再提修改。",
    "Here is the plan before I touch anything: split `export.js` into `csv.js` and `pdf.js`, keep `toCsvRow` in `format.js` shared, and have `index.js` re-export from both. I will propose the edits once you confirm.",
  );
  ctx.finish("done", 1120);
}

// ---------- 写接口文档（回复被截断） ----------

const API_DOC_SOURCE = `# notes-cli 接口草稿

TODO：补全四个命令的参数表和示例。

- note add
- note list
- note show
- note rm

问题反馈：[[email:1]]`;

const LONG_REPLY_ZH = `## 笔记接口

\`notes-cli\` 提供四个命令，都接受 \`--json\` 输出机器可读的结果。

### note add

新增一条笔记。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| \`title\` | string | 是 | 标题，最长 120 字符 |
| \`body\` | string | 是 | 正文，支持 Markdown |
| \`tags\` | string[] | 否 | 标签，逗号分隔 |
| \`pinned\` | boolean | 否 | 是否置顶，默认 \`false\` |

\`\`\`bash
notes add --title "周会" --tags work,weekly --pinned
\`\`\`

### note list

按更新时间倒序列出笔记。

- \`--tag <tag>\`：只列出含该标签的笔记
- \`--limit <n>\`：最多返回 n 条，默认 20
- \`--json\`：输出 JSON 数组

### note show

\`\`\`bash
notes show 2026-03-14-weekly
\`\`\`

输出正文和元信息；加 \`--raw\` 时只输出正文。

### note rm

删除一条笔记，需要 \`--yes\` 确认，否则只打印将要删除的`;

const LONG_REPLY_EN = `## Note commands

\`notes-cli\` has four commands, and each accepts \`--json\` for machine-readable output.

### note add

Adds a note.

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| \`title\` | string | yes | Title, at most 120 characters |
| \`body\` | string | yes | Body, Markdown supported |
| \`tags\` | string[] | no | Comma-separated tags |
| \`pinned\` | boolean | no | Pin the note, defaults to \`false\` |

\`\`\`bash
notes add --title "Weekly" --tags work,weekly --pinned
\`\`\`

### note list

Lists notes, newest first.

- \`--tag <tag>\`: only notes with that tag
- \`--limit <n>\`: at most n notes, defaults to 20
- \`--json\`: print a JSON array

### note show

\`\`\`bash
notes show 2026-03-14-weekly
\`\`\`

Prints the body and metadata; \`--raw\` prints the body only.

### note rm

Deletes a note and needs \`--yes\`; otherwise it only prints what would be deleted`;

export async function docsLengthStory(ctx: StoryContext): Promise<void> {
  await ctx.wait(900);
  if (!ctx.recorded) {
    ctx.say(
      "接上文 `note rm`：\n\n……否则只打印将要删除的笔记标题，不动文件。\n\n```bash\nnotes rm 2026-03-14-weekly --yes\n```\n\n四个命令都写完了。",
      "Continuing from `note rm`:\n\n…without touching any file.\n\n```bash\nnotes rm 2026-03-14-weekly --yes\n```\n\nAll four commands are now covered.",
    );
    ctx.finish("done", 640);
    return;
  }
  await ctx.tool("read_file", { path: "docs/api.md", offset: 1, limit: 120 }, API_DOC_SOURCE, { ms: 130 });
  ctx.redact("tool_result", [{ type: "email", count: 1 }]);
  await ctx.wait(800);
  ctx.say(LONG_REPLY_ZH, LONG_REPLY_EN);
  ctx.finish("length", 8200);
}

// ---------- 迁移到 TypeScript（30 步上限） ----------

const LEDGER_FILES = [
  "src/ledger/parser.js", "src/ledger/writer.js", "src/ledger/format.js", "src/ledger/date.js",
  "src/ledger/currency.js", "src/ledger/table.js", "src/ledger/totals.js", "src/ledger/filter.js",
  "src/ledger/sort.js", "src/ledger/import.js", "src/ledger/export.js", "src/ledger/schema.js",
  "src/ledger/validate.js", "src/ledger/config.js", "src/ledger/audit.js", "src/ledger/index.js",
];

const LEDGER_PATTERNS = [
  "parseRow", "toFixed", "Date", "throw new Error", "export function", "import ", "TODO",
  "any", "require(", "@ts-ignore", "Number(", "slice(", "map(", "filter(",
];

const READ_TEMPLATES: readonly string[][] = [
  ["export function NAME(input) {", "  if (!input) throw new Error(\"empty input\");", "  return input.trim();", "}"],
  ["export const NAME = {", "  parse: (row) => row.split(\",\"),", "  format: (cells) => cells.join(\",\"),", "};"],
  ["export class NAME {", "  constructor(options) {", "    this.options = options;", "  }", "}"],
  ["export function NAME(rows) {", "  return rows.filter(Boolean).map(normalize);", "}"],
];

const CONFIG_SOURCE = `// src/ledger/config.js
export const LEDGER_API = {
  endpoint: "https://ledger.internal/v1",
  key: "[[api_key:1]]",
  support: "[[email:1]]",
};`;

const AUDIT_SOURCE = `// src/ledger/audit.js
export function auditContact(user) {
  // 联系人：[[phone:1]]
  return { ...user, audited: true };
}`;

function readResult(path: string, index: number): string {
  if (path.endsWith("config.js")) return CONFIG_SOURCE;
  if (path.endsWith("audit.js")) return AUDIT_SOURCE;
  const name = path.slice(path.lastIndexOf("/") + 1).replace(".js", "");
  const template = READ_TEMPLATES[index % READ_TEMPLATES.length] ?? [];
  return [`// ${path}`, ...template.map((line) => line.replace("NAME", name))].join("\n");
}

function searchResult(pattern: string, index: number): string {
  const a = LEDGER_FILES[index % LEDGER_FILES.length] ?? "src/ledger/index.js";
  const b = LEDGER_FILES[(index + 5) % LEDGER_FILES.length] ?? "src/ledger/index.js";
  return [`${a}:${11 + index * 2}:  ${pattern}(row)`, `${b}:${24 + index}:  return ${pattern}`].join("\n");
}

export async function tsMigrationStory(ctx: StoryContext): Promise<void> {
  await ctx.wait(900);
  for (const [index, path] of LEDGER_FILES.entries()) {
    await ctx.wait(110);
    await ctx.tool("read_file", { path, offset: 1, limit: 80 }, readResult(path, index), { ms: 80 + (index % 4) * 20 });
    if (path.endsWith("config.js")) ctx.redact("tool_result", [{ type: "api_key", count: 1 }, { type: "email", count: 1 }]);
    if (path.endsWith("audit.js")) ctx.redact("tool_result", [{ type: "phone", count: 1 }]);
  }
  for (const [index, pattern] of LEDGER_PATTERNS.entries()) {
    await ctx.wait(140);
    await ctx.tool("search", { pattern, path: "src/ledger", glob: "*.js" }, searchResult(pattern, index), { ms: 130 });
  }
  ctx.finish("limit", 48200);
}

// ---------- 历史会话 ----------

export const HISTORIES: readonly HistoryDef[] = [
  {
    id: "s-cart",
    workspace: "~/projects/demo-shop",
    minutesAgo: 25,
    title: { zh: "购物车折扣算错了", en: "Cart discount is wrong" },
    userText: {
      zh: "购物车结算时折扣算错了：满 300 减 50 的券，订单正好 300 元时没有生效，麻烦修一下。有问题可以打给我，手机号 [[phone:1]]，或者发邮件到 [[email:1]]。",
      en: "The cart discount is wrong: the save-50-over-300 coupon does nothing when the order is exactly 300. Please fix it. You can call me at [[phone:1]] or email [[email:1]].",
    },
    story: cartStory,
  },
  {
    id: "s-error",
    workspace: "~/projects/notes-cli",
    minutesAgo: 185,
    title: { zh: "同步 dist 到测试服务器", en: "Sync dist to staging" },
    userText: {
      zh: "把 dist 同步到测试服务器，地址和命令在 deploy/README.md 里。",
      en: "Sync dist to the staging server. The address and command are in deploy/README.md.",
    },
    story: deploySyncStory,
    decisions: (lang) => [
      { approved: false, reason: lang === "zh" ? "先别构建，dist 还没确认" : "Don't build yet, dist isn't confirmed" },
    ],
  },
  {
    id: "s-length",
    workspace: "~/projects/notes-cli",
    minutesAgo: 1420,
    title: { zh: "写接口说明文档", en: "Write the API reference" },
    userText: {
      zh: "给 docs/api.md 写一份完整的中文接口说明，包含所有参数和示例。",
      en: "Write a complete API reference for docs/api.md with every parameter and an example.",
    },
    story: docsLengthStory,
  },
  {
    id: "s-abort",
    workspace: "~/projects/ledger-tools",
    minutesAgo: 2900,
    title: { zh: "拆分导出模块", en: "Split the export module" },
    userText: {
      zh: "把 src/reports 里的导出逻辑拆成两个模块，CSV 和 PDF 分开。",
      en: "Split the export logic in src/reports into two modules, one for CSV and one for PDF.",
    },
    story: refactorAbortStory,
  },
  {
    id: "s-limit",
    workspace: "~/projects/ledger-tools",
    minutesAgo: 5760,
    title: { zh: "迁移到 TypeScript", en: "Migrate to TypeScript" },
    userText: {
      zh: "把 src/ledger 下的所有文件迁移到 TypeScript，先把类型补全。",
      en: "Migrate everything under src/ledger to TypeScript, starting with the types.",
    },
    story: tsMigrationStory,
  },
];

export async function buildHistorySession(def: HistoryDef, lang: Lang): Promise<StoredEvent[]> {
  const events: StoredEvent[] = [];
  let clock = Date.now() - def.minutesAgo * 60_000;
  const emit = (event: AgentEvent) => {
    clock += 1400 + (events.length % 5) * 320;
    events.push({ ts: new Date(clock).toISOString(), event });
  };

  const turnId = `h-${def.id}`;
  const userText = def.userText[lang];
  emit({ type: "user", turnId, content: userText });
  const items = itemsFromPlaceholders(userText);
  if (items.length > 0) emit({ type: "redacted", turnId, at: "user_input", items });

  const ctx = createRecorder({ turnId, lang, attempt: 1, decisions: def.decisions?.(lang), emit });
  await def.story(ctx);
  return events;
}
