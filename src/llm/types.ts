export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ToolSpec {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AssistantMessage {
  role: "assistant";
  content: string | null;
  reasoning_content?: string;
  tool_calls?: ToolCall[];
}

export type Message =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | AssistantMessage
  | { role: "tool"; tool_call_id: string; content: string };

export interface Usage {
  cachedTokens?: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ChatRequest {
  messages: Message[];
  tools?: ToolSpec[];
  toolChoice?: "none" | "auto" | "required";
  thinking?: "enabled" | "disabled";
  onDelta?(delta: { content?: string } | { reasoning: true }): void;
  onRestart?(): void;
  signal: AbortSignal;
}

export interface ChatResponse {
  message: AssistantMessage;
  finishReason: string;
  usage?: Usage;
}

export interface LLMClient {
  chat(req: ChatRequest): Promise<ChatResponse>;
}

export type LLMErrorCode =
  | "auth"
  | "bad_request"
  | "rate_limit"
  | "server"
  | "network"
  | "timeout"
  | "aborted"
  | "invalid_response";

export class LLMError extends Error {
  readonly code: LLMErrorCode;
  readonly retryable: boolean;
  readonly status?: number;

  constructor(code: LLMErrorCode, message: string, status?: number) {
    super(message);
    this.name = "LLMError";
    this.code = code;
    this.retryable = ["rate_limit", "server", "network", "timeout"].includes(code);
    if (status !== undefined) this.status = status;
  }
}
