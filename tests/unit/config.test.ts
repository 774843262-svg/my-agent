import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL, loadConfig } from "../../src/config.ts";

describe("loadConfig", () => {
  it("explains how to set a missing or blank key without exposing values", () => {
    for (const env of [{}, { MY_AGENT_API_KEY: "  " }]) {
      const load = () => loadConfig({ ...env, MY_AGENT_MODEL: "private-model" });
      expect(load).toThrow(/export MY_AGENT_API_KEY=/);
      expect(load).not.toThrow(/private-model/);
    }
  });

  it("uses defaults with an expanded home directory", () => {
    expect(DEFAULT_MODEL).toBe("deepseek-flash");
    expect(loadConfig({ MY_AGENT_API_KEY: "key" })).toEqual({
      apiKey: "key",
      baseURL: "https://api.deepseek.com",
      model: DEFAULT_MODEL,
      contextTokens: 1_000_000,
      thinking: "disabled",
      dataDir: join(homedir(), ".my-agent"),
    });
  });

  it("reads overrides from the supplied environment", () => {
    expect(loadConfig({
      MY_AGENT_API_KEY: "test-key",
      MY_AGENT_BASE_URL: "https://example.org/v1",
      MY_AGENT_MODEL: "custom",
      MY_AGENT_DATA_DIR: "/tmp/agent",
      MY_AGENT_THINKING: "enabled",
    })).toEqual({
      apiKey: "test-key",
      baseURL: "https://example.org/v1",
      model: "custom",
      contextTokens: 200000,
      thinking: "enabled",
      dataDir: "/tmp/agent",
    });
  });

  it("lets the user set the context budget and stays careful with unknown services", () => {
    const size = (env: Record<string, string>) => loadConfig({ MY_AGENT_API_KEY: "key", ...env }).contextTokens;
    expect(size({ MY_AGENT_CONTEXT_TOKENS: "300000" })).toBe(300_000);
    expect(size({ MY_AGENT_CONTEXT_TOKENS: "x" })).toBe(1_000_000);
    expect(size({ MY_AGENT_BASE_URL: "https://api.deepseek.com/v1" })).toBe(1_000_000);
    expect(size({ MY_AGENT_BASE_URL: "https://api.deepseek.com.example.org" })).toBe(200_000);
  });
});
