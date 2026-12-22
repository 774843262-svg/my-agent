import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

export function temp() {
  const workspaceRoot = realpathSync.native(mkdtempSync(join(tmpdir(), "my-agent-")));
  onTestFinished(() => rmSync(workspaceRoot, { recursive: true, force: true }));
  const controller = new AbortController();
  return {
    workspaceRoot, controller, signal: controller.signal,
    fileState: new Map<string, string>(), path: (name: string) => join(workspaceRoot, name),
  };
}
