import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import { shell } from "../../src/tools/shell.ts";
import { temp } from "./temp.ts";

it("uses a clean environment, no stdin and the workspace cwd", async () => {
  const ctx = temp();
  vi.stubEnv("MY_AGENT_API_KEY", "must-stay-private");
  try {
    const result = await shell.execute({ command: "pwd; printenv; cat; exit 7" }, ctx);
    expect(result.content).toContain("Exit code 7");
    expect(result.content).toContain(ctx.workspaceRoot);
    expect(result.content).not.toMatch(/MY_AGENT_API_KEY|must-stay-private/);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("captures head and tail including stderr", async () => {
  const result = await shell.execute({ command: "printf START; printf '%060000d' 1; printf END >&2" }, temp());
  expect(result.content).toMatch(/START[\s\S]*29288 bytes omitted[\s\S]*END/);
  expect(result.content.length).toBeLessThan(31000);
});

it("does not wait for inherited pipes", async () => {
  const ctx = temp();
  const result = await shell.execute({ command: "sleep 20 & echo $! > pid" }, ctx);
  expect(result.content).toContain("Exit code 0");
  await delay(150);
  expect(() => process.kill(Number(readFileSync(ctx.path("pid"))), 0)).toThrow();
}, 2500);

it("kills a TERM-resistant grandchild on timeout", async () => {
  const ctx = temp();
  const result = await shell.execute({
    command: "bash -c 'trap \"\" TERM; sleep 20 & echo $! > pid; wait' & wait", timeout_sec: 1,
  }, ctx);
  expect(result.content).toMatch(/Timed out\nSignal/);
  await delay(2200);
  expect(() => process.kill(Number(readFileSync(ctx.path("pid"))), 0)).toThrow();
}, 8000);

it("aborts a running command", async () => {
  const ctx = temp();
  const pending = shell.execute({ command: "sleep 20" }, ctx);
  ctx.controller.abort();
  expect((await pending).content).toMatch(/Cancelled/);
}, 3000);
