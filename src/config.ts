import { homedir } from "node:os";
import { join } from "node:path";
import type { Guard } from "./redact/guard.ts";
import type { Effort } from "./llm/models.ts";

// Model IDs and context length per https://api-docs.deepseek.com/quick_start/pricing (checked 2026-12-30).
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
  /** What the user wants in every conversation, in their own words. */
  instructions?: string;
  /** What is masked before it leaves. */
  guard?: Guard;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const apiKey = env.MY_AGENT_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("MY_AGENT_API_KEY is required. Set it with export MY_AGENT_API_KEY='<your-key>'.");
  }

  const baseURL = env.MY_AGENT_BASE_URL?.trim() || "https://api.deepseek.com";
  // Other services do not say how much their models take, so they get a size most can handle.
  const usual = /^https:\/\/api\.deepseek\.com(\/|$)/.test(baseURL) ? 1_000_000 : 200_000;
  const budget = Number(env.MY_AGENT_CONTEXT_TOKENS?.trim() || usual);
  return {
    apiKey,
    baseURL,
    model: env.MY_AGENT_MODEL?.trim() || DEFAULT_MODEL,
    contextTokens: Number.isSafeInteger(budget) ? Math.max(8000, budget) : usual,
    thinking: env.MY_AGENT_THINKING === "enabled" ? "enabled" : "disabled",
    dataDir: env.MY_AGENT_DATA_DIR || join(homedir(), ".my-agent"),
  };
}
