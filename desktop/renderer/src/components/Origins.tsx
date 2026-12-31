import { AppWindow, FileText, Globe, Plug, Radar, SquareTerminal, type LucideIcon } from "lucide-react";
import type { AgentBridge, Concern, OutsideText } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { SafeText } from "./Text";

const KINDS: Record<OutsideText["kind"], [LucideIcon, MessageKey]> = {
  web: [Globe, "originWeb"], tool: [Plug, "originTool"], file: [FileText, "originFile"], command: [SquareTerminal, "originCommand"], app: [AppWindow, "originApp"],
};
const EFFECTS: Record<Concern["effect"], MessageKey> = { send: "concernSend", act: "concernAct", keep: "concernKeep" };

function Row({ origin }: { origin: OutsideText }) {
  const { t } = useI18n();
  const [Icon, label] = KINDS[origin.kind];
  return <><Icon size={14} aria-hidden /><span className="origin__name"><small>{t(label)}</small> <SafeText text={origin.name.replace(/^https?:\/\//, "")} />{origin.via && <em>{t("originVia", origin.via)}</em>}</span></>;
}

/** 审批卡片里的一段：为什么这一步要多看一眼。 */
export function ConcernNote({ concern }: { concern: Concern }) {
  const { t } = useI18n();
  return (
    <div className="concern" role="note">
      <p><Radar size={15} aria-hidden />{t(EFFECTS[concern.effect])}</p>
      <ul>{concern.origins.slice(0, 6).map((origin) => <li key={origin.kind + origin.name}><Row origin={origin} /></li>)}</ul>
      {concern.origins.length > 6 && <p className="concern__more">{t("originMore", concern.origins.length - 6)}</p>}
    </div>
  );
}

/** 输入框上面的“来源”：这个会话读过哪些外来的内容，信任哪些。 */
export function OriginsButton({ bridge, sessionId, origins }: { bridge: AgentBridge; sessionId: string; origins: OutsideText[] }) {
  const { t } = useI18n();
  if (!origins.length) return null;
  return (
    <>
      <button type="button" className="btn btn--sm originsbtn" popoverTarget="origins-menu"><Radar size={13} aria-hidden />{t("originCount", origins.length)}</button>
      <div id="origins-menu" popover="auto" role="dialog" aria-label={t("originTitle")} className="modelmenu originsmenu">
        <strong>{t("originTitle")}</strong>
        <p>{t("originLead")}</p>
        <ul>
          {origins.map((origin) => (
            <li key={origin.kind + origin.name}>
              <Row origin={origin} />
              <label className="originsmenu__trust"><input type="checkbox" checked={!!origin.trusted} aria-label={`${t("originTrust")} ${origin.name}`} onChange={(event) => { void bridge.trustOrigin(sessionId, origin.kind + ":" + origin.name, event.target.checked); }} />{t("originTrust")}</label>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
