import { z } from "zod";
import { scopes } from "../memory/store.ts";
import type { MemoryStore } from "../memory/store.ts";
import { defineTool, failure } from "./types.ts";
import type { Tool } from "./types.ts";

const scopeNames = { user: "关于你，所有项目通用", project: "只用于本项目" };
const id = z.string().regex(/^[up]\d+$/);

export function memoryTools(store: MemoryStore): Tool[] {
  const remember = defineTool({
    name: "remember",
    description: "Save one lasting fact for future sessions, in one short self-contained sentence. Save unrelated facts separately. Use it when the user asks, or for a clear lasting preference or project convention. The user approves each one, so do not volunteer temporary task state or what the project files already say. Placeholders such as [[phone:…]] or [[email:…]] may be saved: the real value stays on this machine. Only [[api_key:…]] is refused. Save everything the user explicitly asked for, and say so if you left something out. Scope user applies everywhere, project only here. To correct a memory, pass its id in replaces instead of adding another.",
    risk: "write",
    schema: z.strictObject({
      text: z.string().trim().min(1).max(500), scope: z.enum(scopes), replaces: id.optional(),
    }),
    check({ text, scope, replaces }) {
      if (replaces !== undefined && store.get(replaces)?.scope !== scope) return failure("No such memory in that scope.");
      if (store.all().some(m => m.scope === scope && m.text === flat(text))) return failure("Already remembered.");
      return store.room(scope, text, replaces) ? undefined : failure("Memory is full. Replace or forget something first.");
    },
    preview({ text, scope, replaces }) {
      const old = replaces === undefined ? undefined : store.get(replaces);
      return ["记住（" + scopeNames[scope] + "）：", ...(old ? ["- " + old.text] : []), "+ " + flat(text)].join("\n");
    },
    async execute({ text, scope, replaces }) {
      return { content: "Remembered as " + store.save(scope, flat(text), replaces).id };
    },
  });
  const forget = defineTool({
    name: "forget",
    description: "Delete a memory by id, such as u3 or p1.",
    risk: "write",
    schema: z.strictObject({ id }),
    check: args => store.get(args.id) ? undefined : failure("No such memory."),
    preview: args => "忘记：" + (store.get(args.id)?.text ?? args.id),
    async execute(args) {
      return store.remove(args.id) ? { content: "Forgotten " + args.id } : failure("No such memory.");
    },
  });
  return [remember, forget] as Tool[];
}

// One memory is one Markdown line.
function flat(text: string) {
  return text.replace(/\s+/g, " ").trim();
}
