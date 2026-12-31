import type { Audit } from "../audit/log.ts";
import { snapshot } from "../fs/file-state.ts";
import type { CoreHooks } from "../hooks/pipeline.ts";
import type { Message } from "../llm/types.ts";
import { guardedPath } from "../security/workspace-guard.ts";
import { secretKinds } from "./detect.ts";
import type { Kind } from "./detect.ts";
import { DEFAULT_GUARD } from "./guard.ts";
import type { Guard } from "./guard.ts";
import { names } from "./names.ts";
import { createVault, Refusal, token } from "./vault.ts";
import type { Counts } from "./vault.ts";

// Tools whose text stays in the user's own data directory and so keeps real values.
const local = new Set(["set_reminder", "remember", "schedule_task"]);

// Files the agent builds from structured content. Real values belong in them, credentials do not.
const documents = new Set(["create_document", "create_spreadsheet", "create_slides", "draw", "propose_spec"]);

const anyToken = /\[\[[\w-]+:\d+:[^\]\s]+\]\]/g;

export class AuditFailure extends Error {}

/** Every text in the messages that will be checked. */
function* texts(list: readonly Message[]): Generator<string> {
  function* leaves(value: unknown): Generator<string> {
    if (typeof value === "string") yield value;
    else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) {
      yield key;
      yield* leaves(item);
    }
  }
  for (const message of list) {
    if (message.content) yield message.content;
    if (message.role !== "assistant") continue;
    if (message.reasoning_content) yield message.reasoning_content;
    for (const { function: { arguments: raw } } of message.tool_calls ?? []) {
      try {
        yield* leaves(JSON.parse(raw));
      } catch {
        yield raw;
      }
    }
  }
}

