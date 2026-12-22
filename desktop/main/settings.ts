import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { loadConfig } from "../../src/config.ts";
import type { AgentConfig } from "../../src/config.ts";
import { atomicWrite } from "../../src/fs/atomic-write.ts";
import type { Settings, SettingsPatch } from "../renderer/src/bridge/types.ts";

export const patchSchema = z.strictObject({
  baseURL: z.url({ protocol: /^https?$/ }).max(500), model: z.string().trim().min(1).max(200),
  language: z.enum(["zh", "en"]), appearance: z.enum(["system", "light", "dark"]),
}).partial();
const fileSchema = patchSchema.extend({ dataDir: z.string().optional() });

export interface Cipher { encrypt(text: string): Buffer; decrypt(bytes: Buffer): string }

/** Choices made in the window win over the environment. The key is encrypted by the system keychain. */
export function settingsStore(dir: string, cipher: Cipher, env: NodeJS.ProcessEnv = process.env) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "settings.json");
  const keyFile = join(dir, "key.bin");
  const write = (path: string, data: Buffer) => atomicWrite(path, data, 0o600, () => {});

  let saved: z.infer<typeof fileSchema> = {};
  try {
    saved = fileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    // First run, or a damaged file: fall back to the environment.
  }
  let key: string | undefined;
  try {
    key = cipher.decrypt(readFileSync(keyFile)) || undefined;
  } catch {
    // Not saved here, or the keychain no longer opens it.
  }

  const currentKey = () => key ?? env.MY_AGENT_API_KEY?.trim();
  /** Works without a key, so old sessions can be read before one is set. Requests then fail with a clear message. */
  function config(): AgentConfig {
    return loadConfig({
      ...env, MY_AGENT_API_KEY: currentKey() || "unset",
      ...(saved.baseURL && { MY_AGENT_BASE_URL: saved.baseURL }),
      ...(saved.model && { MY_AGENT_MODEL: saved.model }),
      ...(saved.dataDir && { MY_AGENT_DATA_DIR: saved.dataDir }),
    });
  }
  return {
    config,
    hasKey: () => !!currentKey(),
    get(): Settings {
      const { baseURL, model, dataDir } = config();
      const fromEnv = !key && !!env.MY_AGENT_API_KEY?.trim();
      return {
        baseURL, model, dataDir, hasApiKey: !!currentKey(), keyFromEnv: fromEnv,
        language: saved.language ?? "zh", appearance: saved.appearance ?? "system",
      };
    },
    save(patch: SettingsPatch & { dataDir?: string }) {
      const next = fileSchema.parse({ ...saved, ...patch });
      write(file, Buffer.from(JSON.stringify(next, null, 2) + "\n"));
      saved = next;
    },
    saveKey(value: string) {
      const next = value.trim();
      if (!next || /\s/.test(next)) throw new Error("密钥格式不对");
      write(keyFile, cipher.encrypt(next));
      key = next;
    },
  };
}
