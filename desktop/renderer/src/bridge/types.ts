import type { Prefs } from "../lib/prefs.ts";
export type Decision = "allow" | "deny" | "user_approved" | "user_denied";
export type OutcomeStatus = "done" | "aborted" | "limit" | "rejected" | "length" | "error" | "stuck";
export type RedactionType = "phone" | "landline" | "id_card" | "passport" | "travel_permit" | "company_id" | "bank_card" | "fund_account" | "card_auth" | "otp" | "email" | "api_key" | "name";
export type HookPoint =
  | "user_input" | "model_request" | "model_reply" | "tool_args" | "tool_call" | "tool_result" | "tool_spec";
export type RedactionAction = "masked" | "restored" | "blocked";

/** 不是用户也不是项目写的内容，从哪来。via 是带进来的那个项目文件。 */
export interface OutsideText { kind: "web" | "tool" | "file" | "command" | "app"; name: string; via?: string | undefined; trusted?: boolean }
/** 读过外来内容以后要做的事，可能出什么问题：数据带出去、替用户操作、留到以后。 */
export interface Concern { effect: "send" | "act" | "keep"; origins: OutsideText[] }

// 审批里显示的是真实内容，让用户看清楚要批准什么。决定之后界面只留下带占位符的版本。
export type ApprovalAction =
  | { kind: "shell"; command: string; cwd: string; network?: boolean; canRemember?: boolean; concern?: Concern }
  | { kind: "edit"; path: string; oldText: string; newText: string; startLine: number; concern?: Concern }
  | { kind: "tool"; name: string; detail: string; external?: boolean; sensitive?: boolean; canRemember?: boolean; concern?: Concern };

// 文本中被遮住的位置用 [[phone:1]]、[[api_key:1]] 这样的占位符表示，界面渲染成遮盖条
export type AgentEvent =
  /** trigger 表示不是用户说的：定时任务到点，或者小鲨鱼自己开口。 */
  | { type: "user"; turnId: string; content: string; trigger?: { kind: "task"; title: string } | { kind: "checkin" } | { kind: "goal"; round: number; max: number }; plan?: true }
  | { type: "reply"; turnId: string; content: string }
  /** 正在生成的回复，每次都带完整内容，后面的 reply 会取代它。 */
  | { type: "reply_partial"; turnId: string; content: string }
  | { type: "tool_started"; turnId: string; callId: string; name: string; args: Record<string, unknown> }
  /** branch 是哪个子智能体在问。 */
  | { type: "approval_requested"; turnId: string; callId: string; action: ApprovalAction; branch?: string }
  /** 子智能体的进展，每次都带完整的样子，后面的取代前面的。 */
  /** 这个会话读过哪些外来的内容，每次都带完整的一份。 */
  | { type: "origins"; turnId: string; items: OutsideText[] }
  | { type: "queue"; turnId: string; /** 排着队等这一轮做完再发的消息。 */ items: string[] }
  | { type: "side"; turnId: string; /** 用户自己开的支线对话。 */ branch: Branch }
  | { type: "branch"; turnId: string; callId: string; branch: Branch }
  | { type: "question_requested"; turnId: string; callId: string; question: string; options?: string[]; /** 要用户过目的计划。 */ plan?: string; /** 要用户过目的一份规范，plan 是它的名字。 */ pages?: { path: string; text: string }[] }
  /** 目标或计划模式变了，带着现在的样子。 */
  | { type: "modes"; turnId: string; modes: Modes }
  | { type: "tool_decided"; turnId: string; callId: string; decision: Decision; reason?: string }
  | { type: "tool_finished"; turnId: string; callId: string; content: string; isError: boolean; ms: number }
  | { type: "redacted"; turnId: string; at: HookPoint; action?: RedactionAction; items: { type: RedactionType; count: number }[] }
  | { type: "warning"; turnId: string; text: string }
  /** 早先的对话压缩成了摘要，数字是压缩前后的词元数。 */
  | { type: "compacted"; turnId: string; before: number; after: number }
  | { type: "undone"; turnId: string; files: { path: string; ok: boolean }[] }
  /** edits 是这一轮改过的文件数，大于 0 时可以撤销。 */
  | { type: "turn_finished"; turnId: string; status: OutcomeStatus; tokens: number; error?: string; edits?: number };

