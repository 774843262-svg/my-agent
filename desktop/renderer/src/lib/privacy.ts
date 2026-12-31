import type { HookPoint, RedactionAction, RedactionType, StoredEvent } from "../bridge/types";
import type { RedactionItem } from "../bridge/redact";
import { targetOf } from "./timeline";

export type Disposition = "masked" | "restored" | "intercepted" | "allowed" | "auto" | "denied";

export interface PrivacyRecord {
  key: string;
  ts: string;
  at: HookPoint;
  items: RedactionItem[];
  disposition: Disposition;
  target?: string;
}

export interface PrivacySummary {
  total: number;
  kinds: number;
  byType: Record<RedactionType, number>;
  allowed: number;
  auto: number;
  denied: number;
  intercepted: number;
}

const ACTIONS: Record<RedactionAction, Disposition> = { masked: "masked", restored: "restored", blocked: "intercepted" };

// 只读操作从来不用问，不列出来。
const QUIET = new Set(["read_file", "search", "list_files", "ask_user", "list_reminders"]);

export function buildPrivacyRecords(events: StoredEvent[]): PrivacyRecord[] {
  const records: PrivacyRecord[] = [];
  const targets = new Map<string, string>();
  const quiet = new Set<string>();
  const add = (ts: string, record: Omit<PrivacyRecord, "key" | "ts">) => records.push({ key: ts + "-" + records.length, ts, ...record });

  for (const { ts, event } of events) {
    if (event.type === "redacted") {
      const disposition = ACTIONS[event.action ?? "masked"];
      const last = records.at(-1);
      // 同一步里的几种类型合成一行。
      if (last && last.items.length && last.at === event.at && last.disposition === disposition && Date.parse(ts) - Date.parse(last.ts) < 1000
        && !event.items.some((item) => last.items.some((other) => other.type === item.type))) last.items.push(...event.items);
      else add(ts, { at: event.at, items: [...event.items], disposition });
    } else if (event.type === "tool_started") {
      targets.set(event.callId, targetOf(event.name, event.args));
      if (QUIET.has(event.name)) quiet.add(event.callId);
    } else if (event.type === "tool_decided" && !(event.decision === "allow" && quiet.has(event.callId))) {
      const disposition = event.decision === "deny" ? "intercepted" : event.decision === "user_denied" ? "denied" : event.decision === "allow" ? "auto" : "allowed";
      add(ts, { at: "tool_call", items: [], disposition, target: targets.get(event.callId) });
    }
  }
  return records.sort((x, y) => x.ts.localeCompare(y.ts));
}

export function summarizePrivacy(records: PrivacyRecord[]): PrivacySummary {
  const byType: Record<RedactionType, number> = { phone: 0, landline: 0, id_card: 0, passport: 0, travel_permit: 0, company_id: 0, bank_card: 0, fund_account: 0, card_auth: 0, otp: 0, email: 0, api_key: 0, name: 0 };
  let total = 0;
  let allowed = 0;
  let auto = 0;
  let denied = 0;
  let intercepted = 0;

  for (const record of records) {
    if (record.disposition === "masked") for (const item of record.items) {
      byType[item.type] += item.count;
      total += item.count;
    }
    if (record.disposition === "allowed") allowed += 1;
    else if (record.disposition === "auto") auto += 1;
    else if (record.disposition === "denied") denied += 1;
    else if (record.disposition === "intercepted") intercepted += 1;
  }

  const kinds = Object.values(byType).filter((count) => count > 0).length;
  return { total, kinds, byType, allowed, auto, denied, intercepted };
}
