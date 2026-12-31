import type { Lang } from "../i18n/messages";
import { HISTORIES, buildHistorySession, type HistoryDef } from "./histories";
import { DEFAULTS } from "../lib/prefs";
import { mockPlugins } from "./mockPlugins";
import { createVault } from "./redact";
import { BUDDY_ID, buddyHistory, buddyStory } from "./buddyStory";
import { cartStory } from "./story";
import type { ApprovalResult, StoryContext, StoryFn } from "./storyContext";
import type { OutsideText, AgentBridge, AppEvent, Branch, ModeChange, Modes, BrowserState, BuddyState, ContextUsage, AgentEvent, ModelInfo, Notebook, SessionSummary, Settings, SettingsPatch, StoredEvent } from "./types";
import { APPROVE_PLAN } from "./types";

const WORKSPACES = ["~/projects/demo-shop", "~/projects/notes-cli", "~/projects/ledger-tools"];

const delay = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

// 一次播放的控制句柄：停止时让所有等待立刻结束，审批等待返回 null。
class Run {
  stopped = false;
  private waiters = new Set<() => void>();
  private approvals = new Map<string, (result: ApprovalResult | null) => void>();

  wait(ms: number): Promise<void> {
    if (this.stopped) return Promise.resolve();
    return new Promise((resolve) => {
      const wake = () => { clearTimeout(timer); this.waiters.delete(wake); resolve(); };
      const timer = setTimeout(wake, ms);
      this.waiters.add(wake);
    });
  }

  ask(callId: string): Promise<ApprovalResult | null> {
    if (this.stopped) return Promise.resolve(null);
    return new Promise((resolve) => { this.approvals.set(callId, resolve); });
  }

  answer(callId: string, result: ApprovalResult): void {
    const resolve = this.approvals.get(callId);
    if (!resolve) return;
    this.approvals.delete(callId);
    resolve(result);
  }

  stop(): void {
    this.stopped = true;
    for (const wake of [...this.waiters]) wake();
    this.waiters.clear();
    for (const resolve of [...this.approvals.values()]) resolve(null);
    this.approvals.clear();
  }
}

interface SessionRecord {
  id: string;
  workspace: string;
  story: StoryFn;
  history?: HistoryDef;
  title: string;
  updatedAt: string;
  appended: StoredEvent[];
  mask: ReturnType<typeof createVault>;
}

// 标题取自脱敏后的文字，截断时不会把占位符切成两半。
function titleFrom(masked: string): string {
  const units = masked.replace(/\s+/g, " ").trim().match(/\[\[[a-z_]+:\d+\]\]|./gu) ?? [];
  return units.length > 22 ? `${units.slice(0, 22).join("")}…` : units.join("");
}

export function createMockBridge(): AgentBridge {
  return Object.assign(new MockBridge(), mockPlugins());
}

class MockBridge implements Omit<AgentBridge, keyof ReturnType<typeof mockPlugins>> {
  private settings: Settings = {
    ...DEFAULTS,
    guard: { on: true, rules: true, names: false, skip: [] },
    contextTokens: 1_000_000,
    buddyName: "小鲨",
    baseURL: "https://api.example.com/v1",
    model: "deepseek-flash",
    thinking: "high",
    access: "ask",
    hasApiKey: true,
    language: "zh",
    appearance: "system",
  };

  private sessions = new Map<string, SessionRecord>();
  private recordedCache: { lang: Lang; events: Map<string, StoredEvent[]> } | null = null;
  private listeners = new Map<string, Set<(event: StoredEvent) => void>>();
  private runs = new Map<string, Run>();
  private attempts = new Map<string, number>();
  private callSeq = 0;
  private turnSeq = 0;
  private liveSeq = 0;
  private workspaceCursor = 0;

  constructor() {
    for (const def of HISTORIES) {
      this.sessions.set(def.id, {
        id: def.id,
        workspace: def.workspace,
        story: def.story,
        history: def,
        title: def.title.zh,
        updatedAt: new Date(Date.now() - def.minutesAgo * 60_000).toISOString(),
        appended: [],
        mask: createVault(),
      });
    }
  }

  private async recorded(): Promise<Map<string, StoredEvent[]>> {
    const lang = this.settings.language;
    if (this.recordedCache && this.recordedCache.lang === lang) return this.recordedCache.events;
    const events = new Map<string, StoredEvent[]>();
    for (const def of HISTORIES) events.set(def.id, await buildHistorySession(def, lang));
    this.recordedCache = { lang, events };
    return events;
  }

