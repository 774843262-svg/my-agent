import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { compact, contextUsage, COMPACT_AT } from "../../src/context/compact.ts";
import { persona, stamp, unstamp } from "../../src/buddy/prompt.ts";
import { buddyStore } from "../../src/buddy/store.ts";
import { taskTools } from "../../src/tools/tasks.ts";
import { branchDir, branches, branchStore } from "../../src/agent/branches.ts";
import type { Branch } from "../../src/agent/branches.ts";
import { goalRound, guardedRegistry, MAX_ROUNDS, modeStore, modeTools, planned, unmarked } from "../../src/agent/modes.ts";
import type { Modes } from "../../src/agent/modes.ts";
import { exportSession } from "../../src/session/export.ts";
import { runTurn } from "../../src/agent/loop.ts";
import type { Agent } from "../../src/agent/loop.ts";
import { undoHistory } from "../../src/agent/undo.ts";
import { auditLog, readMasks } from "../../src/audit/log.ts";
import type { AgentConfig } from "../../src/config.ts";
import { attach } from "../../src/fs/attach.ts";
import { snapshot } from "../../src/fs/file-state.ts";
import type { Edit } from "../../src/fs/undo.ts";
import { pipeline } from "../../src/hooks/pipeline.ts";
import type { Action, Hooks } from "../../src/hooks/pipeline.ts";
import { polish } from "../../src/agent/polish.ts";
import type { Kind } from "../../src/redact/detect.ts";
import { createOpenAICompatClient } from "../../src/llm/openai-compat.ts";
import type { LLMClient } from "../../src/llm/types.ts";
import { memoryStore } from "../../src/memory/store.ts";
import { token } from "../../src/redact/vault.ts";
import { reminderStore } from "../../src/reminders/store.ts";
import { rememberKey } from "../../src/security/approval.ts";
import type { Access } from "../../src/security/approval.ts";
import { originTracker } from "../../src/security/origins.ts";
import { guardedPath } from "../../src/security/workspace-guard.ts";
import { listSessions, readSession } from "../../src/session/jsonl-store.ts";
import { sessionLabels } from "../../src/session/labels.ts";
import { report, runSandboxed } from "../../src/sandbox/run.ts";
import { runCode } from "../../src/tools/run-code.ts";
import { openAgent, workspace } from "../../src/session/open-agent.ts";
import type { Browser } from "../../src/tools/browser.ts";
import type { RenderPicture } from "../../src/tools/draw.ts";
import type { RenderPdf } from "../../src/tools/documents.ts";
import type { AgentBridge, AgentEvent, ApprovalAction, ContextUsage, SessionSummary, StoredEvent } from "../renderer/src/bridge/types.ts";
import { converter, fromMask, history } from "./convert.ts";

const PARTIAL_MS = 40;
/** For code blocks the user runs. */
const RUN_SECONDS = 300;

type Request = { callId: string; event: AgentEvent; answer(value: { text: string; approved: boolean; remember: boolean } | undefined): void };

interface Live {
  id: string;
  root: string;
  title: string;
  updatedAt: number;
  events: StoredEvent[];
  partial: string;
  request?: Request | undefined;
  controller?: AbortController | undefined;
  send(text: string, controller: AbortController): Promise<boolean>;
  undo(): void;
  context(): ContextUsage;
  compact(): Promise<void>;
  helpers: ReturnType<typeof branches>;
  privacy: Hooks["privacy"];
  origins: Hooks["origins"];
  told: Map<string, () => StoredEvent[]>;
  /** Messages the user lined up while it was working. */
  queue: string[];
  setQueue(items: string[]): void;
  ask: ReturnType<typeof branches>["ask"];
  modes: Modes;
  setModes(modes: Modes): void;
  /** After a turn that was stopped, failed or cut off the goal waits for the user. */
  rest(): void;
  /** Continues toward the goal until it is settled, stopped or out of rounds. */
  pursue(): Promise<void>;
  /** The turn that is running is a round of the goal. */
  pursuing?: boolean;
  close(): Promise<void>;
}

export interface HostOptions {
  config(): AgentConfig;
  access?(): Access;
  emit(sessionId: string, event: StoredEvent): void;
  /** Called when the agent starts waiting for the user, or finishes. */
  attention?(kind: "approval" | "question" | "done", title: string, buddy: boolean): void;
  client?: LLMClient;
  /** What the user calls the friend. */
  buddyName?(): string;
  browser?: Browser;
  renderPdf?: RenderPdf;
  renderPicture?: RenderPicture;
  fetch?: typeof globalThis.fetch;
}

