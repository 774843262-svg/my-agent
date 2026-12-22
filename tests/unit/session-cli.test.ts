import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { sanitize } from "../../src/cli/sanitize.ts";
import { terminalApprover } from "../../src/security/approval.ts";
import { openSession } from "../../src/session/jsonl-store.ts";
import { temp } from "./temp.ts";

it("repairs a torn UTF-8 tail and pairs all interrupted calls exactly once", () => {
  const { path, workspaceRoot: root } = temp();
  const session = openSession(root, root, "m");
  const file = path("sessions/" + session.id + ".jsonl");
  expect(statSync(path("sessions")).mode & 0o777).toBe(0o700);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  session.append({ type: "user", content: "hello" });
  session.append({
    type: "assistant",
    message: {
      role: "assistant", content: null,
      tool_calls: ["one", "two"].map(id => ({ id, type: "function", function: { name: "test", arguments: "{}" } })),
    },
  });
  session.append({ type: "tool_call", id: "one", name: "test", decision: "allow", argsRewritten: false });
  appendFileSync(file, Buffer.from([123, 34, 0xe4]));
  const resume = () => openSession(root, root, "m", session.id);
  expect(() => openSession(root, "/other", "m", session.id)).toThrow(/工作区/);
  const restored = resume();
  expect(restored.history.slice(2)).toEqual(["one", "two"].map(tool_call_id =>
    ({ role: "tool", tool_call_id, content: "Interrupted" })));
  restored.append({ type: "user", content: "next" });
  expect(resume().history).toHaveLength(5);
  writeFileSync(file, readFileSync(file, "utf8").trimEnd());
  resume().append({ type: "assistant", message: { role: "assistant", content: "ok" } });
  expect(resume().history.at(-1)?.content).toBe("ok");
  appendFileSync(file, "broken\n{}\n");
  expect(resume).toThrow(/损坏/);
  for (const id of ["../x", session.id + "/foo", "", "/tmp/x"]) {
    expect(() => openSession(root, root, "m", id)).toThrow(/编号/);
  }
});

it("makes terminal controls visible in commands, paths and diffs", async () => {
  expect(sanitize("\x1b[2J\r\b\x9b\u202e\u2069\n\t")).toBe("\\x1b[2J\\x0d\\x08\\x9b\\u202e\\u2069\n\t");
  const prompts: string[] = [];
  const approver = terminalApprover(async prompt => {
    prompts.push(prompt);
    return "n avoid this";
  }, true);
  const { signal } = temp();
  const command = "echo " + "a".repeat(5000) + "\x1b[2J";
  expect(await approver.approve({ name: "shell", risk: "exec", args: { command } }, signal))
    .toEqual({ approved: false, reason: "avoid this" });
  expect(prompts[0]).toContain(sanitize(command));
  await approver.approve({
    name: "edit_file", risk: "write", args: { path: "x\r", old_string: "a\nb", new_string: "c\u202e" },
  }, signal);
  expect(prompts[1]).toContain("x\\x0d\n- a\n- b\n+ c\\u202e");
});

it("asks again after an unclear answer instead of deciding", async () => {
  const { signal } = temp();
  const decide = async (...answers: string[]) => {
    const ask = vi.fn(async () => answers.shift()!);
    const result = await terminalApprover(ask, true).approve({ name: "shell", risk: "exec", args: { command: "date" } }, signal);
    return [result, ask.mock.calls.length];
  };
  expect(await decide("/mcp", "y")).toEqual([{ approved: true }, 2]);
  expect(await decide("/mcp", "n 换个办法")).toEqual([{ approved: false, reason: "换个办法" }, 2]);
  expect(await decide("no")).toEqual([{ approved: false }, 1]);
  expect(await decide("")).toEqual([{ approved: false }, 1]);
  expect(await decide("1", "2", "3", "y")).toEqual([{ approved: false }, 3]);
});

