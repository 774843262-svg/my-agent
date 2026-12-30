import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Tool as RemoteTool } from "@modelcontextprotocol/client";
import { atomicWrite } from "../fs/atomic-write.ts";

/** Tool definitions of remote servers, so that a new task does not wait for the network. */
export function toolCache(dataDir: string) {
  const path = join(dataDir, "mcp-tools.json");
  let saved: Record<string, { url: string; tools: RemoteTool[] }> = {};
  try {
    saved = JSON.parse(readFileSync(path, "utf8")) as typeof saved ?? {};
  } catch {
    // Absent or damaged: servers are asked again.
  }
  return {
    get: (name: string, url: string) => saved[name]?.url === url && Array.isArray(saved[name].tools) ? saved[name].tools : undefined,
    set(name: string, url: string, tools: RemoteTool[]) {
      const text = JSON.stringify(tools);
      if (saved[name]?.url === url && JSON.stringify(saved[name].tools) === text) return;
      saved[name] = { url, tools };
      try {
        mkdirSync(dataDir, { recursive: true, mode: 0o700 });
        atomicWrite(path, Buffer.from(JSON.stringify(saved)), 0o600, () => {});
      } catch {
        // Only costs time at the next start.
      }
    },
  };
}
export type ToolCache = ReturnType<typeof toolCache>;
