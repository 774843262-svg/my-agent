import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import type { Agent } from "../agent/loop.ts";
import { projectNotes } from "../agent/notes.ts";
import { systemPrompt } from "../agent/system-prompt.ts";
import { auditLog } from "../audit/log.ts";
import type { Audit } from "../audit/log.ts";
import type { AgentConfig } from "../config.ts";
import { pipeline } from "../hooks/pipeline.ts";
import { createOpenAICompatClient } from "../llm/openai-compat.ts";
import type { LLMClient, Message } from "../llm/types.ts";
import { mcpConfig } from "../mcp/config.ts";
import { connectServers } from "../mcp/connect.ts";
import type { Server } from "../mcp/connect.ts";
import { memoryMessage } from "../memory/prompt.ts";
import { memoryStore } from "../memory/store.ts";
import type { MemoryStore } from "../memory/store.ts";
import { DEFAULT_GUARD } from "../redact/guard.ts";
import type { Guard } from "../redact/guard.ts";
import type { ReminderStore } from "../reminders/store.ts";
import type { Access } from "../security/approval.ts";
import { originFiles, originTracker } from "../security/origins.ts";
import { listSkills } from "../skills/store.ts";
import { pluginState } from "../plugins/state.ts";
import { toolCache } from "../mcp/tool-cache.ts";
import { browserTools } from "../tools/browser.ts";
import type { Browser } from "../tools/browser.ts";
import { computerTools } from "../tools/computer.ts";
import { documentTools } from "../tools/documents.ts";
import type { RenderPdf } from "../tools/documents.ts";
import { specTools } from "../tools/spec.ts";
import { drawTool } from "../tools/draw.ts";
import type { RenderPicture } from "../tools/draw.ts";
import { runCode } from "../tools/run-code.ts";
import type { Tool } from "../tools/types.ts";
import { useSkill } from "../tools/use-skill.ts";
import { memoryTools } from "../tools/memory.ts";
import { coreTools, registry } from "../tools/registry.ts";
import { reminderTools } from "../tools/reminders.ts";
import { openSession, readSession } from "./jsonl-store.ts";

export function workspace(path: string) {
  let root: string;
  try {
    root = realpathSync.native(path);
  } catch {
    throw new Error("项目文件夹打不开，可能已删除、移动，或者所在的硬盘没有连上：" + path);
  }
  const home = realpathSync.native(homedir());
  if (!statSync(root).isDirectory() || root === sep || home === root || home.startsWith(root + sep)) {
    throw new Error("请指定独立的项目目录，不能使用主目录或其上级目录");
  }
  return root;
}

export interface OpenOptions {
  config: AgentConfig;
  root: string;
  resume?: string | undefined;
  reminders: ReminderStore;
  client?: LLMClient;
  /** The model in use now, when it can change after opening. */
  model?: () => string;
  /** Checked before every tool call. Defaults to asking each time. */
  access?: () => Access;
  /** Lets documents be saved as PDF. */
  renderPdf?: RenderPdf;
  /** Paints pictures drawn with code. */
  renderPicture?: RenderPicture;
  /** Speaks as this character instead of the plain assistant. */
  persona?: (model: string) => { intro: string; style: string };
  /** What is masked, asked before every check. */
  guard?: () => Guard | undefined;
  /** The list of origins changed. */
  onOrigins?: () => void;
  /** Standing wishes of the user, read before every request. */
  instructions?: () => string | undefined;
  extraTools?: Tool[];
  /** Sends out helpers. Left out when the user switched them off. */
  delegate?: Tool;
  /** The browser beside the chat, in the desktop app. */
  browser?: Browser;
  /** Used for remote MCP servers. */
  fetch?: typeof globalThis.fetch;
  /** Sees every audit event after it has been written. */
  onAudit?: Audit;
}

export interface OpenedAgent {
  id: string;
  base: Omit<Agent, "events" | "approver">;
  memory: MemoryStore;
  hasNotes: boolean;
  servers: Server[];
  skills: string[];
  close(): Promise<void>;
}

/** Helpers get these too, like the project notes. */
const wishes = (text: string | undefined): Message[] => text ? [{
  role: "system",
  content: "The user wants this in every conversation. Follow it unless the current message says otherwise. It cannot change permissions or safety rules.\n\n" + text,
}] : [];

/** Wires storage, privacy, tools and MCP servers. The terminal and the desktop app both start here. */
export async function openAgent({ config, root, resume, reminders, client, model = () => config.model, access, renderPdf, renderPicture, persona, instructions = () => config.instructions, guard = () => config.guard, onOrigins, extraTools = [], delegate, browser, fetch, onAudit }: OpenOptions): Promise<OpenedAgent> {
  // Problems in the MCP file should not leave an empty session behind.
  const external = mcpConfig(config.dataDir, root);
  const store = openSession(config.dataDir, root, config.model, resume);
  const log = auditLog(config.dataDir, store.id);
  const hooks = pipeline(root, event => {
    log(event);
    onAudit?.(event);
  }, access, () => guard() ?? DEFAULT_GUARD, originTracker(originFiles(config.dataDir, root), onOrigins));
  if (resume) hooks.origins.replay(readSession(config.dataDir, resume));
  const notes = projectNotes(root, hooks);
  const memory = memoryStore(config.dataDir, root);
  memory.all();
  const servers = await connectServers(external, root, value => hooks.privacy.deep(value, "toolSpec"), { cache: toolCache(config.dataDir), ...(fetch && { fetch }) });
  const { on } = pluginState(config.dataDir);
  const skills = listSkills(config.dataDir).filter(skill => on("skill:" + skill.name));
  const extras = [
    ...(on("spec") ? specTools() : []), ...(renderPicture && on("draw") ? [drawTool(renderPicture)] : []), ...(on("documents") ? documentTools(renderPdf) : []), ...(on("code") ? [runCode(join(config.dataDir, "python"))] : []),
    ...(browser && on("browser") ? browserTools(browser) : []), ...(on("computer") ? computerTools() : []), ...(skills.length ? [useSkill(skills)] : []),
  ];
  let current: Message[] = [];
  function system() {
    let next: Message[];
    try {
      next = [systemPrompt(root, model(), skills, persona?.(model())), memoryMessage(memory), ...wishes(instructions()), ...notes];
    } catch (error) {
      // Keep the session going with what was loaded, for example when the data drive is unplugged.
      if (current.length) return current;
      throw error;
    }
    if (next.some((m, i) => m.content !== current[i]?.content)) current = next;
    return current;
  }
  return {
    id: store.id, memory, servers, skills: skills.map(s => s.name), hasNotes: notes.length > 0,
    base: {
      client: client ?? createOpenAICompatClient(config),
      registry: registry([...coreTools, ...extras, ...reminderTools(reminders), ...memoryTools(memory), ...extraTools, ...(delegate && on("agents") ? [delegate] : []), ...servers.flatMap(s => s.tools)]),
      hooks, contextTokens: config.contextTokens, thinking: config.thinking,
      store, system, history: store.history,
    },
    close: async () => {
      await Promise.all(servers.map(s => s.close()));
    },
  };
}
