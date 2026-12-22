import { PanelLeft } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { RichText } from "./Text";

interface TitleBarProps { title?: string; sidebarOpen: boolean; onSidebar(): void }

export function TitleBar({ title, sidebarOpen, onSidebar }: TitleBarProps) {
  const { t } = useI18n();
  return (
    <header className={sidebarOpen ? "topbar" : "topbar topbar--lights"}>
      {!sidebarOpen && (
        <button type="button" className="iconbtn" aria-label={t("sidebarShow")} title={t("sidebarShow")} onClick={onSidebar}><PanelLeft size={16} aria-hidden /></button>
      )}
      <div className="topbar__title">{title && <RichText text={title} plain />}</div>
    </header>
  );
}
