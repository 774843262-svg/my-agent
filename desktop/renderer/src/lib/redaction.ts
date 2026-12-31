import type { RedactionType } from "../bridge/types";

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "redact"; type: RedactionType; index: number; /** 原来的占位符，选中引用时要用。 */ token: string };

const PLACEHOLDER = /\[\[([a-z_]+):(\d+)(?::[^\]\s]+)?\]\]/g;
const KNOWN: readonly RedactionType[] = ["phone", "landline", "id_card", "passport", "travel_permit", "company_id", "bank_card", "fund_account", "card_auth", "otp", "email", "api_key", "name"];

function isKnown(value: string): value is RedactionType {
  return (KNOWN as readonly string[]).includes(value);
}

// 把 [[phone:1]] 或内核用的 [[phone:1:标记]] 切成片段，界面把占位符渲染成遮盖条。
export function splitPlaceholders(text: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(PLACEHOLDER)) {
    const start = match.index ?? 0;
    if (start > last) segments.push({ kind: "text", text: text.slice(last, start) });
    const type = match[1] ?? "";
    if (isKnown(type)) segments.push({ kind: "redact", type, index: Number(match[2]), token: match[0] });
    else segments.push({ kind: "text", text: match[0] });
    last = start + match[0].length;
  }
  if (last < text.length) segments.push({ kind: "text", text: text.slice(last) });
  return segments;
}
