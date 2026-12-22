import { spawn } from "node:child_process";
import { rgPath } from "@vscode/ripgrep";
import { expect, it, vi } from "vitest";
import { search } from "../../src/tools/search.ts";
import { temp } from "./temp.ts";

vi.mock("node:child_process", { spy: true });

it("passes literal arguments to rg without a shell and honors cancellation", async () => {
  const ctx = temp();
  const pattern = "-e $(echo unwanted)";
  const pending = search.execute({ pattern, glob: "*.pem" }, ctx);
  ctx.controller.abort();
  expect(await pending).toEqual({ content: "Cancelled by user", isError: true });
  const [command, args, options] = vi.mocked(spawn).mock.calls[0] as unknown as [string, string[], object];
  expect(command).toBe(rgPath);
  expect(args).toContain("--no-config");
  expect(args.slice(-4)).toEqual(["-e", pattern, "--", ctx.workspaceRoot]);
  expect(args.indexOf("!*.pem")).toBeGreaterThan(args.indexOf("*.pem"));
  expect(options).not.toHaveProperty("shell");
});

it("survives cancellation when rg cannot start", async () => {
  const ctx = temp();
  const real = vi.mocked(spawn).getMockImplementation();
  vi.mocked(spawn).mockImplementationOnce(((_: string, args: string[], options: object) =>
    spawn("/nonexistent/rg", args, options)) as unknown as typeof spawn);
  const kill = vi.spyOn(process, "kill");
  const pending = search.execute({ pattern: "x" }, ctx);
  ctx.controller.abort();
  expect((await pending).isError).toBe(true);
  expect(kill).not.toHaveBeenCalled();
  if (real) vi.mocked(spawn).mockImplementation(real);
});
