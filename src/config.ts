import { homedir } from "node:os";
import { join } from "node:path";

// Model IDs per https://api-docs.deepseek.com/quick_start/pricing (checked 2026-12-15).
export const DEFAULT_MODEL = "deepseek-flash";

export interface AgentConfig {
  apiKey: string;
  baseURL: string;
  model: string;
  thinking: "enabled" | "disabled";
  dataDir: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const apiKey = env.MY_AGENT_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("MY_AGENT_API_KEY is required. Set it with export MY_AGENT_API_KEY='<your-key>'.");
  }

  return {
    apiKey,
    baseURL: env.MY_AGENT_BASE_URL?.trim() || "https://api.deepseek.com",
    model: env.MY_AGENT_MODEL?.trim() || DEFAULT_MODEL,
    // Phase 1 runs without thinking mode; see docs/03 section 8.
    thinking: env.MY_AGENT_THINKING === "enabled" ? "enabled" : "disabled",
    dataDir: env.MY_AGENT_DATA_DIR || join(homedir(), ".my-agent"),
  };
}
