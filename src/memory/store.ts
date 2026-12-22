import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { atomicWrite } from "../fs/atomic-write.ts";
import { withLock } from "../fs/lock.ts";

export const scopes = ["user", "project"] as const;
export type Scope = typeof scopes[number];
export interface Memory { id: string; scope: Scope; text: string }

export const MAX_CHARS = 12_000;
const entry = /^- (?:\[([up]\d+)\] )?(.*\S)\s*$/;

/**
 * Plain Markdown the user can edit: every "- " line is a memory, other lines are kept as they are.
 * Holds real values, like reminders, because placeholders do not survive a restart.
 */
export function memoryStore(dataDir: string, workspace: string) {
  const key = createHash("sha256").update(workspace).digest("hex").slice(0, 12);
  const paths: Record<Scope, string> = {
    user: join(dataDir, "memory", "user.md"),
    project: join(dataDir, "memory", "projects", basename(workspace).replace(/[^\p{L}\p{N}._-]/gu, "_") + "-" + key + ".md"),
  };
  const headings: Record<Scope, string> = { user: "# 关于用户", project: "# 关于项目 " + workspace.replace(/\s+/g, " ") };

  function lines(scope: Scope): string[] {
    try {
      if (!lstatSync(paths[scope]).isFile()) throw new Error("记忆文件无效");
      return readFileSync(paths[scope], "utf8").replace(/\n+$/, "").split(/\r?\n/);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [headings[scope], ""];
      throw error;
    }
  }

  // Lines written by hand have no id yet. Numbering is stable, so reading twice gives the same ids.
  function parse(scope: Scope) {
    const rows = lines(scope).map(raw => ({ raw, match: entry.exec(raw) }));
    const seen = new Set<string>();
    let last = 0;
    for (const { match } of rows) {
      const id = match?.[1];
      if (id?.[0] === scope[0]) last = Math.max(last, Number(id!.slice(1)));
    }
    return rows.map(({ raw, match }) => {
      if (!match) return { raw };
      let id = match[1];
      if (!id || id[0] !== scope[0] || seen.has(id)) id = scope[0]! + ++last;
      seen.add(id);
      return { raw, memory: { id, scope, text: match[2]! } };
    });
  }

  function update<T>(scope: Scope, change: (rows: ReturnType<typeof parse>) => T): T {
    return withLock(paths[scope], () => {
      const rows = parse(scope);
      const result = change(rows);
      const text = rows.map(({ raw, memory }) => memory ? `- [${memory.id}] ${memory.text}` : raw).join("\n") + "\n";
      atomicWrite(paths[scope], Buffer.from(text), 0o600, () => {});
      return result;
    });
  }

  const list = (scope: Scope) => parse(scope).flatMap(row => row.memory ?? []);
  const scopeOf = (id: string): Scope => id.startsWith("u") ? "user" : "project";
  const get = (id: string) => list(scopeOf(id)).find(item => item.id === id);
  const room = (scope: Scope, text: string, replaces?: string) =>
    list(scope).reduce((sum, item) => sum + (item.id === replaces ? 0 : item.text.length), text.length) <= MAX_CHARS;

  return {
    paths,
    all: () => scopes.flatMap(list),
    get,
    room,
    save(scope: Scope, text: string, replaces?: string): Memory {
      return update(scope, rows => {
        const old = replaces === undefined ? undefined : rows.find(row => row.memory?.id === replaces);
        if (replaces !== undefined && !old?.memory) throw new Error("No such memory");
        if (old?.memory) {
          old.memory.text = text;
          return old.memory;
        }
        const last = Math.max(0, ...rows.map(row => Number(row.memory?.id.slice(1) ?? 0)));
        const memory = { id: scope[0]! + (last + 1), scope, text };
        rows.push({ raw: "", memory });
        return memory;
      });
    },
    remove(id: string): Memory | undefined {
      if (!get(id)) return undefined;
      return update(scopeOf(id), rows => {
        const index = rows.findIndex(row => row.memory?.id === id);
        return index < 0 ? undefined : rows.splice(index, 1)[0]!.memory;
      });
    },
  };
}

export type MemoryStore = ReturnType<typeof memoryStore>;
