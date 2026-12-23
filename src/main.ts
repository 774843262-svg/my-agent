#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { rgPath } from "@vscode/ripgrep";
import { repl } from "./cli/repl.ts";
import { sanitize } from "./cli/sanitize.ts";
import { loadConfig } from "./config.ts";
import { systemNotice } from "./reminders/notify.ts";
import { reminderStore } from "./reminders/store.ts";
import { childEnv } from "./security/env-allowlist.ts";
import { openAgent, workspace } from "./session/open-agent.ts";

export const VERSION = "0.1.0";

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
  const reminders = reminderStore(config.dataDir);
  const { id, base, memory, servers, skills, hasNotes, close } = await openAgent({ config, root, resume: values.resume, reminders });
  try {
    console.log(sanitize(["会话：" + id, "模型：" + config.model, "工作区：" + root].join("\n")));
    if (hasNotes) console.log("已读取 AGENTS.md");
    const count = memory.all().length;
    if (count) console.log("已读取长期记忆 " + count + " 条，输入 /memory 查看");
    for (const { name, tools, error } of servers) {
      console.log(sanitize("MCP " + name + (error ? " 连接失败：" + error : "：" + tools.length + " 个工具")));
    }
    await repl(base, root, { store: reminders, notify: systemNotice }, memory, servers, skills);
  } finally {
    await close();
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error && /^(请指定独立|请设置环境|搜索组件|会话|审计|记忆|MCP)/.test(error.message) ? error.message : "启动或运行失败，请检查参数和数据目录权限");
    process.exitCode = 1;
  });
}