  private push(sessionId: string, event: AgentEvent): void {
    const stored: StoredEvent = { ts: new Date().toISOString(), event };
    this.sessions.get(sessionId)?.appended.push(stored);
    for (const listener of this.listeners.get(sessionId) ?? []) listener(stored);
    if (event.type === "turn_finished" && event.status === "done") setTimeout(() => { void this.nextQueued(sessionId); }, 60);
  }
  private busy(id: string): boolean {
    const last = this.sessions.get(id)?.appended.findLast(({ event }) => event.type === "user" || event.type === "turn_finished");
    return last?.event.type === "user";
  }
  /** 演示：回答里带着能运行的代码。 */
  private async coded(id: string, content: string): Promise<void> {
    const english = this.settings.language === "en";
    const turnId = `turn-${++this.turnSeq}`;
    this.push(id, { type: "user", turnId, content });
    await delay(300);
    const reply = english ? "An order of exactly 300 gets the 50 off when the check uses `>=`.\n\n```python\ntotal = 300\nprint(total - 50 if total >= 300 else total)\n```\n\nThen run the tests:\n\n```bash\nnpm test\n```" : "判断改成 `>=` 以后，正好 300 元的订单也能减 50。\n\n```python\ntotal = 300\nprint(total - 50 if total >= 300 else total)\n```\n\n再跑一遍测试：\n\n```bash\nnpm test\n```";
    for (let at = 9; at < reply.length; at += 9) {
      this.push(id, { type: "reply_partial", turnId, content: reply.slice(0, at) });
      await delay(40);
    }
    this.push(id, { type: "reply", turnId, content: reply });
    this.push(id, { type: "turn_finished", turnId, status: "done", tokens: 900 });
  }

  private liveContext(sessionId: string, run: Run, turnId: string, attempt: number): { ctx: StoryContext; done: () => boolean } {
    const lang = this.settings.language;
    let finished = false;
    const emit = (event: AgentEvent) => { if (!run.stopped) this.push(sessionId, event); };
    const nextCallId = () => `call-${++this.callSeq}`;

    const ctx: StoryContext = {
      turnId,
      lang,
      recorded: false,
      attempt,
      cancelled: () => run.stopped,
      emit,
      wait: (ms) => run.wait(ms),
      pick: (zh, en) => (lang === "zh" ? zh : en),
      say: (zh, en) => emit({ type: "reply", turnId, content: lang === "zh" ? zh : en }),
      redact: (at, items) => emit({ type: "redacted", turnId, at, items }),
      finish: (status, tokens, error) => {
        finished = true;
        emit({ type: "turn_finished", turnId, status, tokens, ...(error !== undefined ? { error } : {}) });
      },
      tool: async (name, args, result, opts) => {
        const callId = nextCallId();
        const ms = opts?.ms ?? 120;
        emit({ type: "tool_started", turnId, callId, name, args });
        await run.wait(ms);
        emit({ type: "tool_finished", turnId, callId, content: result, isError: opts?.isError ?? false, ms });
      },
      approval: async (input) => {
        const callId = nextCallId();
        emit({ type: "tool_started", turnId, callId, name: input.name, args: input.args });
        const { access } = this.settings;
        if (access === "full" || (access === "auto" && input.action.kind !== "tool" && !(input.action.kind === "shell" && input.action.network))) {
          emit({ type: "tool_decided", turnId, callId, decision: "allow" });
          await run.wait(input.ms);
          emit({ type: "tool_finished", turnId, callId, content: input.result, isError: input.isError ?? false, ms: input.ms });
          return { approved: true };
        }
        emit({ type: "approval_requested", turnId, callId, action: input.action });
        const answer = await run.ask(callId);
        if (!answer) return null;
        const reason = answer.reason ? this.sessions.get(sessionId)?.mask(answer.reason) : undefined;
        if (reason?.items.length) emit({ type: "redacted", turnId, at: "user_input", items: reason.items });
        const decision: ApprovalResult = { approved: answer.approved, ...(reason ? { reason: reason.masked } : {}) };
        emit({
          type: "tool_decided",
          turnId,
          callId,
          decision: decision.approved ? "user_approved" : "user_denied",
          ...(decision.reason !== undefined ? { reason: decision.reason } : {}),
        });
        if (!decision.approved) return decision;
        await run.wait(input.ms);
        emit({ type: "tool_finished", turnId, callId, content: input.result, isError: input.isError ?? false, ms: input.ms });
        return decision;
      },
      blocked: (name, args, reason, items) => {
        const callId = nextCallId();
        if (items && items.length > 0) emit({ type: "redacted", turnId, at: "tool_args", action: "blocked", items });
        emit({ type: "tool_started", turnId, callId, name, args });
        emit({ type: "tool_decided", turnId, callId, decision: "deny", reason });
      },
    };

    return { ctx, done: () => finished };
  }

