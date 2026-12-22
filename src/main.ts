#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { sep } from "node:path";
import { parseArgs } from "node:util";
import { rgPath } from "@vscode/ripgrep";
import { auditLog } from "./audit/log.ts";
import { projectNotes } from "./agent/notes.ts";
import { systemPrompt } from "./agent/system-prompt.ts";
import { repl } from "./cli/repl.ts";
import { sanitize } from "./cli/sanitize.ts";
import { loadConfig } from "./config.ts";
import { mcpConfig } from "./mcp/config.ts";
import { connectServers } from "./mcp/connect.ts";
import { memoryMessage } from "./memory/prompt.ts";
import { memoryStore } from "./memory/store.ts";
import { pipeline } from "./hooks/pipeline.ts";
import { createOpenAICompatClient } from "./llm/openai-compat.ts";
import { childEnv } from "./security/env-allowlist.ts";
import { openSession } from "./session/jsonl-store.ts";
import { systemNotice } from "./reminders/notify.ts";
import { reminderStore } from "./reminders/store.ts";
import { coreTools, registry } from "./tools/registry.ts";
import { memoryTools } from "./tools/memory.ts";
import { reminderTools } from "./tools/reminders.ts";
import type { Message } from "./llm/types.ts";

export const VERSION = "0.1.0";

export function workspace(path: string) {
  const root = realpathSync.native(path);
  const home = realpathSync.native(homedir());
  if (!statSync(root).isDirectory() || root === sep || home === root || home.startsWith(root + sep)) {
    throw new Error("请指定独立的项目目录，不能使用主目录或其上级目录");
  }
  return root;
}

async function main() {
  const { values } = parseArgs({
    options: {
      workspace: { type: "string" }, resume: { type: "string" },
      help: { type: "boolean" }, version: { type: "boolean" },
    },
  });
  if (values.help) return console.log("用法：my-agent [--workspace 目录] [--resume 会话编号] [--help] [--version]");
  if (values.version) return console.log(VERSION);
  const root = workspace(values.workspace ?? process.cwd());
  if (spawnSync(rgPath, ["--no-config", "--version"], { env: childEnv() }).status !== 0) {
    throw new Error("搜索组件 ripgrep 无法运行，请重新执行 pnpm install");
  }
  if (!process.env.MY_AGENT_API_KEY?.trim()) throw new Error("请设置环境变量 MY_AGENT_API_KEY");
  const config = loadConfig();
  const store = openSession(config.dataDir, root, config.model, values.resume);
  console.log(sanitize(["会话：" + store.id, "模型：" + config.model, "工作区：" + root].join("\n")));
  const hooks = pipeline(root, auditLog(config.dataDir, store.id));
  const notes = projectNotes(root, hooks);
  if (notes.length) console.log("已读取 AGENTS.md");
  const reminders = reminderStore(config.dataDir);
  const memory = memoryStore(config.dataDir, root);
  const count = memory.all().length;
  if (count) console.log("已读取长期记忆 " + count + " 条，输入 /memory 查看");
  const servers = await connectServers(mcpConfig(config.dataDir, root), root, value => hooks.privacy.deep(value, "toolSpec"));
  for (const { name, tools, error } of servers) {
    console.log(sanitize("MCP " + name + (error ? " 连接失败：" + error : "：" + tools.length + " 个工具")));
  }
  let current: Message[] = [];
  function system() {
    let next: Message[];
    try {
      next = [systemPrompt(root, config.model), memoryMessage(memory), ...notes];
    } catch (error) {
      // Keep the session going with what was loaded, for example when the data drive is unplugged.
      if (current.length) return current;
      throw error;
    }
    if (next.some((m, i) => m.content !== current[i]?.content)) current = next;
    return current;
  }
  try {
    await repl({
      client: createOpenAICompatClient(config),
      registry: registry([...coreTools, ...reminderTools(reminders), ...memoryTools(memory), ...servers.flatMap(s => s.tools)]),
      hooks, contextTokens: config.contextTokens, thinking: config.thinking,
      store, system, history: store.history,
    }, root, { store: reminders, notify: systemNotice }, memory, servers);
  } finally {
    await Promise.all(servers.map(s => s.close()));
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error && /^(请指定独立|请设置环境|搜索组件|会话|审计|记忆|MCP)/.test(error.message) ? error.message : "启动或运行失败，请检查参数和数据目录权限");
    process.exitCode = 1;
  });
}
