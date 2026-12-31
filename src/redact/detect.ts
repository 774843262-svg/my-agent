import { detect as scan } from "./core/detect.ts";
import { decide } from "./core/policy.ts";
import type { Entity, ExemptableType } from "./core/types.ts";
import { DEFAULT_GUARD } from "./guard.ts";
import type { Guard } from "./guard.ts";
import { names as finder } from "./names.ts";

export const kinds = ["phone", "landline", "id_card", "passport", "travel_permit", "company_id", "bank_card", "fund_account", "card_auth", "otp", "email", "api_key", "name"] as const;
export type Kind = typeof kinds[number];
export interface Span { start: number; end: number; type: Kind }
/** Never handed to a tool that sends or stores them. */
export const secretKinds: ReadonlySet<Kind> = new Set<Kind>(["api_key", "card_auth"]);

const names: Partial<Record<Entity["type"], Kind>> = {
  PHONE: "phone", LANDLINE: "landline", ID_CARD: "id_card", PASSPORT: "passport", TRAVEL_PERMIT: "travel_permit", USCC: "company_id",
  BANK_CARD: "bank_card", FUND_ACCOUNT: "fund_account", CARD_AUTH: "card_auth", OTP: "otp", EMAIL: "email", SECRET: "api_key", NAME: "name",
};
const typeOf = Object.fromEntries(Object.entries(names).map(([type, kind]) => [kind, type])) as Record<Kind, Entity["type"]>;
const placeholder = /\[\[[a-z_]+:\d+:[a-fA-F0-9]{4}\]\]/g;

/**
 * What must not reach the model. The rules come from dsh-plugin-pii-guard and live unchanged in `core`.
 * `field` is the name of the JSON field that holds the text, which the rules read like a label before it.
 * Names are only found in texts that the name finder has read before.
 */
export function detect(text: string, field = "", guard: Guard = DEFAULT_GUARD): Span[] {
  if (!guard.on || !guard.rules && !guard.names) return [];
  const label = field && field + ": ";
  const taken = text.includes("[[") ? [...text.matchAll(placeholder)].map(match => [match.index, match.index + match[0].length] as const) : [];
  const found = guard.names ? finder.get(text).map(({ start, end, score }) => ({ start: start + label.length, end: end + label.length, score })) : [];
  const exempt = new Set(guard.skip.map(kind => typeOf[kind] as ExemptableType));
  return scan(label + text, { exempt, ner: { get: () => found, threshold: 0.8 } }).flatMap(entity => {
    const type = names[entity.type];
    const start = entity.start - label.length, end = entity.end - label.length;
    if (!type || !guard.rules && type !== "name" || start < 0 || decide(entity, "model-input") !== "mask" || taken.some(([from, to]) => start < to && end > from)) return [];
    return [{ start, end, type }];
  }).sort((a, b) => a.start - b.start);
}
