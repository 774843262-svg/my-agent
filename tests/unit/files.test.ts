import { mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { expect, it } from "vitest";
import { atomicWrite } from "../../src/fs/atomic-write.ts";
import { workspace } from "../../src/session/open-agent.ts";
import { guardedPath } from "../../src/security/workspace-guard.ts";
import { editFile } from "../../src/tools/edit-file.ts";
import { readFile } from "../../src/tools/read-file.ts";
import { registry } from "../../src/tools/registry.ts";
import { search } from "../../src/tools/search.ts";
import { temp } from "./temp.ts";

it("rejects broad workspaces, traversal, aliases and protected components", () => {
  const { workspaceRoot: root, path } = temp();
  expect(workspace(root)).toBe(root);
  for (const dir of ["/", homedir(), dirname(homedir())]) expect(() => workspace(dir)).toThrow();
  symlinkSync(dirname(root), path("outside"));
  symlinkSync(path("missing"), path("dangling"));
  mkdirSync(path("a.KEY"));
  symlinkSync(path("a.KEY"), path("alias"));
  symlinkSync(root, path(".ENVlink"));
  for (const bad of [
    "../x", root + "2", "/etc/passwd", "outside/new/a", "dangling", "dangling/new",
    ".ENVlink/new", "alias/new", ".ENV.local", "dir/private.PEM/child", "a.KEY",
    "ID_rsa.pub", "id_ED25519.bak", ".Git/CONFIG/x",
  ]) expect(() => guardedPath(root, bad), bad).toThrow();
  expect(guardedPath(root, path("a/b"))).toBe(path("a/b"));
  expect(() => guardedPath(root, "x/.GIT/objects/new", true)).toThrow();
});

it("uses strict object schemas", () => {
  const tools = registry();
  expect(tools.specs).toHaveLength(6);
  for (const { function: { parameters } } of tools.specs) {
    expect(parameters).not.toHaveProperty("$schema");
    expect(parameters.additionalProperties).toBe(false);
  }
  expect(tools.get("shell")?.schema.safeParse({ command: "x", timeout_sec: 601 }).success).toBe(false);
});

it("bounds numbered reads and refuses binary, invalid UTF-8, directories and large files", async () => {
  const ctx = temp();
  const read = () => readFile.execute({ path: "x" }, ctx);
  for (const bytes of [Buffer.from([255]), Buffer.from([0]), Buffer.alloc(10 * 1024 * 1024 + 1, 65)]) {
    writeFileSync(ctx.path("x"), bytes);
    expect((await read()).isError).toBe(true);
  }
  expect((await readFile.execute({ path: "." }, ctx)).isError).toBe(true);
  writeFileSync(ctx.path("x"), "a\n".repeat(2001));
  expect((await read()).content).toContain("2000\ta\n[1 lines remaining]");
  writeFileSync(ctx.path("x"), "界".repeat(1000).concat("\n").repeat(100));
  expect(Buffer.byteLength((await read()).content)).toBeLessThanOrEqual(48 * 1024);
});

it("checks whole-file state, overlapping matches, literals, mode, BOM and CRLF", async () => {
  const ctx = temp();
  const file = ctx.path("x");
  const edit = (old_string: string, new_string = "$&\nend") =>
    editFile.execute({ path: "x", old_string, new_string }, ctx);
  writeFileSync(file, "\uFEFFfirst\r\naaa\r\n", { mode: 0o700 });
  symlinkSync(file, ctx.path("link"));
  expect((await edit("aaa")).isError).toBe(true);
  const read = await readFile.execute({ path: "link", offset: 2, limit: 1 }, ctx);
  expect(read.content).toBe("2\taaa\n");
  expect(ctx.fileState.get(file)).toMatch(/^[a-f0-9]{64}$/);
  expect((await edit("aa")).content).toMatch(/Multiple/);
  expect((await edit("absent")).content).toMatch(/not found/);
  expect((await edit("aaa", "aaa")).isError).toBe(true);
  expect((await edit("")).isError).toBe(true);
  expect((await edit("aaa")).isError).toBeFalsy();
  expect(readFileSync(file, "utf8")).toBe("\uFEFFfirst\r\n$&\r\nend\r\n");
  expect(statSync(file).mode & 0o777).toBe(0o700);
  expect((await edit("end", "last")).isError).toBeFalsy();
  writeFileSync(file, "external");
  expect((await edit("external")).content).toMatch(/changed/);
});

it("publishes exclusively and cleans up on final verification failure", async () => {
  const ctx = temp();
  const create = (path: string) => editFile.execute({ path, old_string: "", new_string: "ok" }, ctx);
  expect((await create("../outside")).isError).toBe(true);
  expect((await create("nested/file")).isError).toBeFalsy();
  const file = ctx.path("nested/file");
  expect(() => atomicWrite(file, Buffer.from("bad"), undefined, () => {})).toThrow();
  expect(() => atomicWrite(file, Buffer.from("bad"), 0o600, () => { throw Error("changed"); })).toThrow();
  expect(readFileSync(file, "utf8")).toBe("ok");
  expect(readdirSync(ctx.path("nested"))).toEqual(["file"]);
  expect(statSync(file).mode & 0o777).toBe(0o666 & ~process.umask());
});

it("keeps sensitive exclusions after user globs and bounds search output", async () => {
  const ctx = temp();
  for (const name of ["secret.pem", "upper.PEM", ".ENV", "id_ed25519.pub"]) {
    writeFileSync(ctx.path(name), "needle secret");
  }
  mkdirSync(ctx.path("dir.key"));
  writeFileSync(ctx.path("dir.key/a.js"), "needle secret");
  for (const glob of ["*.pem", "*", "*.js"]) {
    expect((await search.execute({ pattern: "needle", glob }, ctx)).content).toBe("No matches");
  }
  writeFileSync(ctx.path("safe"), ("-needle" + "a".repeat(5000) + "\n").repeat(210));
  const result = await search.execute({ pattern: "-needle" }, ctx);
  expect(result.content.split("\n")).toHaveLength(201);
  expect(result.content).toContain("210 total matches");
  expect(result.content.length).toBeLessThan(410000);
  expect((await search.execute({ pattern: "[" }, ctx)).isError).toBe(true);
  ctx.controller.abort();
  expect((await search.execute({ pattern: "." }, ctx)).isError).toBe(true);
});

it("applies exclusions even inside metadata and honors ignore rules by default", async () => {
  const ctx = temp();
  mkdirSync(ctx.path(".git"));
  writeFileSync(ctx.path(".git/config"), "needle");
  writeFileSync(ctx.path(".gitignore"), "ignored.js\n");
  writeFileSync(ctx.path("ignored.js"), "needle");
  for (const query of [{}, { path: ".git", glob: "*" }, { glob: "**/config" }]) {
    const result = await search.execute({ pattern: "needle", ...query }, ctx);
    expect(result.content).toBe("No matches");
  }
});
