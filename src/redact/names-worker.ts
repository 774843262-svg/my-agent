import { existsSync } from "node:fs";
import { join } from "node:path";
import { parentPort } from "node:worker_threads";
import { createOnnxNerBackend } from "./core/ner.ts";

const modelDir = join(import.meta.dirname, "names");
const threads = 4;
let backend: ReturnType<typeof createOnnxNerBackend> | undefined;

parentPort!.on("message", async ({ id, texts }: { id: number; texts: string[] }) => {
  try {
    if (!existsSync(join(modelDir, "model_int8.onnx"))) throw Error("缺少人名识别模型");
    backend ??= createOnnxNerBackend({ modelDir, threads });
    const found = [];
    for (const text of texts) found.push(await backend.names(text));
    parentPort!.postMessage({ id, found });
  } catch (error) {
    // A model that failed to load is tried again next time.
    backend = undefined;
    parentPort!.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
