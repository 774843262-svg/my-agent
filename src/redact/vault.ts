import { randomBytes } from "node:crypto";
import { detect, kinds } from "./detect.ts";
import type { Kind } from "./detect.ts";
import { DEFAULT_GUARD } from "./guard.ts";
import type { Guard } from "./guard.ts";

const tag = randomBytes(2).toString("hex");
export const token = new RegExp("\\[\\[(" + kinds.join("|") + "):(\\d+):([a-fA-F0-9]{4})\\]\\]", "g");
export type Counts = Partial<Record<Kind, number>>;
export class Refusal extends Error {}

export function createVault(guard: () => Guard = () => DEFAULT_GUARD) {
  const values = new Map<string, string>();
  const ids = new Map<Kind, Map<string, string>>();
  const contextual = new Map<string, Set<string>>();

  // A search hit may echo an assigned password without the assignment.
  function echoes(text: string, counts: Counts) {
    const { on, rules, skip } = guard();
    if (!contextual.size || text.length < 8 || !on || !rules || skip.includes("api_key")) return text;
    let result = "";
    let start = 0;
    const tokens = text.matchAll(token);
    let next = tokens.next().value;
    for (let i = 0; i <= text.length - 8; i++) {
      if (next && i === next.index) {
        i += next[0].length - 1;
        next = tokens.next().value;
        continue;
      }
      const candidates = contextual.get(text.slice(i, i + 8));
      if (!candidates) continue;
      let longest = "";
      for (const value of candidates) {
        if (value.length > longest.length && i + value.length <= (next?.index ?? text.length)
          && text.startsWith(value, i)) longest = value;
      }
      if (!longest) continue;
      counts.api_key = (counts.api_key ?? 0) + 1;
      result += text.slice(start, i) + ids.get("api_key")!.get(longest)!;
      start = i + longest.length;
      i = start - 1;
    }
    return result + text.slice(start);
  }
  function mask(text: string, counts: Counts = {}, field = "", numbered = false) {
    const spans = detect(text, field, guard());
    let offset = 0;
    let out = "";
    for (const { start, end, type } of spans) {
      const raw = text.slice(start, end);
      const value = numbered && type === "api_key" && raw.includes("\n")
        ? raw.replace(/^\d+\t/gm, "").replace(/\n$/, "") : raw;
      const group = ids.get(type) ?? new Map<string, string>();
      ids.set(type, group);
      let key = group.get(value);
      if (!key) {
        key = "[[" + type + ":" + (group.size + 1) + ":" + tag + "]]";
        group.set(value, key);
        values.set(key, value);
      }
      if (value.length >= 8 && type === "api_key") {
        const prefix = value.slice(0, 8);
        const group = contextual.get(prefix) ?? new Set<string>();
        group.add(value);
        contextual.set(prefix, group);
      }
      counts[type] = (counts[type] ?? 0) + 1;
      const line = numbered ? raw.match(/^\d+\t/)?.[0] ?? "" : "";
      out += text.slice(offset, start) + line + key;
      offset = end;
    }
    return { text: echoes(out + text.slice(offset), counts), counts };
  }
  function maskDeep(input: unknown, counts: Counts = {}) {
    function visit(value: unknown, name = ""): unknown {
      if (typeof value === "string") return mask(value, counts, name).text;
      if (Array.isArray(value)) return value.map(item => visit(item));
      if (!value || typeof value !== "object") return value;
      const entries = Object.entries(value).map(([k,v]) => [mask(k, counts).text, visit(v,k)]);
      const result = Object.fromEntries(entries);
      if (Object.keys(result).length !== entries.length) throw Error("Key collision");
      return result;
    }
    return { value: visit(input), counts };
  }
  function restore(text: string, replace = (value: string, _type: Kind) => value) {
    return text.replace(token, (key, type: Kind) => {
      const value = values.get(key);
      if (value === undefined) throw new Refusal("Unknown or expired placeholder. Read the file again.");
      return replace(value, type);
    });
  }
  return { mask, maskDeep, restore, /** The real value behind a placeholder, as long as the program runs. */ original: (key: string) => values.get(key) };
}