export function redaction(root: string, audit: Audit, guard: () => Guard = () => DEFAULT_GUARD) {
  const vault = createVault(guard);
  /** The rules answer at once. Names need the model, which reads the texts first. */
  async function read(list: Iterable<string>) {
    const { on, names: wanted } = guard();
    if (on && wanted) await names.ready(list);
  }
  let pending: Counts = {};
  function record(event: Parameters<Audit>[0]) {
    try {
      audit(event);
    } catch {
      throw new AuditFailure("审计写入失败");
    }
  }
  function report(point: string, counts: Counts, action: "masked" | "restored" | "blocked" = "masked") {
    for (const [key, count] of Object.entries(counts)) {
      const type = key as Kind;
      record({ point, type, count, action });
      if (action === "masked") pending[type] = (pending[type] ?? 0) + count;
    }
  }
  function clean(text: string, point: string, numbered = false) {
    const result = vault.mask(text, {}, "", numbered);
    report(point, result.counts);
    return result.text;
  }
  function messages(list: Message[], point: string) {
    const counts: Counts = {};
    const mask = (text: string) => vault.mask(text, counts).text;
    for (const message of list) {
      if (message.content) message.content = mask(message.content);
      if (message.role === "tool") message.tool_call_id = mask(message.tool_call_id);
      if (message.role !== "assistant") continue;
      if (message.reasoning_content) message.reasoning_content = mask(message.reasoning_content);
      for (const call of message.tool_calls ?? []) {
        call.id = mask(call.id);
        const fn = call.function;
        fn.name = mask(fn.name);
        let args: unknown;
        try {
          args = JSON.parse(fn.arguments);
        } catch {
          fn.arguments = mask(fn.arguments);
          continue;
        }
        fn.arguments = JSON.stringify(vault.maskDeep(args, counts).value);
      }
    }
    report(point, counts);
    return list;
  }
  // Arguments can be nested. The user sees the restored values before they leave.
  function nested(args: Record<string, unknown>, counts: Counts, secrets: string) {
    function visit(value: unknown): unknown {
      if (typeof value === "string") {
        if ([...value.matchAll(token)].length !== (value.match(anyToken)?.length ?? 0)) {
          throw new Refusal("Unknown placeholder. Read the file again.");
        }
        return vault.restore(value, (original, type) => {
          counts[type] = (counts[type] ?? 0) + 1;
          if (secretKinds.has(type)) throw new Refusal(secrets);
          return original;
        });
      }
      if (Array.isArray(value)) return value.map(visit);
      if (!value || typeof value !== "object") return value;
      return Object.fromEntries(Object.entries(value).map(([key, item]) => {
        if (key.match(anyToken)) throw new Refusal("Placeholders are prohibited in argument names.");
        return [key, visit(item)];
      }));
    }
    try {
      const result = visit(args) as Record<string, unknown>;
      report("transformToolArgs", counts, "restored");
      return result;
    } catch (error) {
      report("transformToolArgs", counts, "blocked");
      throw error;
    }
  }
  function register(hooks: CoreHooks) {
    hooks.onUserInput.use(async value => {
      if (value === null) return null;
      await read([value]);
      return clean(value, "onUserInput");
    });
    hooks.beforeModelRequest.use(async list => {
      if (!list) return list;
      await read(texts(list));
      return messages(list, "beforeModelRequest");
    });
    hooks.afterToolCall.use(async (result, name) => {
      await read([result.content]);
      return { ...result, content: clean(result.content, "afterToolCall", name === "read_file") };
    });
    hooks.transformToolArgs.use((args, name) => {
      const counts: Counts = {};
      // Helpers get the placeholders. They share the mapping, so nothing has to be restored.
      if (name === "ask_user" || name === "delegate") return args;
      if (name.startsWith("mcp__")) return nested(args, counts, "Secrets cannot be sent to external tools.");
      if (documents.has(name) && !String(args.path).match(anyToken)) return nested(args, counts, "Secrets cannot be written into documents.");
      if (name === "computer_action" && ![args.app, args.ref, args.key].some(value => String(value).match(anyToken))) return nested(args, counts, "Secrets cannot be typed into other apps.");
      if (name === "browser_action") return nested(args, counts, "Secrets cannot be typed into web pages.");
      let file: string | undefined;
      for (const [field, text] of Object.entries(args)) {
        if (typeof text !== "string") continue;
        const matches = [...text.matchAll(token)];
        if (matches.length !== (text.match(anyToken)?.length ?? 0)) {
          throw new Refusal("Unknown placeholder. Read the file again.");
        }
        if (!matches.length) continue;
        for (const match of matches) {
          const type = match[1] as Kind;
          counts[type] = (counts[type] ?? 0) + 1;
        }
        try {
          const search = name === "search" && field === "pattern";
          // A name can be part of a path or a command. It is only Chinese characters, so it cannot add anything else to them.
          const plain = matches.every(match => match[1] === "name");
          if (!search && !plain && !(name === "edit_file" && ["old_string","new_string"].includes(field))
            && !(local.has(name) && (field === "text" || field === "title"))) {
            throw new Refusal("Placeholders are prohibited in shell commands, paths and globs.");
          }
          args[field] = vault.restore(text, (value, type) => {
            if (search) return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            if (secretKinds.has(type) && local.has(name)) throw new Refusal("Secrets cannot be stored in reminders or memory.");
            if (secretKinds.has(type)) {
              try {
                file ??= snapshot(guardedPath(root, String(args.path), true)).text;
              } catch {
                file = "";
              }
              if (!file.includes(value)) throw new Refusal("A secret may only be reused in a file already containing it.");
            }
            return value;
          });
        } catch (error) {
          report("transformToolArgs", counts, "blocked");
          throw error;
        }
      }
      report("transformToolArgs", counts, "restored");
      return args;
    });
  }
  return {
    register, messages, record, original: vault.original,
    text: (value: string) => clean(value, "error"),
    deep<T>(value: T, point: string): T {
      const result = vault.maskDeep(value);
      report(point, result.counts);
      return result.value as T;
    },
    flush(emit?: (counts: Counts) => void) {
      const counts = pending;
      pending = {};
      if (Object.keys(counts).length) emit?.(counts);
    },
  };
}
