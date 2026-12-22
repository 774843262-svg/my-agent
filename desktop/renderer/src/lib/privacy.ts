import type { HookPoint, RedactionAction, RedactionType, StoredEvent } from "../bridge/types";
import type { RedactionItem } from "../bridge/redact";
import { targetOf } from "./timeline";

export type Disposition = "masked" | "restored" | "intercepted" | "allowed" | "denied";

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
  denied: number;
  intercepted: number;
}

const ACTIONS: Record<RedactionAction, Disposition> = { masked: "masked", restored: "restored", blocked: "intercepted" };

// 自动放行的只读操作不是用户的决定，不列出来。
export function buildPrivacyRecords(events: StoredEvent[]): PrivacyRecord[] {
  const records: PrivacyRecord[] = [];
  const targets = new Map<string, string>();
  const add = (ts: string, record: Omit<PrivacyRecord, "key" | "ts">) => records.push({ key: ts + "-" + records.length, ts, ...record });

  for (const { ts, event } of events) {
    if (event.type === "redacted") {
      const disposition = ACTIONS[event.action ?? "masked"];
      const last = records.at(-1);
      // 同一步里的几种类型合成一行。
      if (last && last.items.length && last.at === event.at && last.disposition === disposition && Date.parse(ts) - Date.parse(last.ts) < 1000
        && !event.items.some((item) => last.items.some((other) => other.type === item.type))) last.items.push(...event.items);
      else add(ts, { at: event.at, items: [...event.items], disposition });
    } else if (event.type === "tool_started") targets.set(event.callId, targetOf(event.name, event.args));
    else if (event.type === "tool_decided" && event.decision !== "allow") {
      const disposition = event.decision === "deny" ? "intercepted" : event.decision === "user_denied" ? "denied" : "allowed";
      add(ts, { at: "tool_call", items: [], disposition, target: targets.get(event.callId) });
    }
  }
  return records.sort((x, y) => x.ts.localeCompare(y.ts));
}

export function summarizePrivacy(records: PrivacyRecord[]): PrivacySummary {
  const byType: Record<RedactionType, number> = { phone: 0, id_card: 0, bank_card: 0, email: 0, api_key: 0 };
  let total = 0;
  let allowed = 0;
  let denied = 0;
  let intercepted = 0;

  for (const record of records) {
    if (record.disposition === "masked") for (const item of record.items) {
      byType[item.type] += item.count;
      total += item.count;
    }
    if (record.disposition === "allowed") allowed += 1;
    else if (record.disposition === "denied") denied += 1;
    else if (record.disposition === "intercepted") intercepted += 1;
  }

  const kinds = Object.values(byType).filter((count) => count > 0).length;
  return { total, kinds, byType, allowed, denied, intercepted };
}
