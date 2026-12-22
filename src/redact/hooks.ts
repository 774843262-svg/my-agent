import type { Audit } from "../audit/log.ts";
import { snapshot } from "../fs/file-state.ts";
import type { CoreHooks } from "../hooks/pipeline.ts";
import type { Message } from "../llm/types.ts";
import { guardedPath } from "../security/workspace-guard.ts";
import type { Kind } from "./detect.ts";
import { createVault, Refusal, token } from "./vault.ts";
import type { Counts } from "./vault.ts";

// Tools whose text stays in the user's own data directory and so keeps real values.
const local = new Set(["set_reminder", "remember"]);

export class AuditFailure extends Error {}

export function redaction(root: string, audit: Audit) {
  const vault = createVault();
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
    const result = vault.mask(text, {}, false, numbered);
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
  function register(hooks: CoreHooks) {
    hooks.onUserInput.use(value => value === null ? null : clean(value, "onUserInput"));
    hooks.beforeModelRequest.use(list => list && messages(list, "beforeModelRequest"));
    hooks.afterToolCall.use((result, name) => ({
      ...result, content: clean(result.content, "afterToolCall", name === "read_file"),
    }));
    hooks.transformToolArgs.use((args, name) => {
      const counts: Counts = {};
      if (name === "ask_user") return args;
      let file: string | undefined;
      for (const [field, text] of Object.entries(args)) {
        if (typeof text !== "string") continue;
        const matches = [...text.matchAll(token)];
        if (matches.length !== (text.match(/\[\[[\w-]+:\d+:[^\]\s]+\]\]/g)?.length ?? 0)) {
          throw new Refusal("Unknown placeholder. Read the file again.");
        }
        if (!matches.length) continue;
        for (const match of matches) {
          const type = match[1] as Kind;
          counts[type] = (counts[type] ?? 0) + 1;
        }
        try {
          const search = name === "search" && field === "pattern";
          if (!search && !(name === "edit_file" && ["old_string","new_string"].includes(field))
            && !(local.has(name) && field === "text")) {
            throw new Refusal("Placeholders are prohibited in shell commands, paths and globs.");
          }
          args[field] = vault.restore(text, (value, type) => {
            if (search) return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            if (type === "api_key" && local.has(name)) throw new Refusal("Secrets cannot be stored in reminders or memory.");
            if (type === "api_key") {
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
    register, messages, record,
    text: (value: string) => clean(value, "error"),
    flush(emit?: (counts: Counts) => void) {
      const counts = pending;
      pending = {};
      if (Object.keys(counts).length) emit?.(counts);
    },
  };
}
