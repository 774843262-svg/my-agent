import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { BUDDY_NAME } from "../../src/buddy/prompt.ts";
import { loadConfig } from "../../src/config.ts";
import type { AgentConfig } from "../../src/config.ts";
import { atomicWrite } from "../../src/fs/atomic-write.ts";
import { efforts } from "../../src/llm/models.ts";
import { kinds, secretKinds } from "../../src/redact/detect.ts";
import { DEFAULT_GUARD } from "../../src/redact/guard.ts";
import type { Guard } from "../../src/redact/guard.ts";
import { accessModes } from "../../src/security/approval.ts";
import { DEFAULTS, MAX_INSTRUCTIONS, SIZES } from "../renderer/src/lib/prefs.ts";
import type { Settings, SettingsPatch } from "../renderer/src/bridge/types.ts";

const size = (name: keyof typeof SIZES) => z.int().min(SIZES[name][0]).max(SIZES[name][1]);
export const patchSchema = z.strictObject({
  baseURL: z.url({ protocol: /^https?$/ }).max(500), model: z.string().trim().min(1).max(200),
  thinking: z.enum(["off", ...efforts]),
  access: z.enum(accessModes),
  name: z.string().trim().max(40),
  buddyName: z.string().trim().max(20),
  contextTokens: z.int().min(8000).max(2_000_000),
  language: z.enum(["zh", "en"]), appearance: z.enum(["system", "light", "dark"]),
  uiSize: size("uiSize"), replySize: size("replySize"), codeSize: size("codeSize"),
  wrapCode: z.boolean(), wide: z.boolean(), calm: z.boolean(), sendWith: z.enum(["enter", "mod"]), foldSteps: z.boolean(),
  instructions: z.string().trim().max(MAX_INSTRUCTIONS), notifyDone: z.boolean(), notifyAsk: z.boolean(), sound: z.boolean(),
  guard: z.strictObject({ on: z.boolean(), rules: z.boolean(), names: z.boolean(), skip: z.array(z.enum(kinds)).max(kinds.length) }),
}).partial();
const fileSchema = patchSchema.extend({ dataDir: z.string().optional() });

/** Whether a change lets something through that was masked before, and how bad that is. */
export function loosens(from: Guard, to: Guard): "all" | "secrets" | undefined {
  const works = (guard: Guard) => guard.on && guard.rules;
  if (works(from) && !works(to)) return "all";
  if (works(to) && [...secretKinds].some(kind => to.skip.includes(kind) && !from.skip.includes(kind))) return "secrets";
  return undefined;
}

export interface Cipher { encrypt(text: string): Buffer; decrypt(bytes: Buffer): string }

/** Choices made in the window win over the environment. The key is encrypted by the system keychain. */
export function settingsStore(dir: string, cipher: Cipher, env: NodeJS.ProcessEnv = process.env) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "settings.json");
  const keyFile = join(dir, "key.bin");
  const avatarFile = join(dir, "avatar.png");
  const write = (path: string, data: Buffer) => atomicWrite(path, data, 0o600, () => {});

  let saved: z.infer<typeof fileSchema> = {};
  try {
    saved = fileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    // First run, or a damaged file: fall back to the environment.
  }
  // Running without questions lasts until the app quits.
  if (saved.access === "full") saved.access = "ask";
  let key: string | undefined;
  try {
    key = cipher.decrypt(readFileSync(keyFile)) || undefined;
  } catch {
    // Not saved here, or the keychain no longer opens it.
  }

  let avatar: string | undefined;
  try {
    avatar = "data:image/png;base64," + readFileSync(avatarFile, "base64");
  } catch {
    // None chosen.
  }

  const currentKey = () => key ?? env.MY_AGENT_API_KEY?.trim();
  /** Works without a key, so old sessions can be read before one is set. Requests then fail with a clear message. */
  function config(): AgentConfig {
    const base = loadConfig({
      ...env, MY_AGENT_API_KEY: currentKey() || "unset",
      ...(saved.baseURL && { MY_AGENT_BASE_URL: saved.baseURL }),
      ...(saved.model && { MY_AGENT_MODEL: saved.model }),
      ...(saved.dataDir && { MY_AGENT_DATA_DIR: saved.dataDir }),
      ...(saved.contextTokens && { MY_AGENT_CONTEXT_TOKENS: String(saved.contextTokens) }),
    });
    base.guard = saved.guard ?? DEFAULT_GUARD;
    if (saved.instructions) base.instructions = saved.instructions;
    if (!saved.thinking) return base;
    return saved.thinking === "off" ? { ...base, thinking: "disabled" } : { ...base, thinking: "enabled", effort: saved.thinking };
  }
  const access = () => saved.access ?? "ask";
  return {
    config, access,
    hasKey: () => !!currentKey(),
    get(): Settings {
      const { baseURL, model, dataDir, thinking, contextTokens, effort = "high" } = config();
      const fromEnv = !key && !!env.MY_AGENT_API_KEY?.trim();
      const prefs = Object.fromEntries(Object.entries(DEFAULTS).map(([name, value]) => [name, saved[name as keyof typeof DEFAULTS] ?? value])) as unknown as typeof DEFAULTS;
      return {
        ...prefs, guard: saved.guard ?? DEFAULT_GUARD, baseURL, model, dataDir, contextTokens, thinking: thinking === "enabled" ? effort : "off", access: access(), hasApiKey: !!currentKey(), keyFromEnv: fromEnv,
        language: saved.language ?? "zh", appearance: saved.appearance ?? "system",
        ...(saved.name && { name: saved.name }), buddyName: saved.buddyName || (saved.language === "en" ? "Sharky" : BUDDY_NAME), ...(avatar && { avatar }),
      };
    },
    save(patch: SettingsPatch & { dataDir?: string }) {
      const next = fileSchema.parse({ ...saved, ...patch });
      write(file, Buffer.from(JSON.stringify(next, null, 2) + "\n"));
      saved = next;
    },
    /** Leave out the picture to go back to the default. */
    saveAvatar(png?: Buffer) {
      if (png) write(avatarFile, png);
      else rmSync(avatarFile, { force: true });
      avatar = png && "data:image/png;base64," + png.toString("base64");
    },
    saveKey(value: string) {
      const next = value.trim();
      if (!next || /\s/.test(next)) throw new Error("密钥格式不对");
      write(keyFile, cipher.encrypt(next));
      key = next;
    },
  };
}
