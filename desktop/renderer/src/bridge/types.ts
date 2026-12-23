export type Decision = "allow" | "deny" | "user_approved" | "user_denied";
export type OutcomeStatus = "done" | "aborted" | "limit" | "rejected" | "length" | "error" | "stuck";
export type RedactionType = "phone" | "id_card" | "bank_card" | "email" | "api_key";
export type HookPoint =
  | "user_input" | "model_request" | "model_reply" | "tool_args" | "tool_call" | "tool_result" | "tool_spec";
export type RedactionAction = "masked" | "restored" | "blocked";

// 审批里显示的是真实内容，让用户看清楚要批准什么。决定之后界面只留下带占位符的版本。
export type ApprovalAction =
  | { kind: "shell"; command: string; cwd: string; network?: boolean; canRemember?: boolean }
  | { kind: "edit"; path: string; oldText: string; newText: string; startLine: number }
  | { kind: "tool"; name: string; detail: string; external?: boolean; sensitive?: boolean; canRemember?: boolean };

// 文本中被遮住的位置用 [[phone:1]]、[[api_key:1]] 这样的占位符表示，界面渲染成遮盖条
export type AgentEvent =
  | { type: "user"; turnId: string; content: string }
  | { type: "reply"; turnId: string; content: string }
  /** 正在生成的回复，每次都带完整内容，后面的 reply 会取代它。 */
  | { type: "reply_partial"; turnId: string; content: string }
  | { type: "tool_started"; turnId: string; callId: string; name: string; args: Record<string, unknown> }
  | { type: "approval_requested"; turnId: string; callId: string; action: ApprovalAction }
  | { type: "question_requested"; turnId: string; callId: string; question: string; options?: string[] }
  | { type: "tool_decided"; turnId: string; callId: string; decision: Decision; reason?: string }
  | { type: "tool_finished"; turnId: string; callId: string; content: string; isError: boolean; ms: number }
  | { type: "redacted"; turnId: string; at: HookPoint; action?: RedactionAction; items: { type: RedactionType; count: number }[] }
  | { type: "warning"; turnId: string; text: string }
  | { type: "undone"; turnId: string; files: { path: string; ok: boolean }[] }
  /** edits 是这一轮改过的文件数，大于 0 时可以撤销。 */
  | { type: "turn_finished"; turnId: string; status: OutcomeStatus; tokens: number; error?: string; edits?: number };

export interface StoredEvent { ts: string; event: AgentEvent }
export interface SessionSummary { id: string; title: string; workspace: string; updatedAt: string }
/** 思考强度，off 表示不思考直接回答。 */
export type Thinking = "off" | "low" | "high" | "max";
/** efforts 为空表示这个模型不能调思考强度。 */
export interface ModelInfo { id: string; name: string; efforts: Exclude<Thinking, "off">[] }
/** 哪些操作不用问：ask 都问，auto 只放行项目内的，full 都放行。 */
export type Access = "ask" | "auto" | "full";
export interface Settings {
  baseURL: string; model: string; thinking: Thinking; access: Access; hasApiKey: boolean;
  language: "zh" | "en"; appearance: "system" | "light" | "dark";
  /** 密钥来自启动环境，而不是在这里保存的。 */
  keyFromEnv?: boolean;
  dataDir?: string;
}
export type SettingsPatch = Partial<Pick<Settings, "baseURL" | "model" | "thinking" | "access" | "language" | "appearance">>;

export interface ReminderItem { id: number; text: string; at: number; repeat?: "daily" | "weekdays" | "weekly" | "monthly" }
export interface MemoryItem { id: string; scope: "user" | "project"; text: string }
/** 用户自己存在本机的内容，显示真实文字。 */
export interface Notebook { reminders: ReminderItem[]; memories: MemoryItem[] }

export interface AgentBridge {
  listSessions(): Promise<SessionSummary[]>;
  loadSession(id: string): Promise<StoredEvent[]>;
  createSession(workspace: string): Promise<SessionSummary>;
  pickWorkspace(): Promise<string | null>;
  send(sessionId: string, text: string): Promise<void>;
  cancel(sessionId: string): Promise<void>;
  resolveApproval(sessionId: string, callId: string, approved: boolean, reason?: string, remember?: boolean): Promise<void>;
  answerQuestion(sessionId: string, callId: string, answer: string): Promise<void>;
  undo(sessionId: string): Promise<void>;
  subscribe(sessionId: string, listener: (e: StoredEvent) => void): () => void;
  /** 向模型服务要可用的模型清单。 */
  listModels(): Promise<ModelInfo[]>;
  getSettings(): Promise<Settings>;
  saveSettings(patch: SettingsPatch): Promise<Settings>;
  saveApiKey(key: string): Promise<void>;
  /** 换数据目录要重新启动应用。返回 false 表示没有选。 */
  changeDataDir?(): Promise<boolean>;
  getNotebook(workspace: string | null): Promise<Notebook>;
  cancelReminder(id: number): Promise<void>;
  forget(workspace: string | null, id: string): Promise<void>;
}
