import { undo } from "../fs/undo.ts";
import type { Edit } from "../fs/undo.ts";
import type { ToolContext } from "../tools/types.ts";
import type { Agent } from "./loop.ts";

export function undoHistory() {
  const turns: Edit[][] = [];
  const reverted = new Set<string>();
  return {
    record(edits: Edit[]) {
      if (edits.length) turns.push(edits);
    },
    revert(agent: Agent, ctx: Pick<ToolContext, "workspaceRoot" | "fileState">) {
      const results = undo(turns.pop() ?? [], ctx);
      const report = [];
      for (const [name, ok] of results) {
        const path = agent.hooks.privacy.text(name);
        if (ok) reverted.add(path);
        report.push({ path, ok });
      }
      return report;
    },
    note() {
      return reverted.size ? "[User undid edits to " + JSON.stringify([...reverted]) + ". Read again.]\n" : "";
    },
    acknowledged() {
      reverted.clear();
    },
  };
}
