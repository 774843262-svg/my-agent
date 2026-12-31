import type { OnnxRuntime } from "./core/ner.ts";

/** Runs the model as WebAssembly, so nothing has to be compiled or signed for one kind of computer. */
export async function loadRuntime(): Promise<OnnxRuntime> {
  const ort = await import("onnxruntime-web");
  ort.env.wasm.numThreads = 4;
  ort.env.logLevel = "error";
  return ort as unknown as OnnxRuntime;
}
