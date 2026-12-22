import { PanelLeft } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { shortPath } from "../lib/format";
import { RichText } from "./Text";

interface TitleBarProps { title: string; workspace?: string; sidebarOpen: boolean; onToggle(): void }

export function TitleBar({ title, workspace, sidebarOpen, onToggle }: TitleBarProps) {
  const { t } = useI18n();
  const label = t(sidebarOpen ? "sidebarHide" : "sidebarShow");
  return (
    <header className="titlebar">
      <button type="button" className="btn btn--ghost btn--sm titlebar__toggle" aria-label={label} title={label} aria-expanded={sidebarOpen} onClick={onToggle}>
        <PanelLeft size={15} aria-hidden />
      </button>
      <div className="titlebar__title">
        <span className="titlebar__name"><RichText text={title} plain /></span>
        {workspace && <span className="titlebar__ws" title={workspace}>{shortPath(workspace)}</span>}
      </div>
    </header>
  );
}
