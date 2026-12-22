import { z } from "zod";
import type { AgentBridge } from "../renderer/src/bridge/types.ts";
import { patchSchema } from "./settings.ts";

type Method = Exclude<keyof AgentBridge, "subscribe">;

const id = z.string().regex(/^[0-9]{13}-[a-f0-9]{12}$/);
const call = z.string().min(1).max(200);
const path = z.string().min(1).max(4096);

/** Everything the window can ask for. Arguments are checked here because the window is not trusted. */
export const calls: Record<Method, z.ZodType<unknown[]>> = {
  listSessions: z.tuple([]),
  loadSession: z.tuple([id]),
  createSession: z.tuple([path]),
  pickWorkspace: z.tuple([]),
  send: z.tuple([id, z.string().min(1).max(400_000)]),
  cancel: z.tuple([id]),
  resolveApproval: z.tuple([id, call, z.boolean(), z.string().max(2000).optional(), z.boolean().optional()]),
  answerQuestion: z.tuple([id, call, z.string().max(20_000)]),
  undo: z.tuple([id]),
  listModels: z.tuple([]),
  getSettings: z.tuple([]),
  saveSettings: z.tuple([patchSchema]),
  saveApiKey: z.tuple([z.string().min(1).max(1000)]),
  changeDataDir: z.tuple([]),
  getNotebook: z.tuple([path.nullable()]),
  cancelReminder: z.tuple([z.int().positive()]),
  forget: z.tuple([path.nullable(), z.string().regex(/^[up]\d+$/)]),
};

export type Reply = { ok: true; value: unknown } | { ok: false; error: string };
