import { existsSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { NerSpan } from "./core/ner.ts";

const KEEP = 4000;
const BLOCK = 400;
const han = /\p{Script=Han}.*\p{Script=Han}/u;

/** Lines that can hold a Chinese name, in blocks. Everything else, such as code, is not worth a look. */
function* blocks(text: string): Generator<{ at: number; text: string }> {
  let start = -1;
  let end = 0;
  let at = 0;
  for (const line of text.split("\n")) {
    const next = at + line.length;
    if (han.test(line)) {
      if (start >= 0 && next - start > BLOCK) {
        yield { at: start, text: text.slice(start, end) };
        start = -1;
      }
      if (start < 0) start = at;
      end = next;
    } else if (start >= 0) {
      yield { at: start, text: text.slice(start, end) };
      start = -1;
    }
    at = next + 1;
  }
  if (start >= 0) yield { at: start, text: text.slice(start, end) };
}

/**
 * Finds names in a thread of its own, because a long text takes seconds.
 * Results are kept, so a conversation is not read again with every request.
 */
export function nameFinder() {
  const known = new Map<string, readonly NerSpan[]>();
  const waiting = new Map<number, { texts: string[]; done(): void; fail(error: Error): void }>();
  let worker: Worker | undefined;
  let count = 0;

  function start() {
    // The app is bundled into one file and has the worker beside it.
    const file = [join(import.meta.dirname, "names-worker.js"), join(import.meta.dirname, "names-worker.ts")].find(existsSync)!;
    const next = new Worker(file);
    const fail = (error: Error) => {
      if (worker === next) worker = undefined;
      for (const job of waiting.values()) job.fail(error);
      waiting.clear();
    };
    next.on("message", ({ id, found, error }: { id: number; found?: NerSpan[][]; error?: string }) => {
      const job = waiting.get(id);
      waiting.delete(id);
      if (!waiting.size) next.unref();
      if (!job) return;
      if (!found) return job.fail(Error("人名识别没有运行：" + error));
      job.texts.forEach((text, i) => {
        if (known.size >= KEEP) known.delete(known.keys().next().value!);
        known.set(text, found[i]!);
      });
      job.done();
    });
    next.on("error", error => fail(Error("人名识别没有运行：" + error.message)));
    next.on("exit", () => fail(Error("人名识别中途停了")));
    return next;
  }
  return {
    /** Reads the texts ahead. Rejects when the model cannot run, so that nothing goes out unchecked. */
    async ready(texts: Iterable<string>) {
      const missing = new Set<string>();
      for (const text of texts) for (const block of blocks(text)) if (!known.has(block.text)) missing.add(block.text);
      if (!missing.size) return;
      worker ??= start();
      worker.ref();
      await new Promise<void>((done, fail) => {
        waiting.set(++count, { texts: [...missing], done, fail });
        worker!.postMessage({ id: count, texts: [...missing] });
      });
    },
    get(text: string): NerSpan[] {
      const spans: NerSpan[] = [];
      for (const block of blocks(text)) for (const { start, end, score } of known.get(block.text) ?? []) spans.push({ start: start + block.at, end: end + block.at, score });
      return spans;
    },
  };
}
export type NameFinder = ReturnType<typeof nameFinder>;
/** One model for the whole program. */
export const names = nameFinder();