type Host = Pick<AgentBridge, "listSessions" | "loadSession" | "createSession" | "renameSession" | "pinSession" | "getContext" | "compactSession" | "setMode" | "loadBranch" | "stopBranch" | "askSide" | "queueMessages" | "runCode" | "stopCode" | "send" | "cancel" | "resolveApproval" | "answerQuestion" | "undo" | "improvePrompt" | "peekMasked" | "revealMasked" | "trustOrigin"
  | "getNotebook" | "cancelReminder" | "forget">;

export function titleFrom(text: string) {
  const units = text.replace(/^\[User undid[^\n]*\n/, "").replace(/\s+/g, " ").trim().match(new RegExp(token.source + "|.", "gu")) ?? [];
  return units.length > 24 ? units.slice(0, 24).join("") + "…" : units.join("");
}

/** The first characters, enough to tell two numbers apart. Nothing of a password or code. */
function head(token: string, value: string) {
  if (/^\[\[(api_key|card_auth|otp):/.test(token)) return "";
  return [...value].slice(0, value.length >= 7 ? 3 : 1).join("");
}

function describe({ name, args, risk, preview, remember, restored = false, concern, ...action }: Action, root: string): ApprovalAction {
  const canRemember = rememberKey({ name, args, risk, restored, ...action, ...(concern && { concern }), ...(remember && { remember }) }) !== undefined;
  const why = concern && { concern: { effect: concern.effect, origins: concern.origins } };
  if (name === "shell") return { kind: "shell", command: String(args.command), cwd: root, network: args.network === true, canRemember, ...why };
  if (name === "edit_file") {
    const oldText = String(args.old_string);
    let startLine = 1;
    try {
      const { text } = snapshot(guardedPath(root, String(args.path)));
      startLine = text.slice(0, Math.max(0, text.indexOf(oldText))).split("\n").length;
    } catch {
      // A new file starts at line 1.
    }
    return { kind: "edit", path: String(args.path), oldText, newText: String(args.new_string), startLine, ...why };
  }
  const external = risk === "external";
  return { kind: "tool", name, detail: preview ?? JSON.stringify(args, null, 2), external, sensitive: restored, canRemember, ...why };
}

export function createHost({ config, access, emit, attention, client, buddyName, browser, renderPdf, renderPicture, fetch }: HostOptions) {
  const live = new Map<string, Live>();
  const opening = new Map<string, Promise<Live>>();
  // The window may only open folders the user picked or used before.
  const allowed = new Set<string>();
  /** The friend's own folder, where it keeps the files it makes. */
  function buddyRoot() {
    const path = join(config().dataDir, "buddy");
    mkdirSync(path, { recursive: true, mode: 0o700 });
    return workspace(path);
  }

  const rested = (modes: Modes): Modes => modes.goal?.status === "active" ? { ...modes, goal: { ...modes.goal, status: "paused" } } : modes;

  async function open(root: string, resume?: string): Promise<Live> {
    // Read again for every turn, so a new model or key applies from the next message on.
    const buddy = root === buddyRoot();
    let settings = config();
    const past = resume ? history(readSession(settings.dataDir, resume), readMasks(settings.dataDir, resume)) : undefined;
    const events = past?.events ?? [];
    let id = resume ?? "";
    let begun = false;
    let callId = "";
    let asking: Promise<unknown> = Promise.resolve();
    let asked = 0;
    /** What the window has been told about each helper, for a view that opens later. */
    const told = new Map<string, () => StoredEvent[]>();
    const now = () => new Date().toISOString();
    const turnId = () => begun ? convert.turnId() : convert.nextTurnId();
    function push(stored: StoredEvent) {
      events.push(stored);
      if (id) emit(id, stored);
    }
    // The converter that read the file continues with the live turns, so turn numbers stay in step.
    const convert = past?.convert ?? converter(push);
    past?.redirect(push);
    const before = events.length;
    const answerable = client ?? { chat: request => createOpenAICompatClient(settings).chat(request) };
    const helpers = branches({
      dataDir: settings.dataDir, root, session: () => id, model: () => settings.model, client: answerable,
      hooks: () => opened.base.hooks, registry: () => opened.base.registry, notes: () => (opened.base.system?.() ?? []).slice(2),
      settings: () => ({ ...(agent.thinking && { thinking: agent.thinking }), ...(agent.contextTokens && { contextTokens: agent.contextTokens }) }),
      callId: () => callId,
      approver: branch => ({ approve: (action, signal) => approveFor(branch, action, signal) }),
      history: () => agent.history,
      system: () => opened.base.system?.() ?? [],
      watch(branch, resumed) {
        const push = (stored: StoredEvent) => {
          seen.push(stored);
          emit(branch.id, stored);
        };
        const past = resumed ? history(readSession(branchDir(settings.dataDir, id), branch.id), []) : undefined;
        const seen: StoredEvent[] = [...past?.events ?? []];
        const view = past?.convert ?? converter(push);
        past?.redirect(push);
        told.set(branch.id, () => text ? [...seen, { ts: now(), event: { type: "reply_partial", turnId: view.turnId(), content: text } }] : [...seen]);
        let text = "";
        let waiting: NodeJS.Timeout | undefined;
        const show = () => emit(branch.id, { ts: now(), event: { type: "reply_partial", turnId: view.turnId(), content: text } });
        const partial = (next: string) => {
          text = next;
          if (text) waiting ??= setTimeout(() => { waiting = undefined; if (text) show(); }, PARTIAL_MS);
          else { clearTimeout(waiting); waiting = undefined; }
        };
        return {
          append(event) {
            if (event.type === "assistant") partial("");
            if (event.type !== "prune" && event.type !== "compaction") view.add({ v: 1, ts: now(), ...event });
          },
          tool: call => view.start(call, now()),
          delta: next => partial(text + next),
          restart: () => { partial(""); show(); },
          changed(next) {
            if (next.status !== "running") {
              partial("");
              view.finish(now(), { status: next.status === "done" ? "done" : next.status === "stopped" ? "aborted" : "error" });
            }
            emit(id, { ts: now(), event: next.kind === "side" ? { type: "side", turnId: turnId(), branch: next } : { type: "branch", turnId: convert.turnId(), callId: next.callId, branch: next } });
          },
        };
      },
    });
    const opened = await openAgent({
      config: settings, root, resume, reminders: reminderStore(settings.dataDir),
      client: answerable, ...(!buddy && { delegate: helpers.tool }),
      model: () => settings.model, instructions: () => settings.instructions, guard: () => config().guard, onOrigins: () => { if (live.has(id)) emit(id, { ts: now(), event: { type: "origins", turnId: turnId(), items: opened.base.hooks.origins.list() } }); }, ...(access && { access }), ...(renderPdf && { renderPdf }), ...(renderPicture && { renderPicture }), ...(browser && { browser }), ...(buddy ? { persona: (model: string) => persona(model, buddyName?.()), extraTools: taskTools(buddyStore(settings.dataDir)) } : { extraTools: modeTools({
        modes: () => session.modes,
        settle: (status, note) => session.setModes({ ...session.modes, goal: { ...session.modes.goal!, status, note } }),
        leavePlan: () => session.setModes({ ...session.modes, plan: undefined }),
      }) }), ...(fetch && { fetch }),
      onAudit(event) {
        if ("type" in event) push(fromMask({ ts: new Date().toISOString(), ...event }, turnId()));
      },
    });
    id = opened.id;
    for (const stored of events.slice(before)) emit(id, stored);
    for (const { name, error } of opened.servers) {
      if (error) push({ ts: new Date().toISOString(), event: { type: "warning", turnId: convert.nextTurnId(), text: "MCP " + name + "：" + error } });
    }
    const { base } = opened;
    const remembered = new Set<string>();
    const fileState = new Map<string, string>();
    let timer: NodeJS.Timeout | undefined;

    function setPartial(text: string) {
      session.partial = text;
      if (!text) {
        clearTimeout(timer);
        timer = undefined;
      } else timer ??= setTimeout(() => {
        timer = undefined;
        if (session.partial) emit(id, { ts: now(), event: { type: "reply_partial", turnId: convert.turnId(), content: session.partial } });
      }, PARTIAL_MS);
    }
    function request(event: AgentEvent, signal: AbortSignal) {
      return new Promise<Parameters<Request["answer"]>[0]>(resolve => {
        const done: Request["answer"] = value => {
          signal.removeEventListener("abort", cancel);
          session.request = undefined;
          resolve(value);
        };
        const cancel = () => done(undefined);
        if (signal.aborted) return resolve(undefined);
        signal.addEventListener("abort", cancel, { once: true });
        session.request = { callId: "callId" in event ? event.callId : callId, event, answer: done };
        emit(id, { ts: now(), event });
        attention?.(event.type === "question_requested" ? "question" : "approval", session.title, buddy);
      });
    }
    async function consent(action: Action, event: AgentEvent, signal: AbortSignal) {
      const key = rememberKey(action);
      if (key && remembered.has(key)) return { approved: true };
      const answer = await request(event, signal);
      if (!answer) return { approved: false };
      if (answer.approved && answer.remember && key) remembered.add(key);
      return { approved: answer.approved, ...(answer.approved && answer.remember && action.concern && { trust: true }), ...(!answer.approved && answer.text && { reason: answer.text }) };
    }
    /** Helpers and side conversations run beside the main one, but the user answers one question at a time. */
    function queued<T>(ask: () => Promise<T>): Promise<T> {
      const mine = asking.then(ask);
      asking = mine.catch(() => {});
      return mine;
    }
    function approveFor(branch: Branch, action: Action, signal: AbortSignal) {
      return queued(async () => {
        const call = "b" + ++asked;
        const turn = turnId();
        const result = await consent(action, { type: "approval_requested", turnId: turn, callId: call, action: describe(action, root), branch: branch.title }, signal);
        // Takes the question off the screen. The real call is recorded in the helper's own log.
        emit(id, { ts: now(), event: { type: "tool_decided", turnId: turn, callId: call, decision: result.approved ? "user_approved" : "user_denied" } });
        return result;
      });
    }
    const agent: Agent = {
      ...base, undo: undoHistory(), registry: guardedRegistry(base.registry, () => !!session.modes.plan),
      store: {
        append(event) {
          base.store.append(event);
          if (event.type === "user") {
            begun = true;
            session.title ||= titleFrom(unmarked(unstamp(event.content).text).text);
          }
          if (event.type === "assistant") setPartial("");
          const stored = { v: 1 as const, ts: now(), ...event };
          if (stored.type !== "prune" && stored.type !== "compaction") convert.add(stored);
        },
      },
      approver: {
        async approve(action, signal) {
          return queued(() => consent(action, { type: "approval_requested", turnId: convert.turnId(), callId, action: describe(action, root) }, signal));
        },
      },
      events: {
        reply() {}, length() {},
        compacted: ({ before, after }) => push({ ts: now(), event: { type: "compacted", turnId: turnId(), before, after } }),
        reply_delta: text => setPartial(session.partial + text),
        restart: () => {
          setPartial("");
          emit(id, { ts: now(), event: { type: "reply_partial", turnId: convert.turnId(), content: "" } });
        },
        tool(call, result) {
          if (result) return;
          convert.start(call, now());
          callId = convert.callId(call.id);
        },
        async ask({ question, options, plan, pages }, signal) {
          return (await queued(() => request({ type: "question_requested", turnId: convert.turnId(), callId, question, ...(options && { options }), ...(plan && { plan }), ...(pages && { pages }) }, signal)))?.text;
        },
      },
    };
    const session: Live = {
      id, root, events, helpers, told, privacy: base.hooks.privacy, origins: base.hooks.origins, partial: "", updatedAt: Date.now(),
      title: titleFrom(events.flatMap(({ event }) => event.type === "user" && event.content ? [event.content] : [])[0] ?? ""),
      // After a restart nothing continues by itself: the user resumes the goal.
      modes: rested(modeStore(settings.dataDir).get(resume ?? "")),
      queue: [],
      ask(side, text, title) {
        // Settings may have changed since the last message. A running turn keeps the ones it began with.
        if (!session.controller) {
          settings = config();
          agent.thinking = settings.thinking;
          agent.contextTokens = settings.contextTokens;
        }
        return helpers.ask(side, text, title);
      },
      setQueue(items) {
        session.queue = items;
        emit(id, { ts: now(), event: { type: "queue", turnId: turnId(), items } });
      },
      setModes(modes) {
        session.modes = modes;
        modeStore(config().dataDir).set(id, modes);
        emit(id, { ts: now(), event: { type: "modes", turnId: turnId(), modes } });
      },
      rest() {
        const { goal } = session.modes;
        if (goal?.status === "active") session.setModes({ ...session.modes, goal: { ...goal, status: "paused" } });
      },
      async pursue() {
        for (;;) {
          const { goal } = session.modes;
          if (goal?.status !== "active" || session.controller) return;
          if (goal.round >= goal.max) return session.setModes({ ...session.modes, goal: { ...goal, status: "blocked", note: "自动推进的次数用完了" } });
          const round = goal.round + 1;
          session.setModes({ ...session.modes, goal: { ...goal, round } });
          session.pursuing = true;
          const done = await session.send(goalRound(goal, round), new AbortController()).finally(() => { session.pursuing = false; });
          if (!done) session.rest();
        }
      },
      async send(text, controller) {
        session.controller = controller;
        begun = false;
        settings = config();
        agent.thinking = settings.thinking;
        agent.contextTokens = settings.contextTokens;
        const edits: Edit[] = [];
        try {
          const outcome = await runTurn(agent, text, { workspaceRoot: root, fileState, signal: controller.signal, edits });
          const error = outcome.error ? [outcome.error, outcome.detail].filter(Boolean).join("：") : undefined;
          finish(outcome.status, outcome.tokens, error);
          return outcome.status === "done";
        } catch (error) {
          finish("error", 0, "内部错误：" + (error instanceof Error ? base.hooks.privacy.text(error.message) : "未知"));
          return false;
        } finally {
          setPartial("");
          session.controller = undefined;
          session.updatedAt = Date.now();
        }
        function finish(status: Extract<AgentEvent, { type: "turn_finished" }>["status"], tokens: number, error?: string) {
          const files = new Set(edits.map(e => e.path)).size;
          // A message the hooks refused was never stored, so there is no turn to close.
          if (!begun) push({ ts: now(), event: { type: "warning", turnId: convert.nextTurnId(), text: "这条消息没有发出：隐私检查或审计写入失败。" } });
          else convert.finish(now(), { status, tokens, ...(error && { error }), ...(files && { edits: files }) });
          if (status !== "aborted") attention?.("done", buddy ? events.flatMap(({ event }) => event.type === "reply" ? [event.content] : []).at(-1) ?? "" : session.title, buddy);
        }
      },
      undo() {
        const files = agent.undo!.revert(agent, { workspaceRoot: root, fileState });
        push({ ts: now(), event: { type: "undone", turnId: convert.turnId(), files } });
      },
      context() {
        agent.contextTokens = config().contextTokens;
        return contextUsage(agent);
      },
      async compact() {
        const controller = session.controller = new AbortController();
        try {
          settings = config();
          agent.contextTokens = settings.contextTokens;
          await compact(agent, controller.signal, true);
        } finally {
          session.controller = undefined;
        }
      },
      async close() {
        session.controller?.abort();
        await helpers.stopAll();
        await opened.close();
      },
    };
    live.set(id, session);
    return session;
  }

  const find = (id: string) => {
    const info = known().find(s => s.id === id);
    if (!info) throw Error("找不到这个会话");
    return info;
  };
  function known(): SessionSummary[] {
    const { dataDir } = config();
    const list = new Map(listSessions(dataDir).map(({ id, workspace: path, title, updatedAt }) =>
      [id, { id, workspace: path, title: titleFrom(unmarked(title).text), updatedAt: new Date(updatedAt).toISOString() }]));
    for (const { id, root, title, updatedAt } of live.values()) {
      list.set(id, { id, workspace: root, title, updatedAt: new Date(updatedAt).toISOString() });
    }
    const labels = sessionLabels(dataDir).all();
    for (const session of list.values()) {
      allowed.add(session.workspace);
      const { title, pinned } = labels[session.id] ?? {};
      Object.assign(session, { ...(title && { title }), ...(pinned && { pinned }) });
    }
    return [...list.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  function permit(path: string) {
    // What counts is where the path leads now. It may have been replaced by a link since it was picked.
    const root = workspace(path);
    if (!allowed.has(root)) known();
    if (!allowed.has(root)) throw Error("请先用“选择文件夹”选择这个文件夹");
    return root;
  }
  function resume(id: string) {
    const found = live.get(id);
    if (found) return Promise.resolve(found);
    let pending = opening.get(id);
    if (!pending) {
      const info = find(id);
      pending = open(permit(info.workspace), id).finally(() => opening.delete(id));
      opening.set(id, pending);
    }
    return pending;
  }
  let outdated = false;
  /** The friend's chat never ends, so changed plugins are picked up between two messages. */
  async function resumeBuddy(id: string) {
    const session = live.get(id);
    if (outdated && session && !session.controller && !opening.has(id)) {
      outdated = false;
      live.delete(id);
      // Not looked up in the list, which leaves out chats without a message.
      opening.set(id, session.close().then(() => open(session.root, id)).finally(() => opening.delete(id)));
    }
    return resume(id);
  }
  /** The helpers of a session. One that was cut off when the app quit is not running any more. */
  const branchesOf = (id: string) => branchStore(config().dataDir, id).list().map((branch): Branch =>
    branch.status === "running" && !live.get(id)?.helpers.active(branch.id) ? { ...branch, status: "stopped", doing: undefined } : branch);
  /** Puts the helpers of a stored session back at the calls that sent them out. */
  function branchEvents(list: Branch[], events: StoredEvent[]): StoredEvent[] {
    return list.flatMap((branch): StoredEvent[] => {
      if (branch.kind === "side") return [{ ts: new Date(branch.startedAt).toISOString(), event: { type: "side" as const, turnId: events.at(-1)?.event.turnId ?? "t1", branch } }];
      const call = events.find(({ event }) => event.type === "tool_started" && event.callId === branch.callId);
      return call ? [{ ts: new Date(branch.startedAt).toISOString(), event: { type: "branch" as const, turnId: call.event.turnId, callId: branch.callId, branch } }] : [];
    });
  }
  function memories(path: string | null) {
    // Without a project only the notes about the user matter.
    const store = memoryStore(config().dataDir, path ? permit(path) : "/");
    return { store, items: () => store.all().filter(m => path || m.scope === "user") };
  }

  /** Code blocks the user is running, by session. */
  const runs = new Map<string, AbortController>();
  /** Sends what was lined up, one after the other. Whatever is left after a stop or an error waits for the user. */
  async function drain(session: Live) {
    while (session.queue.length && !session.controller) {
      const [text, ...rest] = session.queue;
      session.setQueue(rest);
      if (!await session.send(session.modes.plan ? planned(text!) : text!, new AbortController())) return;
    }
  }
  const host: Host = {
    async listSessions() {
      const home = buddyRoot();
      return known().filter(session => session.workspace !== home);
    },
    async loadSession(id) {
      const session = live.get(id) ?? await opening.get(id);
      if (!session) {
        const { dataDir } = config();
        const stored = history(readSession(dataDir, id), readMasks(dataDir, id)).events;
        const modes = rested(modeStore(dataDir).get(id));
        const origins = originTracker();
        origins.replay(readSession(dataDir, id));
        if (origins.list().length) stored.push({ ts: new Date().toISOString(), event: { type: "origins", turnId: stored.at(-1)?.event.turnId ?? "t1", items: origins.list() } });
        stored.push(...branchEvents(branchesOf(id), stored));
        return modes.plan || modes.goal ? [...stored, { ts: new Date().toISOString(), event: { type: "modes", turnId: stored.at(-1)?.event.turnId ?? "t1", modes } }] : stored;
      }
      const ts = new Date().toISOString();
      const turnId = session.events.at(-1)?.event.turnId ?? "t1";
      return [...session.events, ...(session.modes.plan || session.modes.goal ? [{ ts, event: { type: "modes" as const, turnId, modes: session.modes } }] : []),
        ...branchEvents(branchesOf(id), session.events),
        ...(session.origins.list().length ? [{ ts, event: { type: "origins" as const, turnId, items: session.origins.list() } }] : []),
        ...(session.queue.length ? [{ ts, event: { type: "queue" as const, turnId, items: session.queue } }] : []),
        ...(session.partial ? [{ ts, event: { type: "reply_partial" as const, turnId, content: session.partial } }] : []),
        ...(session.request ? [{ ts, event: session.request.event }] : [])];
    },
    async createSession(path) {
      const { id, root, title, updatedAt } = await open(permit(path));
      return { id, workspace: root, title, updatedAt: new Date(updatedAt).toISOString() };
    },
    async renameSession(id, title) {
      sessionLabels(config().dataDir).set(find(id).id, { title: title.trim() });
    },
    async pinSession(id, pinned) {
      sessionLabels(config().dataDir).set(find(id).id, { pinned });
    },
    async getContext(id, detail) {
      const session = detail ? await resume(id) : live.get(id);
      if (session) return session.context();
      const { dataDir, contextTokens: max } = config();
      const last = readSession(dataDir, find(id).id).findLast(event => event.type === "compaction" || event.type === "assistant" && event.usage);
      const used = last?.type === "assistant" ? last.usage!.promptTokens + last.usage!.completionTokens : 0;
      return { max, used, compactAt: Math.floor(max * COMPACT_AT) };
    },
    async setMode(id, change) {
      const session = await resume(id);
      if (session.root === buddyRoot()) throw Error("小鲨鱼的聊天里没有目标和计划模式，换到普通任务里用");
      const { modes } = session;
      if ("plan" in change) return session.setModes({ ...modes, plan: change.plan || undefined });
      if (change.goal === "clear") session.setModes({ ...modes, goal: undefined });
      else if (change.goal === "set") {
        // An edited goal keeps going, a new one starts at round one.
        if (!session.title) {
          session.title = titleFrom(change.text);
          sessionLabels(config().dataDir).set(id, { title: session.title });
        }
        const old = modes.goal?.status === "active" || modes.goal?.status === "paused" ? modes.goal : undefined;
        session.setModes({ ...modes, goal: { text: change.text, status: "active", round: old?.round ?? 0, max: old?.max ?? MAX_ROUNDS } });
      } else if (!modes.goal || modes.goal.status === "done") throw Error("现在没有进行中的目标");
      else if (change.goal === "pause") session.setModes({ ...modes, goal: { ...modes.goal, status: "paused" } });
      else session.setModes({ ...modes, goal: { text: modes.goal.text, status: "active", round: modes.goal.round, max: modes.goal.round >= modes.goal.max ? modes.goal.max + MAX_ROUNDS : modes.goal.max } });
      if (change.goal === "pause" || change.goal === "clear") {
        if (session.pursuing) session.controller?.abort();
      } else if (!session.controller) await session.pursue();
    },
    async loadBranch(id, branch) {
      const { dataDir } = config();
      if (!branchStore(dataDir, find(id).id).list().some(item => item.id === branch)) throw Error("找不到这个分支");
      return live.get(id)?.told.get(branch)?.() ?? history(readSession(branchDir(dataDir, id), branch), []).events;
    },
    async stopBranch(id, branch) {
      live.get(id)?.helpers.stop(branch);
    },
    async runCode(id, language, code) {
      const root = permit(find(id).workspace);
      if (runs.has(id)) throw Error("上一段还在运行，先停止");
      const controller = new AbortController();
      runs.set(id, controller);
      const started = Date.now();
      try {
        const args = { workspaceRoot: root, fileState: new Map<string, string>(), signal: controller.signal };
        // The same sandbox the agent uses: this project only, no network.
        const { content, isError } = language === "bash"
          ? report(await runSandboxed({ root, command: code, timeout: RUN_SECONDS, signal: controller.signal, limit: 60 * 1024 }))
          : await runCode(join(config().dataDir, "python")).execute({ language, code, timeout_sec: RUN_SECONDS }, args);
        return { output: content.replace(/^Exit code 0\n?/, "").trimEnd(), ok: !isError, ms: Date.now() - started };
      } finally {
        runs.delete(id);
      }
    },
    async stopCode(id) {
      runs.get(id)?.abort();
    },
    async askSide(id, side, text) {
      const session = await resume(id);
      if (session.root === buddyRoot()) throw Error("小鲨鱼的聊天里没有支线对话");
      const question = text.split("\n").findLast(line => line.trim() && !line.startsWith(">")) ?? text;
      const { id: started, done } = session.ask(side ?? undefined, text, titleFrom(question).slice(0, 40));
      done.catch(() => {});
      return started;
    },
    async compactSession(id) {
      const session = await resume(id);
      if (session.controller) throw Error("等这一轮结束再压缩");
      await session.compact();
    },
    async send(id, text) {
      const buddy = id === buddyStore(config().dataDir).read().session;
      const session = await (buddy ? resumeBuddy(id) : resume(id));
      if (session.controller) throw Error("上一轮还没有结束");
      if (!text.trim()) return;
      if (buddy) buddyStore(config().dataDir).heard(Date.now());
      const done = await session.send(buddy ? stamp(text, Date.now()) : session.modes.plan ? planned(text) : text, new AbortController());
      if (buddy) return;
      // A message does not end the goal. Stopping its answer does pause it.
      if (!done) session.rest();
      else await drain(session);
      await session.pursue();
    },
    async queueMessages(id, items, start) {
      const session = await resume(id);
      if (session.root === buddyRoot()) throw Error("小鲨鱼的聊天里不能排队");
      session.setQueue(items);
      if (start && !session.controller) {
        await drain(session);
        await session.pursue();
      }
    },
    async cancel(id) {
      live.get(id)?.controller?.abort();
    },
    async resolveApproval(id, callId, approved, reason, remember = false) {
      const request = live.get(id)?.request;
      if (request?.callId !== callId || request.event.type !== "approval_requested") throw Error("这个审批已经失效");
      request.answer({ approved, text: reason ?? "", remember });
    },
    async answerQuestion(id, callId, answer) {
      const request = live.get(id)?.request;
      if (request?.callId !== callId || request.event.type !== "question_requested") throw Error("这个问题已经失效");
      request.answer({ approved: true, text: answer, remember: false });
    },
    async undo(id) {
      const session = live.get(id);
      if (!session || session.controller) throw Error("现在不能撤销");
      session.undo();
    },
    async improvePrompt(text, id) {
      const settings = config();
      const { record } = id ? pipeline(find(id).workspace, auditLog(settings.dataDir, id)).privacy : { record: () => {} };
      return polish(client ?? createOpenAICompatClient(settings), text, AbortSignal.timeout(60_000), counts => {
        for (const [type, count] of Object.entries(counts)) record({ point: "onUserInput", type: type as Kind, count, action: "masked" });
      }, settings.guard);
    },
    async peekMasked(id, tokens) {
      const privacy = live.get(id)?.privacy;
      return tokens.map(token => {
        const value = privacy?.original(token);
        return value === undefined ? null : head(token, value);
      });
    },
    async trustOrigin(id, key, on) {
      live.get(id)?.origins.trust([key], on);
    },
    async revealMasked(id, token) {
      return live.get(id)?.privacy.original(token) ?? null;
    },
    async getNotebook(path) {
      return {
        reminders: reminderStore(config().dataDir).list().map(({ id, text, at, repeat }) => ({ id, text, at, ...(repeat && { repeat }) })),
        memories: memories(path).items(),
      };
    },
    async cancelReminder(id) {
      reminderStore(config().dataDir).remove(id);
    },
    async forget(path, id) {
      memories(path).store.remove(id);
    },
  };
  async function openBuddy() {
    const root = buddyRoot();
    const store = buddyStore(config().dataDir);
    const id = store.read().session;
    allowed.add(root);
    if (id && (live.get(id) || known().some(session => session.id === id))) return id;
    // Two callers at once must not start two chats.
    const { id: created } = await (starting ??= open(root).finally(() => { starting = undefined; }));
    store.setSession(created);
    return created;
  }
  let starting: Promise<Live> | undefined;
  return {
    ...host,
    buddy: {
      async open(): Promise<SessionSummary> {
        const id = await openBuddy();
        return { id, workspace: buddyRoot(), title: "", updatedAt: new Date().toISOString() };
      },
      busy: () => !!live.get(buddyStore(config().dataDir).read().session ?? "")?.controller,
      /** Plugins, skills or connections changed. */
      refresh() {
        outdated = true;
      },
      /** For messages the user did not type. Returns undefined when it could not start. */
      async send(text: string) {
        const session = await resumeBuddy(await openBuddy());
        if (session.controller) return undefined;
        return session.send(text, new AbortController());
      },
    },
    allow: (path: string) => {
      const root = workspace(path);
      allowed.add(root);
      return root;
    },
    export: (id: string, to: string) => exportSession(config().dataDir, id, find(id).title, to),
    folder: (id: string) => permit(find(id).workspace),
    attach: (path: string, files: string[]) => attach(permit(path), files),
    /** Stops using a session and returns its files. */
    async release(id: string) {
      find(id);
      if (live.get(id)?.controller) throw Error("这个会话正在运行，先停止再删除");
      runs.get(id)?.abort();
      await opening.get(id)?.catch(() => {});
      await live.get(id)?.close();
      live.delete(id);
      const { dataDir } = config();
      sessionLabels(dataDir).set(id, undefined);
      modeStore(dataDir).set(id, undefined);
      return [join(dataDir, "sessions", id + ".jsonl"), join(dataDir, "audit", id + ".jsonl"), branchDir(dataDir, id)].filter(existsSync);
    },
    /** The real path of a file in the session's folder. */
    file(id: string, path: string) {
      const info = find(id);
      return guardedPath(permit(info.workspace), path);
    },
    async close() {
      for (const run of runs.values()) run.abort();
      await Promise.all([...live.values()].map(session => session.close()));
    },
  };
}
