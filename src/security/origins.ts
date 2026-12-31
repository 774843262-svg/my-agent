import { mkdirSync, readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import { z } from "zod";
import { atomicWrite } from "../fs/atomic-write.ts";
import { catalog } from "../mcp/catalog.ts";
import type { StoredSessionEvent } from "../session/jsonl-store.ts";
import type { ToolResult } from "../tools/types.ts";

/** Where text came from that neither the user nor the project wrote. It may hold instructions meant for the agent. */
const originSchema = z.strictObject({ kind: z.enum(["web", "tool", "file", "command", "app"]), name: z.string().max(500), /** The project file that carried it here. */ via: z.string().max(500).optional() });
export type Origin = z.infer<typeof originSchema>;
/** What could go wrong: data leaves, something is done elsewhere, or it stays for later sessions. */
export type Effect = "send" | "act" | "keep";
export interface Concern { effect: Effect; origins: Origin[] }
export const originKey = ({ kind, name }: Origin) => kind + ":" + name;

const ATTACHED = /^附件\//;
const LINK = /https?:\/\/[^\s"'<>()\[\]{}，。；、）】]+/g;
const FROM_PROJECT = new Set(["read_file", "read_document", "search", "shell", "run_code"]);
/** Installing packages, and nothing else in the same line. It prints progress, not pages. */
const INSTALL = /^\s*(npm|pnpm|yarn|bun|pip3?|uv|brew|cargo)\s+(install|i|ci|add|update|upgrade|sync|fetch|build)\b[^;&|<>$`\n]*$/;
const WRITES = new Set(["edit_file", "create_document", "create_spreadsheet", "create_slides", "draw"]);
const LASTS = new Set(["remember", "schedule_task"]);

const site = (address: string) => {
  try {
    const { origin, protocol } = new URL(address);
    return /^https?:$/.test(protocol) ? origin : undefined;
  } catch {
    return undefined;
  }
};
const trimmed = (link: string) => link.replace(/[.,;:!?]+$/, "");
/** The page a browser result shows: its address is on the second line. */
const shown = (content: string) => site(content.split("\n", 2)[1] ?? "");
const isPublic = (name: string) => catalog.some(item => item.name === name);
const server = (tool: string) => /^mcp__([a-z0-9-]{1,20})__/.exec(tool)?.[1];

/** Which project files the agent wrote after reading something from elsewhere. Kept, because a later session may read them. */
export function originFiles(dataDir: string, root: string) {
  const path = join(dataDir, "origins.json");
  const schema = z.record(z.string(), z.record(z.string(), z.array(originSchema)));
  const load = () => {
    try {
      return schema.parse(JSON.parse(readFileSync(path, "utf8")));
    } catch {
      return {};
    }
  };
  return {
    all: (): Record<string, Origin[]> => load()[root] ?? {},
    set(file: string, origins: Origin[]) {
      const saved = load();
      const files = { ...saved[root] };
      if (origins.length) files[file] = origins;
      else delete files[file];
      mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      atomicWrite(path, Buffer.from(JSON.stringify({ ...saved, [root]: files })), 0o600, () => {});
    },
  };
}
type Files = ReturnType<typeof originFiles>;
const nowhere: Files = { all: () => ({}), set() {} };

/**
 * Remembers what a session has read from elsewhere, and stops actions that this could have caused.
 * It does not guess whether the model was influenced: having read it is enough. The user can trust an origin.
 */
export function originTracker(files: Files = nowhere, changed: () => void = () => {}) {
  const origins = new Map<string, Origin>();
  const trusted = new Set<string>();
  const links = new Set<string>();
  /** Whether the session has read anything of the user's. Without that there is nothing to give away. */
  let holds = false;
  let replaying = false;

  function add(origin: Origin) {
    const key = originKey(origin);
    if (origins.has(key)) return;
    origins.set(key, origin);
    changed();
  }
  function note(text: string) {
    for (const [link] of text.matchAll(LINK)) if (links.size < 20_000) links.add(trimmed(link));
  }
  const open = () => [...origins.values()].filter(origin => !trusted.has(originKey(origin)));

  /** Called after a tool ran. The arguments may still hold placeholders. */
  function saw(tool: string, args: Readonly<Record<string, unknown>>, { content, isError }: ToolResult) {
    const from = server(tool);
    // An error text from a server is its own words too.
    if (isError && !from) return;
    const before = open();
    if (from) {
      add({ kind: "tool", name: from });
      // Anything but a public search service may have answered with the user's own data.
      if (!isPublic(from)) holds = true;
    }
    else if (tool.startsWith("browser_")) {
      const page = shown(content);
      if (page) add({ kind: "web", name: page });
    } else if (tool === "computer_read" || tool === "computer_action") {
      add({ kind: "app", name: String(args.app) });
      holds = true;
    }
    else if (tool === "shell" && args.network === true && !INSTALL.test(String(args.command))) {
      const hosts = [...new Set([...String(args.command).matchAll(LINK)].flatMap(([link]) => site(link) ?? []))];
      // Without an address the program stands for where it went, so that trusting npm covers its next call.
      const [program = "shell"] = /[\w./-]+/.exec(String(args.command).replace(/^(\s*\w+=\S*\s+)+/, "")) ?? [];
      for (const name of hosts.length ? hosts : [program.split("/").at(-1)!]) add({ kind: "command", name });
    }
    if (FROM_PROJECT.has(tool)) {
      holds = true;
      const path = typeof args.path === "string" ? normalize(args.path) : "";
      if (ATTACHED.test(path)) add({ kind: "file", name: path });
      // A search or a command can show marked files without naming them in its arguments.
      const text = tool === "read_file" || tool === "read_document" ? "" : content + "\n" + String(args.command ?? args.code ?? "");
      for (const [file, list] of Object.entries(files.all())) if (file === path || text.includes(file)) for (const origin of list) add({ ...origin, via: file });
      if (text) for (const [file] of text.matchAll(/附件\/[^\s:"'|<>*?]+/g)) add({ kind: "file", name: file });
    }
    if (WRITES.has(tool) && !replaying && typeof args.path === "string") {
      const path = normalize(args.path);
      const old = files.all()[path] ?? [];
      // Editing a part leaves the rest as it was. A new file starts clean.
      const kept = tool === "edit_file" && args.old_string !== "" ? old : [];
      const list = [...new Map([...kept, ...before.map(({ kind, name }) => ({ kind, name }))].map(origin => [originKey(origin), origin])).values()].slice(0, 20);
      if (list.length || old.length) files.set(path, list);
    }
    note(content);
  }

  /** Why an action needs a closer look, if it does. `page` is the site open in the browser. */
  function concern(tool: string, args: Readonly<Record<string, unknown>>, page = ""): Concern | undefined {
    const all = open();
    if (!all.length) return undefined;
    const except = (...own: string[]) => all.filter(origin => !own.includes(originKey(origin)));
    const when = (effect: Effect, list: Origin[]) => list.length ? { effect, origins: list } : undefined;
    const to = server(tool);
    if (to) {
      // Search services only take a question. That is harmless as long as nothing of the user's could be in it.
      if (!holds && isPublic(to)) return undefined;
      return when("send", except("tool:" + to));
    }
    switch (tool) {
      case "shell": return args.network === true ? when("send", all) : undefined;
      case "browser_open": {
        const url = String(args.url).trim();
        // A link that was read or typed as it stands cannot carry anything new.
        return !holds || links.has(trimmed(url)) ? undefined : when("send", except("web:" + site(url)));
      }
      case "browser_action": return args.action === "scroll" || args.action === "back" ? undefined : when("act", except("web:" + page));
      case "computer_action": return when("act", except("app:" + args.app));
      case "edit_file": return /(^|\/)AGENTS\.md$/i.test(String(args.path)) ? when("keep", all) : undefined;
      default: return LASTS.has(tool) ? when("keep", all) : undefined;
    }
  }
  /** Rebuilds the list from the log of a session that goes on. Trust has to be given again. */
  function replay(events: readonly StoredSessionEvent[]) {
    const calls = new Map<string, { name: string; args: Record<string, unknown>; ran: boolean }>();
    replaying = true;
    for (const event of events) {
      if (event.type === "user") note(event.content);
      else if (event.type === "assistant") for (const { id, function: { name, arguments: raw } } of event.message.tool_calls ?? []) {
        try {
          calls.set(id, { name, args: JSON.parse(raw) as Record<string, unknown>, ran: false });
        } catch {
          // It never ran.
        }
      } else if (event.type === "tool_call") {
        const call = calls.get(event.id);
        if (call) call.ran = event.decision === "allow" || event.decision === "user_approved";
      } else if (event.type === "tool_result") {
        const call = calls.get(event.id);
        if (call?.ran) saw(call.name, call.args, event);
      }
    }
    replaying = false;
  }
  return {
    saw, concern, replay,
    /** What the user wrote. Links in it are the user's own. */
    typed: note,
    list: () => [...origins.values()].map(origin => ({ ...origin, trusted: trusted.has(originKey(origin)) })),
    trust(keys: readonly string[], on = true) {
      for (const key of keys) if (on) trusted.add(key); else trusted.delete(key);
      changed();
    },
  };
}
export type OriginTracker = ReturnType<typeof originTracker>;