/** 一个子智能体。callId 是把它派出去的那次调用，doing 是正在用的工具。 */
export interface Branch {
  id: string; callId: string; title: string; status: "running" | "done" | "failed" | "stopped";
  steps: number; tokens: number; startedAt: number; endedAt?: number | undefined; doing?: string | undefined; /** 用户自己开的支线对话。 */ kind?: "side" | undefined;
}
/** 长期目标：agent 自己一轮轮推进，直到完成、受阻或用完次数。 */
export interface Goal { text: string; status: "active" | "paused" | "blocked" | "done"; round: number; max: number; note?: string | undefined }
export interface Modes { plan?: true | undefined; goal?: Goal | undefined }
/** 批准计划时的回答。 */
export const APPROVE_PLAN = "[approve]";
export type ModeChange = { plan: boolean } | { goal: "pause" | "resume" | "clear" } | { goal: "set"; text: string };
export interface StoredEvent { ts: string; event: AgentEvent }
export interface SessionSummary { id: string; title: string; workspace: string; updatedAt: string; pinned?: boolean }
/** 思考强度，off 表示不思考直接回答。 */
export type Thinking = "off" | "low" | "high" | "max";
/** efforts 为空表示这个模型不能调思考强度。 */
export interface ModelInfo { id: string; name: string; efforts: Exclude<Thinking, "off">[] }
/** 哪些操作不用问：ask 都问，auto 只放行项目内的，full 都放行。 */
export type Access = "ask" | "auto" | "full";
/** 上下文占用。parts 是估算的明细；会话还没打开过时只有总数。 */
export interface ContextUsage {
  max: number; used: number; compactAt: number;
  parts?: { messages: number; tools: number; mcp: number; system: number; skills: number; memory: number };
}
/** 上下文上限的几档，单位词元。 */
export const CONTEXT_LIMITS = [200_000, 500_000, 1_000_000] as const;
/** 遮住什么。on 是总开关，rules 是正则规则，names 是本机的人名模型，skip 是不遮的类别。 */
export interface Guard { on: boolean; rules: boolean; names: boolean; skip: readonly RedactionType[] }
export interface Settings extends Prefs {
  guard: Guard;
  contextTokens: number;
  /** 左下角显示的名字，没填就用应用名。 */
  name?: string;
  /** 小鲨鱼叫什么，用户自己起。 */
  buddyName: string;
  /** 头像，data: 开头的图片。只存在本机。 */
  avatar?: string;
  baseURL: string; model: string; thinking: Thinking; access: Access; hasApiKey: boolean;
  language: "zh" | "en"; appearance: "system" | "light" | "dark";
  /** 密钥来自启动环境，而不是在这里保存的。 */
  keyFromEnv?: boolean;
  dataDir?: string;
}
export type SettingsPatch = Partial<Pick<Settings, "baseURL" | "model" | "thinking" | "access" | "language" | "appearance" | "contextTokens" | "name" | "buddyName" | "guard" | keyof Prefs>>;

export type Repeat = "daily" | "weekdays" | "weekly" | "monthly";
/** 没有 at 表示一次性的任务已经跑过。 */
export interface BuddyTask {
  id: number; title: string; text: string; at?: number | undefined; repeat?: Repeat | undefined; paused?: true | undefined;
  last?: { at: number; status: "running" | "done" | "failed" } | undefined;
}
export interface BuddyState { tasks: BuddyTask[]; /** 可以主动来找用户说话。 */ checkIn: boolean; unread: boolean }
/** 内置浏览器现在的样子。problem 是没打开的原因，download 表示拦下了一次下载。 */
export interface BrowserState { open: boolean; url: string; title: string; loading: boolean; back: boolean; forward: boolean; problem?: string }
/** 应用菜单、菜单栏图标和通知让窗口做的事。 */
export type AppEvent = { type: "open"; view: "buddy" | "new" | "settings" | "search" } | { type: "buddy" } | { type: "browser"; state: BrowserState } | { type: "terminal"; state: TerminalState };
/** 终端是用户自己的 shell，每个项目文件夹一个。root 是正在显示的那个文件夹。 */
export interface TerminalState { open: boolean; root: string }

