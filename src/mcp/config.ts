import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, sep } from "node:path";
import { z } from "zod";

const server = z.strictObject({
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  /** Names of variables to pass on from the user's own environment, so values stay out of the file. */
  env: z.array(z.string().regex(/^\w+$/).refine(name => !name.startsWith("MY_AGENT_"))).default([]),
  network: z.boolean().default(false),
  workspace: z.enum(["none", "read", "write"]).default("none"),
  /** Extra readable paths, such as the folder the server is installed in. */
  read: z.array(z.string().refine(isAbsolute)).default([]),
});

export type ServerConfig = z.infer<typeof server>;

const schema = z.strictObject({ mcpServers: z.record(z.string().regex(/^[a-z0-9-]{1,20}$/), server) });

/** Only the user's data directory is consulted: a cloned project must not be able to start programs. */
export function mcpConfig(dataDir: string, root: string): Record<string, ServerConfig> {
  const path = join(dataDir, "mcp.json");
  if (!existsSync(path)) return {};
  if ((realpathSync.native(path) + sep).startsWith(root + sep)) throw Error("MCP 配置不能放在工作区里");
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
  const home = realpathSync.native(homedir());
  for (const { read } of Object.values(result.data.mcpServers)) {
    for (const [i, entry] of read.entries()) {
      if (!existsSync(entry)) throw Error("MCP 配置里的目录不存在：" + entry);
      read[i] = realpathSync.native(entry);
      if (read[i] === sep || (home + sep).startsWith(read[i] + sep)) throw Error("MCP 配置不能开放主目录或其上级目录：" + entry);
    }
  }
  return result.data.mcpServers;
}
