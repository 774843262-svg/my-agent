import { isDeepStrictEqual } from "node:util";
import { Client, ProtocolError, SdkError, SdkErrorCode, SdkHttpError, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { CallToolResult, Tool as RemoteTool } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { z } from "zod";
import { cap, prefix } from "../context/budget.ts";
import { executable, sandbox } from "../sandbox/seatbelt.ts";
import { defineTool, failure } from "../tools/types.ts";
import type { Tool } from "../tools/types.ts";
import { online } from "./config.ts";
import type { LocalServer, ServerConfig } from "./config.ts";
import type { ToolCache } from "./tool-cache.ts";

const MAX_TOOLS = 64;
const MAX_SPEC = 16_000;
const silent = { debug() {}, info() {}, warn() {}, error() {} };
// Servers check their own arguments. Compiling schemas they supply would only add attack surface.
const trusting = { getValidator: <T>() => (input: unknown) => ({ valid: true as const, data: input as T & {}, errorMessage: undefined }) };

export interface Server {
  name: string;
  config: ServerConfig;
  tools: Tool[];
  skipped: string[];
  error?: string;
  close(): Promise<void>;
}

function text(result: CallToolResult) {
  const parts = result.content.map(block => {
    if (block.type === "text") return block.text;
    if (block.type === "resource") return "text" in block.resource ? block.resource.text : "[binary resource omitted]";
    if (block.type === "resource_link") return block.name + ": " + block.uri;
    return "[" + block.type + " omitted]";
  });
  if (!parts.length && result.structuredContent !== undefined) parts.push(JSON.stringify(result.structuredContent));
  return cap(parts.join("\n"), 512 * 1024) || "(empty result)";
}

export interface ConnectOptions {
  /** Remote servers seen before start from their saved tools, and are contacted when first used. */
  cache?: ToolCache;
  /** The desktop app passes one that follows the system proxy. */
  fetch?: typeof globalThis.fetch;
}

function session(name: string, config: ServerConfig, root: string, { cache, fetch }: ConnectOptions) {
  let live: Client | undefined;
  let opening: Promise<Client> | undefined;
  let release = () => {};
  let pinned = "url" in config ? cache?.get(name, config.url) : undefined;
  let log = "";
  let closed = false;

  function start(config: LocalServer) {
    release();
    const plan = sandbox(root, 'exec "$@"', config.network, { workspace: config.workspace, read: config.read });
    release = plan.cleanup;
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(plan.env)) if (value !== undefined) env[key] = value;
    for (const key of config.env) {
      const value = process.env[key];
      if (value === undefined) throw Error("缺少环境变量 " + key);
      env[key] = value;
    }
    const transport = new StdioClientTransport({
      command: executable, args: [...plan.args, "mcp", config.command, ...config.args],
      env, cwd: config.workspace === "none" ? plan.env.TMPDIR! : root, stderr: "pipe",
    });
    transport.stderr?.on("data", (chunk: Buffer) => { log = (log + chunk).slice(-2000); });
    return transport;
  }
  async function open() {
    const transport = "url" in config
      ? new StreamableHTTPClientTransport(new URL(config.url), { ...(fetch && { fetch }) })
      : start(config);
    // No capabilities: servers cannot use the model, question the user or list folders.
    const client = new Client({ name: "my-agent", version: "0.1.0" }, {
      capabilities: {}, logger: silent, jsonSchemaValidator: trusting,
      versionNegotiation: { mode: "auto", probe: { timeoutMs: 5000 } },
    });
    client.onclose = () => { if (live === client) live = undefined; };
    try {
      await client.connect(transport, { timeout: 15_000 });
      const { tools } = await client.listTools(undefined, { timeout: 15_000 });
      // The user and the model decided on these definitions, so a restarted server may not swap them.
      const same = !pinned || isDeepStrictEqual(pinned, tools);
      if ("url" in config) cache?.set(name, config.url, tools);
      if (!same) throw Error("Tool definitions changed. Start a new task to use the new ones.");
      pinned = tools;
      if (closed) throw Error("Closed");
      return live = client;
    } catch (error) {
      await client.close().catch(() => {});
      throw error;
    }
  }
  function connect() {
    return live ? Promise.resolve(live) : opening ??= open().finally(() => { opening = undefined; });
  }
  return {
    connect,
    /** Forgets a connection that no longer works, so the next call opens a new one. */
    async drop(client: Client) {
      if (live === client) live = undefined;
      await client.close().catch(() => {});
    },
    /** Enough to offer the tools: saved definitions will do. */
    ready: async () => { if (!pinned) await connect(); },
    tools: () => pinned ?? [],
    log: () => log.trim(),
    async close() {
      closed = true;
      await opening?.catch(() => {});
      await live?.close().catch(() => {});
      release();
    },
  };
}

function wrap(server: string, config: ServerConfig, remote: RemoteTool, link: Pick<ReturnType<typeof session>, "connect" | "drop">,
  clean: <T>(value: T) => T): Tool | undefined {
  const name = "mcp__" + server + "__" + remote.name.replace(/[^\w-]/g, "_");
  const parameters = clean(remote.inputSchema) as Record<string, unknown>;
  const description = "[third-party: " + server + "] " + prefix(clean(remote.description ?? remote.title ?? ""), 2000);
  if (name.length > 64 || clean(name) !== name || JSON.stringify(parameters).length > MAX_SPEC) return undefined;
  return defineTool<Record<string, unknown>>({
    name, description, parameters, risk: "external",
    schema: z.record(z.string(), z.unknown()),
    preview: args => [
      "外部工具：" + server + " / " + remote.name + (online(config) ? "（可联网）" : "（不能联网）"),
      JSON.stringify(args, null, 2),
    ].join("\n"),
    async execute(args, { signal }) {
      try {
        const call = async () => {
          const client = await link.connect();
          signal.throwIfAborted();
          try {
            return await client.callTool({ name: remote.name, arguments: args }, { signal, timeout: 120_000 });
          } catch (error) {
            // The server answered or is only slow: the connection itself is fine.
            const alive = signal.aborted || error instanceof ProtocolError || error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout;
            if ("url" in config && !alive) await link.drop(client);
            throw error;
          }
        };
        // A restarted server does not know the session and has not run anything, so asking again is safe.
        const result = await call().catch(error => {
          if (error instanceof SdkHttpError && error.status === 404 && !signal.aborted) return call();
          throw error;
        });
        return { content: text(result), ...(result.isError && { isError: true }) };
      } catch (error) {
        signal.throwIfAborted();
        return failure("MCP call failed: " + cap(error instanceof Error ? error.message : "unknown error", 2000));
      }
    },
  });
}

/** Starts every configured server. One that fails is reported and does not stop the others. */
export async function connectServers(configs: Record<string, ServerConfig>, root: string, clean: <T>(value: T) => T, options: ConnectOptions = {}): Promise<Server[]> {
  return Promise.all(Object.entries(configs).map(async ([name, config]): Promise<Server> => {
    const link = session(name, config, root, options);
    const server: Server = { name, config, tools: [], skipped: [], close: link.close };
    try {
      await link.ready();
      for (const remote of link.tools()) {
        const tool = server.tools.length < MAX_TOOLS ? wrap(name, config, remote, link, clean) : undefined;
        if (tool && !server.tools.some(t => t.name === tool.name)) server.tools.push(tool);
        else server.skipped.push(remote.name);
      }
    } catch (error) {
      server.error = [error instanceof Error ? error.message : "连接失败", link.log().slice(-500)].filter(Boolean).join("\n");
    }
    return server;
  }));
}
