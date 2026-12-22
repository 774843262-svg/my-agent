import { z } from "zod";

export const efforts = ["low", "high", "max"] as const;
export type Effort = typeof efforts[number];
export interface ModelInfo { id: string; name: string; efforts: Effort[] }

// `name` and `effort` are DeepSeek additions. Other services usually send only the id.
const schema = z.object({
  data: z.array(z.object({
    id: z.string().min(1).max(200), name: z.string().min(1).max(200).nullish(),
    effort: z.object({ supported_levels: z.array(z.string()) }).nullish(),
  })).max(1000),
});

export async function listModels({ baseURL, apiKey }: { baseURL: string; apiKey: string }, fetch = globalThis.fetch): Promise<ModelInfo[]> {
  const response = await fetch(baseURL.replace(/\/+$/, "") + "/models", {
    headers: { Authorization: `Bearer ${apiKey}` }, redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("HTTP " + response.status);
  }
  return schema.parse(await response.json()).data.map(({ id, name, effort }) =>
    ({ id, name: name ?? id, efforts: efforts.filter(level => effort?.supported_levels.includes(level)) }));
}