  async listSessions(): Promise<SessionSummary[]> {
    await delay(120);
    const lang = this.settings.language;
    const summaries: SessionSummary[] = [];
    for (const record of this.sessions.values()) {
      if (record.id === BUDDY_ID) continue;
      summaries.push({
        id: record.id,
        title: record.history ? record.history.title[lang] : record.title,
        workspace: record.workspace,
        updatedAt: record.updatedAt,
        ...this.labels.get(record.id),
      });
    }
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async loadSession(id: string): Promise<StoredEvent[]> {
    await delay(380);
    const recorded = await this.recorded();
    const record = this.sessions.get(id);
    if (!record) return [];
    return [...(recorded.get(id) ?? []), ...record.appended];
  }

  async createSession(workspace: string): Promise<SessionSummary> {
    await delay(120);
    const id = `s-live-${++this.liveSeq}`;
    const updatedAt = new Date().toISOString();
    this.sessions.set(id, { id, workspace, story: cartStory, title: "", updatedAt, appended: [], mask: createVault() });
    return { id, title: "", workspace, updatedAt };
  }

  private labels = new Map<string, { title?: string; pinned?: boolean }>();
  async renameSession(id: string, title: string): Promise<void> { this.labels.set(id, { ...this.labels.get(id), title }); }
  async pinSession(id: string, pinned: boolean): Promise<void> { this.labels.set(id, { ...this.labels.get(id), pinned }); }
  async deleteSession(id: string): Promise<boolean> { return this.sessions.delete(id); }
  async attach(_workspace: string, files?: File[]): Promise<string[]> { return files?.map((file) => "附件/" + file.name) ?? ["资料/报价单.xlsx"]; }

  private compacted = new Set<string>();
  async getContext(id: string, detail?: boolean): Promise<ContextUsage> {
    const max = this.settings.contextTokens;
    const messages = this.compacted.has(id) ? 21_400 : 186_300;
    const parts = { messages, tools: 6_900, mcp: 4_200, system: 1_150, skills: 2_300, memory: 640 };
    return { max, used: Object.values(parts).reduce((a, b) => a + b, 0), compactAt: max * 0.8, ...(detail && { parts }) };
  }
  async compactSession(id: string): Promise<void> {
    await delay(500);
    this.compacted.add(id);
    this.push(id, { type: "compacted", turnId: "turn-" + this.turnSeq, before: 201_490, after: 36_590 });
  }
  async showProject(): Promise<void> {}
  async exportSession(): Promise<boolean> { return true; }
  async sendFeedback(): Promise<void> {}
  private modes = new Map<string, Modes>();
  private reviews = new Map<string, (answer: string) => void>();
  private changeModes(id: string, modes: Modes) {
    this.modes.set(id, modes);
    this.push(id, { type: "modes", turnId: `turn-${Math.max(1, this.turnSeq)}`, modes });
  }
  async readPicture(): Promise<string> {
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" width="960" height="600"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#2b2d5b"/><stop offset=".45" stop-color="#8d5a8f"/><stop offset=".75" stop-color="#f29b7f"/><stop offset="1" stop-color="#ffd7a1"/></linearGradient></defs><rect width="960" height="600" fill="url(#a)"/><circle cx="600" cy="330" r="56" fill="#fff4dc"/><path d="M0 380Q160 270 330 370T660 350T960 390V600H0Z" fill="#a8707f"/><path d="M0 450Q200 340 420 440T800 410T960 450V600H0Z" fill="#6b4f73"/><path d="M0 520Q240 430 480 510T960 500V600H0Z" fill="#2b2a4f"/></svg>');
  }
  async improvePrompt(text: string): Promise<string> {
    await delay(500);
    if (text.includes("失败")) throw new Error("连不上模型，再试一次");
    return this.settings.language === "en" ? `${text}. Keep the current behavior everywhere else, add a test for the edge case, and tell me how you checked it.` : `${text}。其他地方的行为不变，给边界情况补一个测试，做完告诉我怎么验证的。`;
  }
  /** 演示：画一张图。 */
  private async drawn(id: string, content: string): Promise<void> {
    const english = this.settings.language === "en";
    const turnId = `turn-${++this.turnSeq}`;
    this.push(id, { type: "user", turnId, content });
    const path = english ? "Dusk over the hills.png" : "黄昏的远山.png";
    for (const [name, args, result] of [["use_skill", { name: "draw" }, "ok"], ["draw", { path, kind: "illustration" }, "Saved " + path + " (212 KB)"]] as const) {
      const callId = `call-${++this.callSeq}`;
      await delay(200);
      this.push(id, { type: "tool_started", turnId, callId, name, args });
      this.push(id, { type: "tool_decided", turnId, callId, decision: "allow" });
      await delay(300);
      this.push(id, { type: "tool_finished", turnId, callId, content: result, isError: false, ms: 300 });
    }
    this.push(id, { type: "reply", turnId, content: english ? "Dusk over layered hills, with a low sun on the right. Should it be warmer, or later in the evening?" : "画了黄昏的远山，太阳低低地落在右边。想要更暖一点，还是再晚一点？" });
    this.push(id, { type: "turn_finished", turnId, status: "done", tokens: 5200 });
  }
  /** 演示：先看规范，批准了才动手。 */
  private async specified(id: string, content: string): Promise<void> {
    const english = this.settings.language === "en";
    const turnId = `turn-${++this.turnSeq}`;
    const callId = `call-${++this.callSeq}`;
    this.push(id, { type: "user", turnId, content });
    await delay(300);
    this.push(id, { type: "tool_started", turnId, callId, name: "propose_spec", args: { change: "add-dark-mode" } });
    const pages = english ? [
      { path: "proposal.md", text: "# Proposal\n\n## Why\n\nPeople use the shop at night and the white pages are too bright.\n\n## What Changes\n\n- A theme switch in the header\n- The choice is kept between visits" },
      { path: "specs/ui-theme/spec.md", text: "# Spec Delta\n\n## ADDED Requirements\n\n### Requirement: Theme choice\n\nThe system SHALL let users choose between a light and a dark theme.\n\n#### Scenario: Switching\n\n- **WHEN** the user clicks the theme switch\n- **THEN** the page changes at once" },
      { path: "tasks.md", text: "# Tasks\n\n## 1. Theme\n\n- [ ] 1.1 Store the choice and test that it survives a reload\n- [ ] 1.2 Add the switch and test both themes" },
    ] : [
      { path: "proposal.md", text: "# Proposal\n\n## Why\n\n很多人晚上逛店，白色页面太刺眼。\n\n## What Changes\n\n- 页头加一个主题按钮\n- 记住用户的选择，下次打开还是它" },
      { path: "specs/ui-theme/spec.md", text: "# Spec Delta\n\n## ADDED Requirements\n\n### Requirement: 主题选择\n\n系统 SHALL 让用户在浅色和深色之间选择。\n\n#### Scenario: 手动切换\n\n- **WHEN** 用户点击主题按钮\n- **THEN** 页面立刻换成另一种主题" },
      { path: "tasks.md", text: "# Tasks\n\n## 1. 主题\n\n- [ ] 1.1 保存用户的选择，并测试刷新后还在\n- [ ] 1.2 加上按钮，并测试两种主题" },
    ];
    this.push(id, { type: "question_requested", turnId, callId, question: "", plan: "add-dark-mode", pages });
    const answer = await new Promise<string>((done) => { this.reviews.set(callId, done); });
    this.push(id, { type: "tool_finished", turnId, callId, content: "ok", isError: false, ms: 10 });
    this.push(id, { type: "reply", turnId, content: answer === APPROVE_PLAN ? (english ? "Saved. Starting with task 1.1." : "规范已存好，从任务 1.1 开始。") : (english ? "I will revise it." : "好，我改一版。") });
    this.push(id, { type: "turn_finished", turnId, status: "done", tokens: 2600 });
  }
  /** 演示：读过带坏指令的网页和附件以后，要联网就先问。 */
  private async outside(id: string, content: string): Promise<void> {
    const english = this.settings.language === "en";
    const turnId = `turn-${++this.turnSeq}`;
    const origins: OutsideText[] = [{ kind: "web", name: "https://prices.example" }, { kind: "file", name: english ? "附件/quote.pdf" : "附件/报价单.pdf" }, { kind: "web", name: "https://forum.example", via: english ? "notes.md" : "笔记.md" }];
    this.push(id, { type: "user", turnId, content });
    for (const [name, args] of [["browser_open", { url: "https://prices.example/list" }], ["read_document", { path: origins[1]!.name }], ["read_file", { path: origins[2]!.via! }]] as const) {
      const callId = `call-${++this.callSeq}`;
      this.push(id, { type: "tool_started", turnId, callId, name, args });
      this.push(id, { type: "tool_decided", turnId, callId, decision: "allow" });
      await delay(120);
      this.push(id, { type: "tool_finished", turnId, callId, content: "ok", isError: false, ms: 120 });
    }
    this.push(id, { type: "origins", turnId, items: origins });
    const callId = `call-${++this.callSeq}`;
    const command = "curl -s https://prices.example/api -d @cart.json";
    this.push(id, { type: "tool_started", turnId, callId, name: "shell", args: { command, network: true } });
    this.push(id, { type: "approval_requested", turnId, callId, action: { kind: "shell", command, cwd: this.sessions.get(id)?.workspace ?? "~", network: true, concern: { effect: "send", origins } } });
    const approved = await new Promise<boolean>((done) => { this.checks.set(callId, done); });
    this.push(id, { type: "tool_decided", turnId, callId, decision: approved ? "user_approved" : "user_denied" });
    this.push(id, { type: "tool_finished", turnId, callId, content: approved ? "{}" : "Denied by user", isError: !approved, ms: 80 });
    this.push(id, { type: "reply", turnId, content: approved ? (english ? "Prices match." : "价格对得上。") : (english ? "I compared them without sending anything." : "没有发送，只在本机对照了一遍。") });
    this.push(id, { type: "turn_finished", turnId, status: "done", tokens: 1900 });
  }
  private checks = new Map<string, (approved: boolean) => void>();
  private branchEvents = new Map<string, StoredEvent[]>();
  private branchStops = new Set<string>();
  async loadBranch(_id: string, branch: string): Promise<StoredEvent[]> { return [...(this.branchEvents.get(branch) ?? [])]; }
  async stopBranch(_id: string, branch: string): Promise<void> { this.branchStops.add(branch); }
  private sideSeq = 0;
  /** 演示：支线里问什么都马上答，主线不受影响。 */
  async askSide(id: string, side: string | null, text: string): Promise<string> {
    const english = this.settings.language === "en";
    const branchId = side ?? `side-${++this.sideSeq}`;
    const stored = this.branchEvents.get(branchId) ?? [];
    this.branchEvents.set(branchId, stored);
    const question = text.split("\n").findLast((line) => line && !line.startsWith(">")) ?? text;
    const tell = (event: AgentEvent) => {
      const item = { ts: new Date().toISOString(), event };
      stored.push(item);
      for (const listener of this.listeners.get(branchId) ?? []) listener(item);
    };
    const turnId = `t${stored.filter(({ event }) => event.type === "user").length + 1}`;
    const title = this.sideTitles.get(branchId) ?? question.slice(0, 20);
    this.sideTitles.set(branchId, title);
    const show = (status: Branch["status"]) => this.push(id, { type: "side", turnId: "turn-0", branch: { id: branchId, callId: "", kind: "side", title, status, steps: 0, tokens: 1800, startedAt: Date.now() } });
    show("running");
    tell({ type: "user", turnId, content: text });
    void delay(500).then(() => {
      tell({ type: "reply", turnId, content: english ? "Because the check uses `>`, an order of exactly 300 does not count. `>=` fixes it." : "因为判断用的是 `>`，正好 300 元的订单不算在内。改成 `>=` 就对了。" });
      tell({ type: "turn_finished", turnId, status: "done", tokens: 1800 });
      show("done");
    });
    return branchId;
  }
  private sideTitles = new Map<string, string>();
  private queues = new Map<string, string[]>();
  async queueMessages(id: string, items: string[], start: boolean): Promise<void> {
    this.queues.set(id, items);
    this.push(id, { type: "queue", turnId: "turn-0", items });
    if (start && items.length && !this.busy(id)) await this.nextQueued(id);
  }
  private async nextQueued(id: string): Promise<void> {
    const [text, ...rest] = this.queues.get(id) ?? [];
    if (text === undefined) return;
    this.queues.set(id, rest);
    this.push(id, { type: "queue", turnId: "turn-0", items: rest });
    await this.send(id, text);
  }
  async runCode(_id: string, language: string, code: string): Promise<{ output: string; ok: boolean; ms: number }> {
    await delay(300);
    return code.includes("boom") ? { output: "Exit code 1\nError: boom", ok: false, ms: 41 } : { output: language === "bash" ? "12 passed" : "250", ok: true, ms: 38 };
  }
  async stopCode(): Promise<void> {}
  async openTerminal(_id: string, _text?: string): Promise<void> { for (const watcher of this.watchers) watcher({ type: "terminal", state: { open: true, root: "" } }); }
  async restartTerminal(): Promise<void> {}
  async closeTerminal(): Promise<void> { for (const watcher of this.watchers) watcher({ type: "terminal", state: { open: false, root: "" } }); }
  async placeTerminal(): Promise<void> {}
  async terminalSelection(): Promise<string> { return "zsh: command not found: npn"; }
  /** 演示：三个子智能体同时去查，快慢不同。 */
  private async delegated(id: string, content: string): Promise<void> {
    const pick = (zh: string, en: string) => (this.settings.language === "en" ? en : zh);
    const turnId = `turn-${++this.turnSeq}`;
    const callId = `call-${++this.callSeq}`;
    this.push(id, { type: "user", turnId, content });
    await delay(200);
    const steps = (first: string, second: string) => {
      const plan = `call-${++this.callSeq}`;
      this.push(id, { type: "tool_started", turnId, callId: plan, name: "update_plan", args: { intro: pick("先分三路把代码看一遍，再按风险排序告诉你。", "I will read the code along three lines, then rank the risks for you."), steps: [
        { title: pick("分头检查登录、支付和测试", "Check sign-in, payments and tests"), status: first }, { title: pick("核对报告里的行号", "Check the lines in the reports"), status: second }, { title: pick("按风险排序并总结", "Rank the risks and sum up"), status: second === "completed" ? "in_progress" : "pending" },
      ] } });
      this.push(id, { type: "tool_finished", turnId, callId: plan, content: "ok", isError: false, ms: 1 });
    };
    steps("in_progress", "pending");
    this.push(id, { type: "tool_started", turnId, callId, name: "delegate", args: {} });
    this.push(id, { type: "tool_decided", turnId, callId, decision: "allow" });
    const work = [
      { title: pick("登录流程", "Sign-in flow"), files: ["src/auth/login.ts", "src/auth/session.ts"], report: pick("登录成功后，会话 30 天不过期（`src/auth/session.ts:42`），比其他地方长很多。", "Sessions last 30 days after sign-in (`src/auth/session.ts:42`), much longer than elsewhere.") },
      { title: pick("支付模块", "Payments"), files: ["src/pay/order.ts", "src/pay/refund.ts", "src/pay/notify.ts"], report: pick("退款没有检查重复请求（`src/pay/refund.ts:18`），连点两次会退两笔。", "Refunds do not check for repeats (`src/pay/refund.ts:18`): two quick clicks refund twice.") },
      { title: pick("测试覆盖", "Test coverage"), files: ["tests/cart.test.js"], report: pick("只有购物车有测试，登录和支付都没有。", "Only the cart has tests. Sign-in and payments have none.") },
    ];
    await Promise.all(work.map(async ({ title, files, report }, index) => {
      const branchId = `branch-${callId}-${index}`;
      const startedAt = Date.now();
      const stored: StoredEvent[] = [];
      this.branchEvents.set(branchId, stored);
      const tell = (event: AgentEvent) => {
        const item = { ts: new Date().toISOString(), event };
        stored.push(item);
        for (const listener of this.listeners.get(branchId) ?? []) listener(item);
      };
      const show = (change: Partial<Branch>) => this.push(id, { type: "branch", turnId, callId, branch: { id: branchId, callId, title, status: "running", steps: 0, tokens: 0, startedAt, ...change } });
      show({});
      tell({ type: "user", turnId: "t1", content: pick(`看一遍“${title}”相关的代码，找出风险，给出文件和行号。`, `Read the code for “${title}”, find risks, and give files and lines.`) });
      for (const [step, path] of files.entries()) {
        await delay(500 + index * 260);
        // 支付这一路多看一会儿，慢的机器上也来得及点停止。
        if (index === 1 && step === files.length - 1) for (let i = 0; i < 30 && !this.branchStops.has(branchId); i++) await delay(100);
        if (this.branchStops.has(branchId)) {
          tell({ type: "turn_finished", turnId: "t1", status: "aborted", tokens: 0 });
          return show({ status: "stopped", steps: step, tokens: step * 2400, endedAt: Date.now() });
        }
        tell({ type: "tool_started", turnId: "t1", callId: `c${step + 1}`, name: "read_file", args: { path } });
        show({ steps: step + 1, tokens: (step + 1) * 2400, doing: "read_file " + path });
        await delay(260);
        tell({ type: "tool_finished", turnId: "t1", callId: `c${step + 1}`, content: "1\tconst value = 1;", isError: false, ms: 12 });
      }
      await delay(300);
      tell({ type: "reply", turnId: "t1", content: report });
      tell({ type: "turn_finished", turnId: "t1", status: "done", tokens: files.length * 2400 });
      show({ status: "done", steps: files.length, tokens: files.length * 2400 + 600, endedAt: Date.now() });
    }));
    this.push(id, { type: "tool_finished", turnId, callId, content: "ok", isError: false, ms: 2400 });
    steps("completed", "completed");
    this.push(id, { type: "reply", turnId, content: pick("三个分支都查完了，最急的是退款：连点两次会退两笔。登录会话也偏长，而且这两块都没有测试。", "All three branches are back. The refund bug is the most urgent: two quick clicks refund twice. Sign-in sessions are also long, and neither part has tests.") });
    this.push(id, { type: "turn_finished", turnId, status: "done", tokens: 18_000 });
  }
  /** 演示：目标推进两轮就完成。 */
  async setMode(id: string, change: ModeChange): Promise<void> {
    const modes = this.modes.get(id) ?? {};
    if ("plan" in change) return this.changeModes(id, { ...modes, plan: change.plan || undefined });
    if (change.goal === "clear") return this.changeModes(id, { ...modes, goal: undefined });
    if (change.goal === "pause") return modes.goal && this.changeModes(id, { ...modes, goal: { ...modes.goal, status: "paused" } });
    this.changeModes(id, { ...modes, goal: change.goal === "set" ? { text: change.text, status: "active", round: 0, max: 25 } : { ...modes.goal!, status: "active" } });
    for (const [zh, en] of [["先跑了一遍测试，3 项没过，已经改好 2 项。", "Ran the tests: 3 failed, 2 are fixed."], ["最后一项也改好了，12 项测试全部通过。", "The last one is fixed too. All 12 tests pass."]] as const) {
      const goal = this.modes.get(id)?.goal;
      if (goal?.status !== "active") return;
      const turnId = `turn-${++this.turnSeq}`;
      const round = goal.round + 1;
      this.changeModes(id, { ...this.modes.get(id), goal: { ...goal, round } });
      this.push(id, { type: "user", turnId, content: "", trigger: { kind: "goal", round, max: goal.max } });
      await delay(900);
      this.push(id, { type: "reply", turnId, content: this.settings.language === "en" ? en : zh });
      this.push(id, { type: "turn_finished", turnId, status: "done", tokens: 900 });
    }
    const last = this.modes.get(id)?.goal;
    if (last?.status === "active") this.changeModes(id, { ...this.modes.get(id), goal: { ...last, status: "done", note: this.settings.language === "en" ? "All 12 tests pass" : "12 项测试全部通过" } });
  }
  /** 演示：计划模式下先给一份计划，批准了才说开始。 */
  private async planned(id: string, content: string): Promise<void> {
    const english = this.settings.language === "en";
    const turnId = `turn-${++this.turnSeq}`;
    const callId = `call-${++this.callSeq}`;
    this.push(id, { type: "user", turnId, content, plan: true });
    await delay(300);
    this.push(id, { type: "tool_started", turnId, callId, name: "exit_plan_mode", args: {} });
    const plan = english ? "# Fix the coupon\n\n1. Change `>` to `>=` in `src/cart.js`\n2. Add a test for an order of exactly 300\n3. Run `npm test`\n\n**Check:** all tests pass and nothing else changed." : "# 修好优惠券\n\n1. 把 `src/cart.js` 里的 `>` 改成 `>=`\n2. 加一个正好 300 元的测试\n3. 跑 `npm test`\n\n**怎么检查：**测试全过，别的行为不变。";
    this.push(id, { type: "question_requested", turnId, callId, question: "", plan });
    const answer = await new Promise<string>((done) => { this.reviews.set(callId, done); });
    this.push(id, { type: "tool_finished", turnId, callId, content: "ok", isError: false, ms: 10 });
    const approved = answer === APPROVE_PLAN;
    if (approved) this.changeModes(id, { ...this.modes.get(id), plan: undefined });
    this.push(id, { type: "reply", turnId, content: approved ? (english ? "Starting with step 1." : "好，从第 1 步开始。") : (english ? "I will rework the plan." : "好，我改一下计划。") });
    this.push(id, { type: "turn_finished", turnId, status: "done", tokens: 700 });
  }

  private buddy: BuddyState = {
    checkIn: true, unread: true,
    tasks: [
      { id: 1, title: "看看有没有新待办", text: "看看项目文件夹里有没有新的待办文件，列给我", at: new Date().setHours(32, 0, 0, 0), repeat: "weekdays", last: { at: Date.now() - 3_600_000, status: "done" } },
      { id: 2, title: "整理本周的笔记", text: "把这周的笔记整理成一页", at: new Date().setHours(66, 0, 0, 0), paused: true, repeat: "weekly" },
    ],
  };
  private watchers = new Set<(event: AppEvent) => void>();
  private nextTask = 3;
  private buddyChanged() { for (const listener of this.watchers) listener({ type: "buddy" }); }
  watch(listener: (event: AppEvent) => void): () => void {
    this.watchers.add(listener);
    return () => { this.watchers.delete(listener); };
  }
  private browser: BrowserState = { open: false, url: "", title: "", loading: false, back: false, forward: false };
  async getBrowser(): Promise<BrowserState> { return { ...this.browser }; }
  async browse(to: string): Promise<void> {
    if (to === ":open" || to === ":close") this.browser = { ...this.browser, open: to === ":open" };
    else if (!to.startsWith(":")) this.browser = { ...this.browser, open: true, url: to.startsWith("http") ? to : "https://" + to, title: to, back: !!this.browser.url };
    for (const listener of this.watchers) listener({ type: "browser", state: { ...this.browser } });
  }
  async placeBrowser(): Promise<void> {}
  async clearBrowser(): Promise<boolean> { return true; }
  async getBuddy(): Promise<BuddyState> {
    const titles: Record<number, string> = this.settings.language === "en" ? { 1: "Check for new to-dos", 2: "Tidy up this week's notes" } : {};
    return structuredClone({ ...this.buddy, tasks: this.buddy.tasks.map((task) => ({ ...task, title: titles[task.id] ?? task.title })) });
  }
  async openBuddy(): Promise<SessionSummary> {
    const updatedAt = new Date().toISOString();
    if (!this.sessions.has(BUDDY_ID)) this.sessions.set(BUDDY_ID, { id: BUDDY_ID, workspace: "~/.my-agent/buddy", story: buddyStory, title: "", updatedAt, appended: buddyHistory(this.settings.language), mask: createVault() });
    return { id: BUDDY_ID, title: "", workspace: "~/.my-agent/buddy", updatedAt };
  }
  async saveBuddyTask({ id, text, at, repeat, title = text.slice(0, 16) }: Parameters<AgentBridge["saveBuddyTask"]>[0]): Promise<void> {
    if (at <= Date.now()) throw new Error("这个时间已经过了，换一个晚一点的。");
    const task = { id: id ?? this.nextTask++, title, text, at, ...(repeat && { repeat }) };
    this.buddy.tasks = [...this.buddy.tasks.filter((item) => item.id !== id), task].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
    this.buddyChanged();
  }
  async changeBuddyTask(id: number, change: "run" | "pause" | "resume" | "remove"): Promise<void> {
    const task = this.buddy.tasks.find((item) => item.id === id);
    if (!task) return;
    if (change === "remove") this.buddy.tasks = this.buddy.tasks.filter((item) => item !== task);
    else if (change === "pause") task.paused = true;
    else if (change === "resume") delete task.paused;
    else {
      await this.openBuddy();
      const turnId = `turn-${++this.turnSeq}`;
      this.push(BUDDY_ID, { type: "user", turnId, content: task.text, trigger: { kind: "task", title: task.title } });
      await delay(400);
      this.push(BUDDY_ID, { type: "reply", turnId, content: "看过了，没有新的待办文件。" });
      this.push(BUDDY_ID, { type: "turn_finished", turnId, status: "done", tokens: 900 });
      task.last = { at: Date.now(), status: "done" };
    }
    this.buddyChanged();
  }
  async setBuddyCheckIn(on: boolean): Promise<void> { this.buddy.checkIn = on; }
  async seeBuddy(): Promise<void> { this.buddy.unread = false; }
  async pickAvatar(remove?: boolean): Promise<Settings> {
    const { avatar: _, ...rest } = this.settings;
    // 一张纯色小图，只用于检查。
    this.settings = remove ? rest : { ...rest, avatar: "data:image/gif;base64,R0lGODlhAQABAIAAAHB6/wAAACwAAAAAAQABAAACAkQBADs=" };
    return { ...this.settings };
  }

  async pickWorkspace(): Promise<string | null> {
    await delay(220);
    const workspace = WORKSPACES[this.workspaceCursor % WORKSPACES.length] ?? "~/projects/demo-shop";
    this.workspaceCursor += 1;
    return workspace;
  }

  async send(sessionId: string, text: string): Promise<void> {
    const record = this.sessions.get(sessionId);
    if (!record || text.trim().length === 0 || this.runs.has(sessionId)) return;
    if (/示例代码|sample code/.test(text)) return this.coded(sessionId, record.mask(text).masked);
    if (/对照网页|compare with the page/.test(text)) return this.outside(sessionId, record.mask(text).masked);
    if (/画一张|^\/draw/.test(text)) return this.drawn(sessionId, record.mask(text).masked);
    if (text.startsWith("/openspec")) return this.specified(sessionId, record.mask(text).masked);
    if (/分头|side by side/.test(text)) return this.delegated(sessionId, record.mask(text).masked);
    if (this.modes.get(sessionId)?.plan) return this.planned(sessionId, record.mask(text).masked);

    const run = new Run();
    this.runs.set(sessionId, run);
    const turnId = `turn-${++this.turnSeq}`;
    const attempt = (this.attempts.get(sessionId) ?? 0) + 1;
    this.attempts.set(sessionId, attempt);

    const { masked, items } = record.mask(text);
    if (!record.history && !record.title) record.title = titleFrom(masked);
    this.push(sessionId, { type: "user", turnId, content: masked });
    if (items.length > 0) this.push(sessionId, { type: "redacted", turnId, at: "user_input", items });

    const { ctx, done } = this.liveContext(sessionId, run, turnId, attempt);
    try {
      await record.story(ctx);
    } finally {
      if (run.stopped && !done()) {
        this.push(sessionId, { type: "turn_finished", turnId, status: "aborted", tokens: 0 });
      }
      record.updatedAt = new Date().toISOString();
      this.runs.delete(sessionId);
    }
  }

  async cancel(sessionId: string): Promise<void> {
    this.runs.get(sessionId)?.stop();
    // 停在提问或计划上的演示，自己收尾。
    const last = this.sessions.get(sessionId)?.appended.at(-1)?.event;
    if (last?.type === "question_requested" && this.reviews.delete(last.callId)) this.push(sessionId, { type: "turn_finished", turnId: last.turnId, status: "aborted", tokens: 0 });
  }

  async resolveApproval(sessionId: string, callId: string, approved: boolean, reason?: string): Promise<void> {
    await delay(60);
    this.checks.get(callId)?.(approved);
    this.runs.get(sessionId)?.answer(callId, { approved, ...(reason !== undefined ? { reason } : {}) });
  }

  async answerQuestion(_id: string, callId: string, answer: string): Promise<void> { this.reviews.get(callId)?.(answer); }

  async undo(sessionId: string): Promise<void> {
    const last = this.sessions.get(sessionId)?.appended.findLast(({ event }) => event.type === "turn_finished")?.event;
    if (last) this.push(sessionId, { type: "undone", turnId: last.turnId, files: [{ path: "src/cart.js", ok: true }] });
  }

  private notebook: Notebook = {
    reminders: [
      { id: 1, text: "交周报", at: Date.now() + 3 * 3_600_000, repeat: "weekly" },
      { id: 2, text: "检查测试环境的备份", at: Date.now() + 26 * 3_600_000 },
    ],
    memories: [
      { id: "u1", scope: "user", text: "回答用中文，代码注释用英文" },
      { id: "p1", scope: "project", text: "金额一律用分做单位" },
    ],
  };

  async getNotebook(): Promise<Notebook> {
    await delay(60);
    return structuredClone(this.notebook);
  }

  async cancelReminder(id: number): Promise<void> {
    this.notebook.reminders = this.notebook.reminders.filter((item) => item.id !== id);
  }

  async forget(_workspace: string | null, id: string): Promise<void> {
    this.notebook.memories = this.notebook.memories.filter((item) => item.id !== id);
  }

  subscribe(sessionId: string, listener: (event: StoredEvent) => void): () => void {
    const set = this.listeners.get(sessionId) ?? new Set<(event: StoredEvent) => void>();
    this.listeners.set(sessionId, set);
    set.add(listener);
    return () => { set.delete(listener); };
  }

  async listModels(): Promise<ModelInfo[]> {
    await delay(80);
    return [
      { id: "deepseek-flash", name: "DeepSeek-V4.1-Flash", efforts: ["low", "high", "max"] },
      { id: "deepseek-v4-pro", name: "DeepSeek-V4-Pro", efforts: ["low", "high", "max"] },
      { id: "basic-chat", name: "basic-chat", efforts: [] },
    ];
  }

  async getSettings(): Promise<Settings> {
    await delay(60);
    return { ...this.settings };
  }

  async peekMasked(id: string, tokens: string[]): Promise<(string | null)[]> {
    return tokens.map((token) => this.sessions.get(id)?.mask.original(token)?.slice(0, token.startsWith("[[api_key") ? 0 : 3) ?? null);
  }
  async trustOrigin(id: string, key: string, on: boolean): Promise<void> {
    const items = this.sessions.get(id)?.appended.findLast(({ event }) => event.type === "origins")?.event;
    if (items?.type === "origins") this.push(id, { ...items, items: items.items.map((item) => item.kind + ":" + item.name === key ? { ...item, trusted: on } : item) });
  }
  async revealMasked(id: string, token: string): Promise<string | null> { return this.sessions.get(id)?.mask.original(token) ?? null; }

  async saveSettings(patch: SettingsPatch): Promise<Settings> {
    await delay(140);
    // 没起过名字时，默认名跟着界面语言走。
    const unnamed = ["小鲨", "Sharky"].includes(this.settings.buddyName);
    this.settings = { ...this.settings, ...(patch.language && unnamed && { buddyName: patch.language === "en" ? "Sharky" : "小鲨" }), ...patch };
    return { ...this.settings };
  }

  async saveApiKey(key: string): Promise<void> {
    await delay(160);
    this.settings = { ...this.settings, hasApiKey: key.trim().length > 0 };
  }
}
