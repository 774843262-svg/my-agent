import { z } from "zod";
import { report, runSandboxed } from "../sandbox/run.ts";
import { defineTool } from "./types.ts";

export const shell = defineTool({
  name: "shell",
  description: "Run a Bash command. It already starts in the workspace root, so do not cd there. Network is off by default. Request network: true only when necessary, as it needs extra approval. Commands require approval: prefer search and read_file for inspecting code, and keep commands short. Timeout defaults to 120 seconds.",
  risk: "exec",
  schema: z.strictObject({ command: z.string().min(1), network: z.boolean().optional(), timeout_sec: z.int().min(1).max(600).optional() }),
  async execute({ command, network = false, timeout_sec = 120 }, ctx) {
    try {
      return report(await runSandboxed({ root: ctx.workspaceRoot, command, network, timeout: timeout_sec, signal: ctx.signal }));
    } catch {
      return { content: "Shell refused: macOS sandbox unavailable or unsafe workspace.", isError: true };
    }
  },
});
