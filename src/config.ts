import { homedir } from "node:os";
import { join } from "node:path";
import type { Effort } from "./llm/models.ts";

// Model IDs per https://api-docs.deepseek.com/quick_start/pricing (checked 2026-12-15).
export const DEFAULT_MODEL = "deepseek-flash";

export interface AgentConfig {
  apiKey: string;
  baseURL: string;
  model: string;
  contextTokens: number;
  thinking: "enabled" | "disabled";
  /** Left out, the service picks its own default. */
  effort?: Effort;
  dataDir: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const apiKey = env.MY_AGENT_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("MY_AGENT_API_KEY is required. Set it with export MY_AGENT_API_KEY='<your-key>'.");
  }

  const budget = Number(env.MY_AGENT_CONTEXT_TOKENS?.trim() || 200000);
  return {
    apiKey,
    baseURL: env.MY_AGENT_BASE_URL?.trim() || "https://api.deepseek.com",
    model: env.MY_AGENT_MODEL?.trim() || DEFAULT_MODEL,
    contextTokens: Number.isSafeInteger(budget) ? Math.max(8000, budget) : 200000,
    thinking: env.MY_AGENT_THINKING === "enabled" ? "enabled" : "disabled",
    dataDir: env.MY_AGENT_DATA_DIR || join(homedir(), ".my-agent"),
  };
}
