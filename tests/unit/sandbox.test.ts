import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { sandbox } from "../../src/sandbox/seatbelt.ts";
import { shell } from "../../src/tools/shell.ts";
import { temp } from "./temp.ts";

function setup() {
  const ctx = temp();
  const root = ctx.path('项目 (a) "b" c\'d');
  mkdirSync(root);
  ctx.workspaceRoot = root;
  const run = (command: string, network = false) => shell.execute({ command, network, timeout_sec: 8 }, ctx);
  return { root, run, sibling: ctx.path("sibling") };
}

it("uses parameterized paths, private per-run temp and network-dependent proxy settings", () => {
  const { root } = setup();
  vi.stubEnv("HTTPS_PROXY", "http://localhost:2345");
  vi.stubEnv("PATH", process.env.HOME + ":" + process.env.PATH);
  try {
    const off = sandbox(root, "true", false);
    const on = sandbox(root, "true", true);
    try {
      expect(off.args[1]).not.toContain(root);
      expect(off.args).toContain("P0=" + root);
      expect(off.args[1]).not.toContain("allow network");
      expect(on.args[1]).toContain("allow network");
      expect(off.env.HTTPS_PROXY).toBeUndefined();
      expect(on.env.HTTPS_PROXY).toBeTruthy();
      expect(off.env.TEMP).toBe(off.env.TMPDIR);
      expect(off.env.TMP).not.toBe(on.env.TMP);
    } finally {
      off.cleanup();
      on.cleanup();
    }
    expect(existsSync(off.env.TMP!)).toBe(false);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("runs toolchains, writes locally and cleans up private temporary files", async () => {
  const { run, root } = setup();
  const result = await run(`set -e
node -p '1+1'
git --version
python3 -c 'print(42)'
printf ok > local
test "$(stat -f %Lp "$TMPDIR")" = 700
echo ok > "$TMP/file"
echo "$TEMP"`);
  expect(result.content).toMatch(/^Exit code 0\n2\ngit version .*\n42\n/);
  expect(existsSync(join(root,"local"))).toBe(true);
  expect(existsSync(result.content.trim().split("\n").at(-1)!)).toBe(false);
});

it("keeps ordinary Git and directory work usable", async () => {
  const { run, root } = setup();
  execFileSync("git", ["init", "-q", root]);
  const result = await run(`set -e
mkdir -p a/b; echo 1 > a/b/f; mv a c; git add c; git status --short
git -c user.name=t -c user.email=t@t commit -qm x; git log --format=%s; rm -rf c; ls`);
  expect(result.content).toMatch(/^Exit code 0\nA {2}c\/b\/f\nx\n?$/);
});

it("blocks protected files, aliases, parent moves, external reads and writes", async () => {
  const { run, root, sibling } = setup();
  mkdirSync(join(root,"nested/.git/hooks"), { recursive: true });
  for (const path of [".env", ".ENV.local", "nested/a.Pem", "nested/.git/config"]) writeFileSync(join(root,path), "hidden");
  writeFileSync(sibling, "hidden");
  symlinkSync(join(root,".env"), join(root,"alias"));
  symlinkSync(realpathSync(sibling), join(root,"outside"));
  expect((await run("echo ready")).content).toContain("ready");
  for (const command of [
    "cat ~/.zshrc", "cat .env", "cat .E*", "mv .env x", "cat nested/a.Pem", "mv nested/.git x", "rm -rf nested/.git", "ln .env x",
    "cat alias", "cat outside", "cat ../sibling", "echo bad > ../outside", "echo bad > .env",
    "echo bad > nested/.git/hooks/x", "echo bad > nested/.git/config", "echo bad > /dev/tty",
  ]) {
    const result = await run(command);
    expect(result.isError, command).toBe(true);
    expect(result.content).not.toContain("hidden");
  }
}, 30000);

it.each(["open .", "osascript -e 'return 1'", "security list-keychains", "pbpaste", "launchctl list",
  "curl --max-time 3 https://example.org"])("denies %s", async command => {
  const { run } = setup();
  const result = await run("echo ready; " + command);
  expect(result.content).toContain("ready");
  expect(result.isError).toBe(true);
}, 12000);

it("can read system certificates but not a workspace .pem", async () => {
  const { run } = setup();
  expect((await run("head -c 1 /etc/ssl/cert.pem >/dev/null")).isError).toBe(false);
});

it("denies loopback unless network is requested", async () => {
  const { run } = setup();
  const server = createServer(socket => socket.end());
  try {
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error();
    const cmd = "echo ok >/dev/tcp/127.0.0.1/" + addr.port;
    expect((await run(cmd)).isError).toBe(true);
    expect((await run(cmd,true)).content).toContain("Exit code 0");
  } finally {
    server.close();
  }
}, 20000);
