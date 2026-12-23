import { Check, ChevronDown, Hand, ShieldCheck, ShieldOff, type LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { Access, AgentBridge, Settings } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";

const OPTIONS: readonly { access: Access; icon: LucideIcon; label: MessageKey; hint: MessageKey }[] = [
  { access: "ask", icon: Hand, label: "accessAsk", hint: "accessAskHint" },
  { access: "auto", icon: ShieldCheck, label: "accessAuto", hint: "accessAutoHint" },
  { access: "full", icon: ShieldOff, label: "accessFull", hint: "accessFullHint" },
];

interface AccessMenuProps { bridge: AgentBridge; settings: Settings; onSettings(settings: Settings): void }

/** 输入框里的权限按钮。内核每次执行前都会查当前的选择，所以切换立刻生效。 */
export function AccessMenu({ bridge, settings: { access }, onSettings }: AccessMenuProps) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const { icon: Current, label } = OPTIONS.find((option) => option.access === access) ?? OPTIONS[0]!;

  const pick = (next: Access) => {
    setFailed(false);
    if (next === access) { menu.current?.hidePopover(); return; }
    bridge.saveSettings({ access: next }).then((saved) => { onSettings(saved); menu.current?.hidePopover(); }, () => setFailed(true));
  };

  return (
    <>
      <button type="button" className={`menubtn accessbtn--${access}`} popoverTarget="access-menu" aria-label={t("accessButton", t(label))}>
        <Current size={15} aria-hidden /><span>{t(label)}</span><ChevronDown size={14} aria-hidden />
      </button>
      <div ref={menu} id="access-menu" popover="auto" role="dialog" aria-label={t("accessMenu")} className="modelmenu modelmenu--start modelmenu--access">
        <div className="modelmenu__label">{t("accessMenu")}</div>
        {OPTIONS.map(({ access: option, icon: Icon, label: name, hint }) => (
          <button key={option} type="button" className="accessitem" aria-pressed={option === access} aria-label={t(name)} aria-describedby={`access-${option}`} onClick={() => pick(option)}>
            <Icon size={16} aria-hidden />
            <span className="accessitem__text"><span>{t(name)}</span><span id={`access-${option}`} className="accessitem__hint">{t(hint)}</span></span>
            {option === access && <Check size={15} aria-hidden />}
          </button>
        ))}
        <p className="modelmenu__note" role={failed ? "alert" : undefined}>{t(failed ? "accessFailed" : "accessNote")}</p>
      </div>
    </>
  );
}
