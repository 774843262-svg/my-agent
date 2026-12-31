import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { branchDir, branchStore } from "../agent/branches.ts";
import { unmarked } from "../agent/modes.ts";
import { unstamp } from "../buddy/prompt.ts";
import { readSession } from "./jsonl-store.ts";
import type { StoredSessionEvent } from "./jsonl-store.ts";

/** A readable copy: what the user said as quotes, the answers as they are, the tool calls as one line each. */
export function transcript(title: string, events: StoredSessionEvent[]) {
  const parts = ["# " + (title.replace(/\s+/g, " ").trim() || "Untitled")];
  for (const event of events) {
    if (event.type === "user") {
      const { text, trigger } = unstamp(event.content);
      const { text: said, goal } = unmarked(text);
      if (goal) parts.push(`_Goal round ${goal.round}/${goal.max}_`);
      else if (trigger?.kind === "checkin") parts.push("_Check-in_");
      else parts.push((trigger ? "_Scheduled task_\n\n" : "") + said.split("\n").map(line => "> " + line).join("\n"));
    } else if (event.type === "assistant") {
      if (event.message.content) parts.push(event.message.content);
      for (const { function: { name } } of event.message.tool_calls ?? []) parts.push("- `" + name + "`");
    } else if (event.type === "compaction") parts.push("_Earlier messages were summarized here_");
  }
  return parts.join("\n\n").replace(/(^|\n)(- `[\w-]+`)\n\n(?=- `)/g, "$1$2\n") + "\n";
}

/** Saves the session, its privacy log and a readable copy as a ZIP. All three hold masked text only. */
export async function exportSession(dataDir: string, id: string, title: string, to: string) {
  const events = readSession(dataDir, id);
  const work = mkdtempSync(join(tmpdir(), "my-agent-export-"));
  try {
    writeFileSync(join(work, "conversation.md"), transcript(title, events));
    const names = ["conversation.md"];
    // What each helper did, in the order they were sent out.
    for (const [at, branch] of branchStore(dataDir, id).list().entries()) {
      const name = "helper-" + (at + 1) + ".md";
      writeFileSync(join(work, name), transcript(branch.title, readSession(branchDir(dataDir, id), branch.id)));
      names.push(name);
    }
    for (const [folder, name] of [["sessions", "session.jsonl"], ["audit", "privacy.jsonl"]] as const) {
      const file = join(dataDir, folder, id + ".jsonl");
      if (!existsSync(file)) continue;
      copyFileSync(file, join(work, name));
      names.push(name);
    }
    await promisify(execFile)("/usr/bin/zip", ["-q", "-X", "export.zip", ...names], { cwd: work, env: {} });
    copyFileSync(join(work, "export.zip"), to);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