it("only approves explicit yes on a TTY and cancels pending approval", async () => {
  const action = { name: "shell", risk: "exec", args: { command: "date" } } as const;
  const { controller, signal } = temp();
  for (const answer of ["y", "yes", "YES", "y no", "", "n", "okay"]) {
    const result = await terminalApprover(async () => answer, true).approve(action, signal);
    expect(result.approved).toBe(/^(y|yes)$/i.test(answer));
  }
  const ask = vi.fn(async () => "y");
  expect((await terminalApprover(ask, false).approve(action, signal)).approved).toBe(false);
  expect(ask).not.toHaveBeenCalled();
  const pending = terminalApprover(() => new Promise(() => {}), true).approve(action, signal);
  controller.abort();
  expect(await pending).toEqual({ approved: false });
});

it("starts with metadata, handles piped commands and resumes without contacting a model", () => {
  const { workspaceRoot: root } = temp();
  function cli(...args: string[]) {
    return spawnSync(process.execPath, ["src/main.ts", ...args], {
      input: "/help\n/exit\n", encoding: "utf8",
      env: { PATH: process.env.PATH, MY_AGENT_DATA_DIR: root, MY_AGENT_API_KEY: "unused", MY_AGENT_MODEL: "demo" },
    });
  }
  expect(cli("--version").stdout).toContain("0.1.0");
  expect(cli("--help").stdout).toContain("--workspace");
  const first = cli("--workspace", root);
  expect(first.status, first.stderr).toBe(0);
  expect(first.stdout).toContain(root);
  expect(first.stdout).toContain("模型：demo");
  expect(first.stdout).toContain("/exit");
  const id = first.stdout.match(/会话：(\S+)/)?.[1] ?? "";
  expect(cli("--workspace", root, "--resume", id).stdout).toContain("会话：" + id);
  expect(cli("--workspace", "/").status).toBe(1);
});

it("exits on idle SIGINT and cancels a running request before accepting another turn", async () => {
  const { workspaceRoot: root } = temp();
  const source = `
    import { repl } from "./src/cli/repl.ts";
    import { pipeline } from "./src/hooks/pipeline.ts";
    const root = process.argv[1];
    const client = {
      chat({ signal }) {
        console.log("REQUEST");
        return new Promise((_, reject) => signal.addEventListener("abort", () => reject(Error())));
      }
    };
    await repl({ client, history: [], hooks: pipeline(root), store: { append() {} }, registry: { specs: [] } }, root);
  `;
  for (const idle of [true, false]) {
    const child = spawn(process.execPath, ["--input-type=module", "-e", source, root]);
    const timer = setTimeout(() => child.kill("SIGKILL"), 3000);
    let output = "";
    let requests = 0;
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
      if (chunk.includes("REQUEST")) {
        requests++;
        child.kill("SIGINT");
      } else if (chunk.includes("已取消") && requests === 1) {
        if (idle) child.kill("SIGINT");
        else child.stdin.write("again\n");
      }
    });
    child.stdin.write("start\n");
    const [code] = await once(child, "exit");
    clearTimeout(timer);
    expect(code, output).toBe(0);
    expect(requests).toBe(idle ? 1 : 2);
    expect(output).toContain("已取消");
  }
}, 7500);

it("remembers only exact offline shell commands and timeouts and warns on every network request", async () => {
  const { signal } = temp();
  const prompts: string[] = [];
  const approver = terminalApprover(async p => { prompts.push(p); return "a"; }, true);
  const run = (command: string, timeout_sec = 120, network = false) =>
    approver.approve({ name: "shell", risk: "exec", args: { command, timeout_sec, network } }, signal);
  expect((await run("date")).approved).toBe(true);
  await run("date");
  expect(prompts).toHaveLength(1);
  await run("date ");
  await run("date", 1);
  expect(prompts).toHaveLength(3);
  expect(prompts[0]).toContain("y/n/a");
  for (let i = 0; i < 2; i++) {
    expect((await run("date", 120, true)).approved).toBe(false);
    expect(prompts.at(-3)).toContain("\n⚠ 需要联网\n");
    expect(prompts.at(-3)).not.toContain("y/n/a");
    expect(prompts.at(-1)).toContain("请输入 y 或 n >");
  }
  expect(prompts).toHaveLength(9);
  expect((await approver.approve({ name: "edit_file", risk: "write", args: {} },signal)).approved).toBe(false);
  expect(prompts.at(-1)).not.toContain("y/n/a");
});
