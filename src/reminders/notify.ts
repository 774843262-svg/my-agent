import { execFile } from "node:child_process";
import { sanitize } from "../cli/sanitize.ts";
import { childEnv } from "../security/env-allowlist.ts";
import type { Notice } from "./scheduler.ts";

// The text travels as an argument, never as script source, so it cannot run AppleScript.
const script = ["on run argv", "display notification (item 1 of argv) with title (item 2 of argv) sound name \"Glass\"", "end run"];

export function systemNotice({ title, text }: Notice) {
  if (process.platform !== "darwin") return;
  const args = script.flatMap(line => ["-e", line]);
  // A failure is harmless: the terminal shows the reminder too.
  execFile("/usr/bin/osascript", [...args, "--", sanitize(text), sanitize("my-agent · " + title)], { env: childEnv(), timeout: 5000 }, () => {});
}
