import * as fs from "node:fs";
import { expect, it, vi } from "vitest";
import { atomicWrite } from "../../src/fs/atomic-write.ts";
import { temp } from "./temp.ts";

vi.mock("node:fs", { spy: true });

it("creates files exclusively on file systems without hard links", () => {
  const ctx = temp();
  const file = ctx.path("new.txt");
  vi.mocked(fs.linkSync).mockImplementation(() => {
    throw Object.assign(new Error("not supported"), { code: "ENOTSUP" });
  });
  atomicWrite(file, Buffer.from("ok"), undefined, () => {});
  expect(() => atomicWrite(file, Buffer.from("bad"), undefined, () => {})).toThrow(/EEXIST/);
  expect(fs.readFileSync(file, "utf8")).toBe("ok");
  expect(fs.readdirSync(ctx.workspaceRoot)).toEqual(["new.txt"]);
});
