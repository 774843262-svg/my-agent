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
      contextTokens: 200000,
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
});
