import { z } from "zod";
import type { AgentBridge } from "../renderer/src/bridge/types.ts";
import { serverName } from "../../src/mcp/config.ts";
import { repeats } from "../../src/reminders/schedule.ts";
import { features } from "../../src/plugins/state.ts";
import { skillName } from "../../src/skills/store.ts";
import { patchSchema } from "./settings.ts";

type Method = Exclude<keyof AgentBridge, "subscribe" | "watch">;

const mark = z.string().regex(/^\[\[[a-z_]+:\d+:[a-fA-F0-9]{4}\]\]$/);
const id = z.string().regex(/^[0-9]{13}-[a-f0-9]{12}$/);
const call = z.string().min(1).max(200);
const pixels = z.int().nonnegative().max(20_000);
const task = z.int().positive();
const path = z.string().min(1).max(4096);

/** Everything the window can ask for. Arguments are checked here because the window is not trusted. */
export const calls: Record<Method, z.ZodType<unknown[]>> = {
  listSessions: z.tuple([]),
  loadSession: z.tuple([id]),
  createSession: z.tuple([path]),
  renameSession: z.tuple([id, z.string().trim().min(1).max(200)]),
  pinSession: z.tuple([id, z.boolean()]),
  deleteSession: z.tuple([id]),
  getContext: z.tuple([id, z.boolean().optional()]),
  compactSession: z.tuple([id]),
  setMode: z.tuple([id, z.union([
    z.strictObject({ plan: z.boolean() }), z.strictObject({ goal: z.enum(["pause", "resume", "clear"]) }), z.strictObject({ goal: z.literal("set"), text: z.string().trim().min(1).max(4000) }),
  ])]),
  loadBranch: z.tuple([id, id]),
  stopBranch: z.tuple([id, id]),
  runCode: z.tuple([id, z.enum(["python", "javascript", "bash"]), z.string().min(1).max(200_000)]),
  stopCode: z.tuple([id]),
  queueMessages: z.tuple([id, z.array(z.string().trim().min(1).max(400_000)).max(20), z.boolean()]),
  askSide: z.tuple([id, id.nullable(), z.string().trim().min(1).max(40_000)]),
  exportSession: z.tuple([id]),
  sendFeedback: z.tuple([z.string().trim().min(1).max(4000)]),
  showProject: z.tuple([id]),
  // The preload script turns the dropped files into these paths. The page itself cannot name one.
  attach: z.tuple([path, z.array(path).min(1).max(20).optional()]),
  pickWorkspace: z.tuple([]),
  send: z.tuple([id, z.string().min(1).max(400_000)]),
  cancel: z.tuple([id]),
  resolveApproval: z.tuple([id, call, z.boolean(), z.string().max(2000).optional(), z.boolean().optional()]),
  answerQuestion: z.tuple([id, call, z.string().max(20_000)]),
  undo: z.tuple([id]),
  listModels: z.tuple([]),
  getSettings: z.tuple([]),
  saveSettings: z.tuple([patchSchema]),
  pickAvatar: z.tuple([z.boolean().optional()]),
  saveApiKey: z.tuple([z.string().min(1).max(1000)]),
  changeDataDir: z.tuple([]),
  getNotebook: z.tuple([path.nullable()]),
  cancelReminder: z.tuple([z.int().positive()]),
  forget: z.tuple([path.nullable(), z.string().regex(/^[up]\d+$/)]),
  readPicture: z.tuple([id, path]),
  peekMasked: z.tuple([id, z.array(mark).max(500)]),
  revealMasked: z.tuple([id, mark]),
  trustOrigin: z.tuple([id, z.string().regex(/^(web|tool|file|command|app):/).max(600), z.boolean()]),
  improvePrompt: z.tuple([z.string().trim().min(1).max(20_000), id.nullable()]),
  openFile: z.tuple([id, path, z.boolean()]),
  getPlugins: z.tuple([]),
  setPlugin: z.union([
    z.tuple([z.literal("feature"), z.enum(features), z.boolean()]), z.tuple([z.literal("skill"), skillName, z.boolean()]), z.tuple([z.literal("server"), serverName, z.boolean()]),
  ]),
  testServer: z.tuple([serverName]),
  addServer: z.tuple([serverName, z.url({ protocol: /^https?$/ }).max(500)]),
  removeServer: z.tuple([serverName]),
  readSkill: z.tuple([skillName]),
  saveSkill: z.tuple([z.strictObject({ name: skillName, description: z.string().trim().min(1).max(1024), body: z.string().trim().min(1).max(200_000) }), z.boolean().optional()]),
  importSkill: z.tuple([]),
  removeSkill: z.tuple([skillName]),
  allowComputer: z.tuple([]),
  getBuddy: z.tuple([]),
  openBuddy: z.tuple([]),
  saveBuddyTask: z.tuple([z.strictObject({ id: task.optional(), title: z.string().trim().max(40).optional(), text: z.string().trim().min(1).max(4000), at: z.number().positive().max(8.64e15), repeat: z.enum(repeats).optional() })]),
  changeBuddyTask: z.tuple([task, z.enum(["run", "pause", "resume", "remove"])]),
  setBuddyCheckIn: z.tuple([z.boolean()]),
  seeBuddy: z.tuple([]),
  getBrowser: z.tuple([]),
  browse: z.tuple([z.string().min(1).max(4000)]),
  openTerminal: z.tuple([id, z.string().min(1).max(100_000).optional()]),
  restartTerminal: z.tuple([id]),
  closeTerminal: z.tuple([]),
  placeTerminal: z.tuple([z.strictObject({ x: pixels, y: pixels, width: pixels, height: pixels }).nullable()]),
  terminalSelection: z.tuple([]),
  placeBrowser: z.tuple([z.strictObject({ x: pixels, y: pixels, width: pixels, height: pixels }).nullable()]),
  clearBrowser: z.tuple([]),
};

export type Reply = { ok: true; value: unknown } | { ok: false; error: string };