export interface ReminderItem { id: number; text: string; at: number; repeat?: Repeat }
export interface MemoryItem { id: string; scope: "user" | "project"; text: string }
/** 用户自己存在本机的内容，显示真实文字。 */
export interface Notebook { reminders: ReminderItem[]; memories: MemoryItem[] }

export type FeatureId = "agents" | "draw" | "spec" | "documents" | "code" | "browser" | "computer";
/** 从哪来：own 自制，official 厂商官方，open 开源社区，mine 用户自己加的。 */
export type Origin = "own" | "official" | "open" | "mine";
export interface SkillInfo {
  name: string; title: string; description: string; workflow: boolean; builtin: boolean; on: boolean; origin: Origin;
  /** 别人写的才有：作者、许可证和原文地址。 */
  source?: { by: string; license: string; url: string };
}
/** url 是别人托管的服务，command 是在本机沙箱里运行的程序。 */
export interface ServerInfo { name: string; on: boolean; url?: string; command?: string; /** 地址和推荐列表里的一致。 */ known?: boolean; /** 上次连上时它提供的工具。 */ tools?: ToolInfo[] }
export interface ToolInfo { name: string; description: string }
export interface Plugins {
  /** ready 为 false 表示还差一步：操作电脑要系统授权，运行代码没有装数据分析库。 */
  features: { id: FeatureId; on: boolean; ready: boolean }[];
  skills: SkillInfo[];
  servers: ServerInfo[];
  /** 还没有添加的现成服务。 */
  catalog: { name: string; url: string }[];
}

