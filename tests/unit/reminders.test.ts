import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { runTurn } from "../../src/agent/loop.ts";
import type { Agent } from "../../src/agent/loop.ts";
import { pipeline } from "../../src/hooks/pipeline.ts";
import type { Action } from "../../src/hooks/pipeline.ts";
import { formatLocal, nextOccurrence, parseLocal } from "../../src/reminders/schedule.ts";
import { startReminders } from "../../src/reminders/scheduler.ts";
import { reminderStore } from "../../src/reminders/store.ts";
import { registry } from "../../src/tools/registry.ts";
import { reminderTools } from "../../src/tools/reminders.ts";
import { temp } from "./temp.ts";

const at = (value: string) => parseLocal(value)!;
const day = (ms: number) => formatLocal(ms).slice(0, 16);

it("accepts only real local times", () => {
  expect(day(at("2026-12-31T09:05"))).toBe("2026-12-31 09:05");
  for (const bad of ["2026-02-30T09:00", "2026-12-31", "2026-12-31T24:00", "tomorrow", "2026-12-31T09:00Z"]) {
    expect(parseLocal(bad), bad).toBeUndefined();
  }
});

it("computes repeats from the first time, across months, weekends and long gaps", () => {
  const monthly = at("2026-01-31T10:00");
  expect(day(nextOccurrence(monthly, "monthly", monthly))).toBe("2026-02-28 10:00");
  expect(day(nextOccurrence(monthly, "monthly", at("2026-02-28T10:00")))).toBe("2026-03-31 10:00");
  expect(day(nextOccurrence(at("2026-12-25T09:00"), "weekdays", at("2026-12-25T09:00")))).toBe("2026-12-28 09:00");
  expect(day(nextOccurrence(at("2026-12-22T09:00"), "weekly", at("2027-03-01T00:00")))).toBe("2027-03-02 09:00");
  expect(day(nextOccurrence(at("2020-01-01T08:00"), "daily", at("2026-12-22T08:00")))).toBe("2026-12-23 08:00");
  for (const repeat of ["daily", "weekdays", "weekly", "monthly"] as const) {
    let time = at("2024-01-31T09:00");
    for (let i = 0; i < 60; i++) {
      const next = nextOccurrence(at("2024-01-31T09:00"), repeat, time);
      expect(next).toBeGreaterThan(time);
      expect(nextOccurrence(at("2024-01-31T09:00"), repeat, next - 1)).toBe(next);
      time = next;
    }
  }
});

it("hands out each due reminder once, even to two processes, and collapses missed repeats", () => {
  const { workspaceRoot: dir } = temp();
  const a = reminderStore(dir);
  const b = reminderStore(dir);
  a.add("once", at("2026-12-22T09:00"));
  b.add("daily", at("2026-12-20T09:00"), "daily");
  a.add("later", at("2027-01-01T09:00"));
  const now = at("2026-12-22T12:00");
  expect(a.claim(now).map(d => d.reminder.text)).toEqual(["daily", "once"]);
  expect(b.claim(now)).toEqual([]);
  expect(b.list().map(r => [r.id, r.text, day(r.at)])).toEqual([[2, "daily", "2026-12-23 09:00"], [3, "later", "2027-01-01 09:00"]]);
  expect(existsSync(dir + "/reminders.json.lock")).toBe(false);
});

it("never overwrites a damaged file and reports the problem once", () => {
  vi.useFakeTimers();
  try {
    const { workspaceRoot: dir } = temp();
    writeFileSync(dir + "/reminders.json", "{broken");
    const store = reminderStore(dir);
    const fail = vi.fn();
    const stop = startReminders(store, () => {}, fail);
    vi.advanceTimersByTime(60_000);
    stop();
    expect(fail).toHaveBeenCalledTimes(1);
    expect(() => store.add("x", Date.now() + 1000)).toThrow(/损坏/);
    expect(readFileSync(dir + "/reminders.json", "utf8")).toBe("{broken");
  } finally {
    vi.useRealTimers();
  }
});

