import { PanelLeft, PanelRight } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { RichText } from "./Text";

interface TitleBarProps { title?: string; sidebarOpen: boolean; privacyOpen: boolean; onSidebar(): void; onPrivacy(): void }

export function TitleBar({ title, sidebarOpen, privacyOpen, onSidebar, onPrivacy }: TitleBarProps) {
  const { t } = useI18n();
  return (
    <header className={sidebarOpen ? "topbar" : "topbar topbar--lights"}>
      {!sidebarOpen && (
        <button type="button" className="iconbtn" aria-label={t("sidebarShow")} title={t("sidebarShow")} onClick={onSidebar}><PanelLeft size={16} aria-hidden /></button>
      )}
      <div className="topbar__title">{title && <RichText text={title} plain />}</div>
      <button type="button" className="iconbtn" aria-label={t("privacyToggle")} title={t("privacyToggle")} aria-pressed={privacyOpen} onClick={onPrivacy}><PanelRight size={16} aria-hidden /></button>
    </header>
  );
}