export interface AgentBridge {
  listSessions(): Promise<SessionSummary[]>;
  loadSession(id: string): Promise<StoredEvent[]>;
  createSession(workspace: string): Promise<SessionSummary>;
  renameSession(id: string, title: string): Promise<void>;
  pinSession(id: string, pinned: boolean): Promise<void>;
  /** 移到废纸篓。返回 false 表示用户没有同意。 */
  deleteSession(id: string): Promise<boolean>;
  /** detail 为 true 时会把会话打开，算出明细。 */
  getContext(id: string, detail?: boolean): Promise<ContextUsage>;
  /** 现在就把早先的对话压缩成摘要。 */
  compactSession(id: string): Promise<void>;
  /** 改目标或计划模式。设了目标会马上开始推进。 */
  setMode(id: string, change: ModeChange): Promise<void>;
  /** 一个子智能体的完整过程。它进行中的变化用 subscribe(分支编号) 收。 */
  loadBranch(id: string, branch: string): Promise<StoredEvent[]>;
  /** 在支线对话里问。side 为空就新开一条，返回它的编号，回答从订阅里来。 */
  askSide(id: string, side: string | null, text: string): Promise<string>;
  /** 运行回答里的一段代码，和 agent 用同一个沙箱：只能动这个项目，不能联网。 */
  runCode(id: string, language: "python" | "javascript" | "bash", code: string): Promise<{ output: string; ok: boolean; ms: number }>;
  /** 换掉整个队列。没在运行时马上开始发。 */
  /** start 为 false 时只改排队的内容，不会因此发出去。 */
  queueMessages(id: string, items: string[], start: boolean): Promise<void>;
  /** 打开这个会话的项目的终端。text 只是放到提示符后面，由用户自己按回车。 */
  openTerminal(id: string, text?: string): Promise<void>;
  restartTerminal(id: string): Promise<void>;
  closeTerminal(): Promise<void>;
  placeTerminal(bounds: { x: number; y: number; width: number; height: number } | null): Promise<void>;
  /** 终端里选中的文字。 */
  terminalSelection(): Promise<string>;
  stopCode(id: string): Promise<void>;
  stopBranch(id: string, branch: string): Promise<void>;
  /** 存成 ZIP，位置由用户选。返回 false 表示没有选。 */
  exportSession(id: string): Promise<boolean>;
  /** 打开项目的反馈页面，由用户自己提交。 */
  sendFeedback(text: string): Promise<void>;
  /** 在访达里打开会话的项目文件夹。 */
  showProject(id: string): Promise<void>;
  /** 让 agent 能读到这些文件，返回项目里的路径。不给文件时打开系统窗口让用户选。 */
  attach(workspace: string, files?: File[]): Promise<string[]>;
  pickWorkspace(): Promise<string | null>;
  send(sessionId: string, text: string): Promise<void>;
  cancel(sessionId: string): Promise<void>;
  resolveApproval(sessionId: string, callId: string, approved: boolean, reason?: string, remember?: boolean): Promise<void>;
  answerQuestion(sessionId: string, callId: string, answer: string): Promise<void>;
  undo(sessionId: string): Promise<void>;
  getBuddy(): Promise<BuddyState>;
  /** 打开和小鲨鱼的聊天，第一次会新建。 */
  openBuddy(): Promise<SessionSummary>;
  /** 带 id 时改已有的。 */
  saveBuddyTask(task: { id?: number | undefined; title?: string | undefined; text: string; at: number; repeat?: Repeat | undefined }): Promise<void>;
  changeBuddyTask(id: number, change: "run" | "pause" | "resume" | "remove"): Promise<void>;
  setBuddyCheckIn(on: boolean): Promise<void>;
  /** 用户看到最新的消息了。 */
  seeBuddy(): Promise<void>;
  getBrowser(): Promise<BrowserState>;
  /** 网址或要搜的词，也可以是 :back :forward :reload :stop :open :close。 */
  browse(to: string): Promise<void>;
  /** 网页画在窗口的哪个位置，被别的东西挡住时给 null。 */
  placeBrowser(bounds: { x: number; y: number; width: number; height: number } | null): Promise<void>;
  /** 清除登录状态、缓存和历史。返回 false 表示用户没有同意。 */
  clearBrowser(): Promise<boolean>;
  watch(listener: (event: AppEvent) => void): () => void;
  subscribe(sessionId: string, listener: (e: StoredEvent) => void): () => void;
  /** 向模型服务要可用的模型清单。 */
  listModels(): Promise<ModelInfo[]>;
  getSettings(): Promise<Settings>;
  saveSettings(patch: SettingsPatch): Promise<Settings>;
  /** 选一张图片当头像，remove 为 true 时换回默认的。 */
  pickAvatar(remove?: boolean): Promise<Settings>;
  saveApiKey(key: string): Promise<void>;
  /** 换数据目录要重新启动应用。返回 false 表示没有选。 */
  changeDataDir?(): Promise<boolean>;
  getNotebook(workspace: string | null): Promise<Notebook>;
  cancelReminder(id: number): Promise<void>;
  forget(workspace: string | null, id: string): Promise<void>;
  /** 用默认应用打开 agent 在项目里生成的文件，或者在访达里显示。 */
  /** 读一张画好的 PNG，返回能直接显示的地址。 */
  readPicture(sessionId: string, path: string): Promise<string>;
  /** 遮住的内容开头几个字。null 是应用重启过，原文已经没有了。 */
  peekMasked(sessionId: string, tokens: string[]): Promise<(string | null)[]>;
  /** 用户点了小眼睛，要看原文。只从本机取。 */
  revealMasked(sessionId: string, token: string): Promise<string | null>;
  /** key 是“类型:名字”。只在这次运行的这个会话里有效。 */
  trustOrigin(sessionId: string, key: string, on: boolean): Promise<void>;
  /** 把写得粗的要求改清楚。sessionId 为空表示在首页。 */
  improvePrompt(text: string, sessionId: string | null): Promise<string>;
  openFile(sessionId: string, path: string, reveal: boolean): Promise<void>;
  getPlugins(): Promise<Plugins>;
  /** 开关从下一个新任务开始生效。 */
  setPlugin(kind: "feature" | "skill" | "server", name: string, on: boolean): Promise<void>;
  /** 真的连一次，返回它提供的工具名。 */
  testServer(name: string): Promise<ToolInfo[]>;
  /** 返回 false 表示用户没有同意。 */
  addServer(name: string, url: string): Promise<boolean>;
  removeServer(name: string): Promise<void>;
  readSkill(name: string): Promise<{ description: string; body: string; files: string[] }>;
  /** replace 为 true 时改已有的，否则新建。 */
  saveSkill(skill: { name: string; description: string; body: string }, replace?: boolean): Promise<void>;
  /** 选一个带 SKILL.md 的文件夹。返回 false 表示没有选。 */
  importSkill(): Promise<boolean>;
  removeSkill(name: string): Promise<void>;
  /** 请系统弹出辅助功能授权，返回现在有没有权限。 */
  allowComputer(): Promise<boolean>;
}