it("delivers on time, labels missed ones and notices reminders added elsewhere", () => {
  vi.useFakeTimers({ now: at("2026-12-22T09:00") });
  try {
    const { workspaceRoot: dir } = temp();
    const store = reminderStore(dir);
    store.add("missed", at("2026-12-22T08:00"));
    store.add("soon", Date.now() + 5000);
    const seen: string[] = [];
    const stop = startReminders(store, n => seen.push(n.title.slice(0, 2) + ":" + n.text), () => {});
    expect(seen).toEqual(["错过:missed"]);
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual(["错过:missed", "提醒:soon"]);
    reminderStore(dir).add("other process", Date.now() + 20_000);
    vi.advanceTimersByTime(20_000);
    expect(seen.at(-1)).toBe("提醒:other process");
    stop();
  } finally {
    vi.useRealTimers();
  }
});

it("stores the real value locally, shows it for approval and never sends it to the model", async () => {
  const ctx = temp();
  mkdirSync(ctx.path("data"));
  const store = reminderStore(ctx.path("data"));
  const phone = "138" + "12345678";
  const key = "sk-" + "a1B2".repeat(8);
  const requests: string[] = [];
  const actions: Action[] = [];
  const call = (id: string, name: string, args: object) => ({ id, type: "function" as const, function: { name, arguments: JSON.stringify(args) } });
  const agent: Agent = {
    hooks: pipeline(ctx.workspaceRoot), store: { append(e) { requests.push(JSON.stringify(e)); } }, history: [],
    registry: registry(reminderTools(store)),
    approver: { async approve(action) { actions.push(action); return { approved: true }; } },
    events: { reply() {}, tool() {}, length() {} },
    client: {
      async chat({ messages }) {
        requests.push(JSON.stringify(messages));
        const user = messages.find(m => m.role === "user")!.content!;
        const [mark] = /\[\[phone:[^\]]+\]\]/.exec(user)!;
        const [secret] = /\[\[api_key:[^\]]+\]\]/.exec(user)!;
        const calls = [
          call("1", "set_reminder", { text: "call " + mark, in_minutes: 10, repeat: "daily" }),
          call("2", "set_reminder", { text: "key " + secret, in_minutes: 10 }),
          call("3", "set_reminder", { text: "past", at: "2020-01-01T09:00" }),
          call("4", "list_reminders", {}),
          call("5", "cancel_reminder", { id: 1 }),
        ];
        const done = messages.some(m => m.role === "tool");
        return { message: { role: "assistant", content: done ? "ok" : null, ...(!done && { tool_calls: calls }) }, finishReason: done ? "stop" : "tool_calls" };
      },
    },
  };
  await runTurn(agent, `每天提醒我打 ${phone}，还有 ${key}`, ctx);
  const results = agent.history.filter(m => m.role === "tool").map(m => m.content);
  expect(results[0]).toMatch(/^Set #1 .* \(daily\): call \[\[phone:/);
  expect(results[1]).toContain("Secrets cannot be stored");
  expect(results[2]).toMatch(/has passed\. It is now \d{4}-/);
  expect(results[3]).toContain("[[phone:");
  expect(results[4]).toMatch(/^Cancelled #1/);
  // The past one is rejected before anyone is asked.
  expect(actions.map(a => a.name)).toEqual(["set_reminder", "cancel_reminder"]);
  expect(actions[0]!.preview).toContain("设置提醒：call " + phone);
  expect(actions[0]!.preview).toContain("每天");
  expect(actions[1]!.preview).toContain("取消提醒：call " + phone);
  expect(requests.join()).not.toContain(phone);
  expect(requests.join()).not.toContain(key);
});

it("refreshes the date in the first message at each turn", async () => {
  const ctx = temp();
  let today = "Date: Monday";
  const agent: Agent = {
    hooks: pipeline(ctx.workspaceRoot), store: { append() {} }, history: [{ role: "system", content: today }],
    system: () => [{ role: "system", content: today }], registry: registry([]),
    approver: { async approve() { return { approved: false }; } }, events: { reply() {}, tool() {}, length() {} },
    client: { async chat({ messages }) { return { message: { role: "assistant", content: messages[0]!.content }, finishReason: "stop" }; } },
  };
  await runTurn(agent, "hi", ctx);
  today = "Date: Tuesday";
  await runTurn(agent, "hi", ctx);
  expect(agent.history.at(-1)!.content).toBe("Date: Tuesday");
});
