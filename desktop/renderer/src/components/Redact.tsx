import { Eye, EyeOff } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AgentBridge, RedactionType } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";

export const TYPE_NAMES: Record<RedactionType, MessageKey> = {
  phone: "typePhone", id_card: "typeIdCard", bank_card: "typeBankCard", email: "typeEmail", api_key: "typeApiKey", name: "typeName", landline: "typeLandline", passport: "typePassport",
  travel_permit: "typeTravelPermit", company_id: "typeCompanyId", fund_account: "typeFundAccount", card_auth: "typeCardAuth", otp: "typeOtp",
};
const DOTS = "••••••••";

/** 一个会话里遮住的内容。开头几个字一批一批地问，原文点了才取，也不留在这里。 */
function createMasks(bridge: Pick<AgentBridge, "peekMasked" | "revealMasked">, sessionId: string) {
  const heads = new Map<string, string | null>();
  const wanted = new Set<string>();
  const listeners = new Set<() => void>();
  const ask = () => {
    const tokens = [...wanted].slice(0, 500);
    for (const token of tokens) wanted.delete(token);
    bridge.peekMasked(sessionId, tokens).then((list) => {
      tokens.forEach((token, index) => heads.set(token, list[index] ?? null));
      for (const listener of listeners) listener();
    }, () => {});
    if (wanted.size) ask();
  };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** undefined 是还没问到。 */
    head: (token: string) => heads.get(token),
    want(token: string) {
      if (heads.has(token) || wanted.has(token)) return;
      if (!wanted.size) setTimeout(ask);
      wanted.add(token);
    },
    reveal: (token: string) => bridge.revealMasked(sessionId, token),
  };
}
const Masks = createContext<ReturnType<typeof createMasks> | undefined>(undefined);
export function MaskSource({ bridge, sessionId, children }: { bridge: AgentBridge; sessionId: string; children: ReactNode }) {
  const masks = useMemo(() => createMasks(bridge, sessionId), [bridge, sessionId]);
  return <Masks value={masks}>{children}</Masks>;
}

interface RedactProps { type: RedactionType; token: string; /** 放在按钮里时不能再点，只打点。 */ plain?: boolean | undefined }

/** 遮住的内容：露一点开头，后面打点，点小眼睛看原文，再点收起。 */
export function Redact({ type, token, plain }: RedactProps) {
  const { t } = useI18n();
  const masks = useContext(Masks);
  const [original, setOriginal] = useState<string>();
  const head = useSyncExternalStore(masks?.subscribe ?? idle, () => masks?.head(token));
  useEffect(() => masks?.want(token), [masks, token]);
  const name = t(TYPE_NAMES[type]);
  const dots = <><span className="sr-only">{name}</span>{head}{DOTS}</>;
  if (plain || !masks || typeof head !== "string") return <span className="mask" data-token={token} title={head === null ? t("maskGone", name) : name}>{dots}</span>;
  const label = t(original === undefined ? "maskShow" : "maskHide", name);
  const toggle = () => { if (original === undefined) masks.reveal(token).then((value) => setOriginal(value ?? undefined), () => {}); else setOriginal(undefined); };
  return (
    <span className="mask" data-token={token}>
      {original ?? dots}
      <button type="button" className="mask__eye" aria-label={label} title={label} aria-pressed={original !== undefined} onClick={toggle}>{original === undefined ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />}</button>
    </span>
  );
}
const idle = () => () => {};
