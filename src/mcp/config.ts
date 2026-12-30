import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, sep } from "node:path";
import { z } from "zod";
import { atomicWrite } from "../fs/atomic-write.ts";

const local = z.strictObject({
  disabled: z.boolean().optional(),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  /** Names of variables to pass on from the user's own environment, so values stay out of the file. */
  env: z.array(z.string().regex(/^\w+$/).refine(name => !name.startsWith("MY_AGENT_"))).default([]),
  network: z.boolean().default(false),
  workspace: z.enum(["none", "read", "write"]).default("none"),
  /** Extra readable paths, such as the folder the server is installed in. */
  read: z.array(z.string().refine(isAbsolute)).default([]),
});

/** A server someone else hosts. It never sees local files, only the arguments of each call. */
const remote = z.strictObject({
  disabled: z.boolean().optional(),
  url: z.url().refine(value => {
    const { protocol, hostname, username, password } = new URL(value);
    return !username && !password && (protocol === "https:" || protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname));
  }),
});
const server = z.union([remote, local]);

export type ServerConfig = z.infer<typeof server>;
export type LocalServer = z.infer<typeof local>;

export const online = (config: ServerConfig) => "url" in config || config.network;
export const serverName = z.string().regex(/^[a-z0-9-]{1,20}$/);

const schema = z.strictObject({ mcpServers: z.record(serverName, server) });

const file = (dataDir: string) => join(dataDir, "mcp.json");

/** Everything the file lists, switched on or not. */
export function readServers(dataDir: string): Record<string, ServerConfig> {
  const path = file(dataDir);
  if (!existsSync(path)) return {};
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw Error("MCP 配置不是有效的 JSON：" + path);
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw Error("MCP 配置有误：" + (issue?.path.join(".") || "mcp.json") + "，" + path);
  }
  return result.data.mcpServers;
}

/** Changes one entry and leaves the others exactly as the user wrote them. */
export function editServer(dataDir: string, name: string, change: (entry: Record<string, unknown> | undefined) => Record<string, unknown> | undefined) {
  serverName.parse(name);
  // Refuses to touch a file that is already broken.
  readServers(dataDir);
  const path = file(dataDir);
  const json = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as { mcpServers: Record<string, Record<string, unknown>> } : { mcpServers: {} };
  const next = change(json.mcpServers[name]);
  if (next) json.mcpServers[name] = next;
  else delete json.mcpServers[name];
  if (!schema.safeParse(json).success) throw Error("MCP 配置有误：" + name);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  atomicWrite(path, Buffer.from(JSON.stringify(json, null, 2) + "\n"), 0o600, () => {});
}

/** Only the user's data directory is consulted: a cloned project must not be able to start programs. */
export function mcpConfig(dataDir: string, root: string): Record<string, ServerConfig> {
  const path = file(dataDir);
  if (existsSync(path) && (realpathSync.native(path) + sep).startsWith(root + sep)) throw Error("MCP 配置不能放在工作区里");
  return checkFolders(Object.fromEntries(Object.entries(readServers(dataDir)).filter(([, config]) => !config.disabled)));
}

/** Resolves the folders local servers may read. None may cover the home folder. */
export function checkFolders(servers: Record<string, ServerConfig>) {
  const home = realpathSync.native(homedir());
  for (const config of Object.values(servers)) {
    if ("url" in config) continue;
    const { read } = config;
    for (const [i, entry] of read.entries()) {
      if (!existsSync(entry)) throw Error("MCP 配置里的目录不存在：" + entry);
      read[i] = realpathSync.native(entry);
      if (read[i] === sep || (home + sep).startsWith(read[i] + sep)) throw Error("MCP 配置不能开放主目录或其上级目录：" + entry);
    }
  }
  return servers;
}
