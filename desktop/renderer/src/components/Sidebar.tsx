import { EyeOff, NotebookPen, Plus, Settings2 } from "lucide-react";
import { useMemo } from "react";
import type { SessionSummary } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { formatRelative, shortPath } from "../lib/format";
import { RichText } from "./Text";

export type View = "chat" | "privacy" | "notebook" | "settings";

interface SidebarProps {
  sessions: SessionSummary[];
  currentId: string | null;
  view: View;
  onNew(): void;
  onOpen(id: string): void;
  onView(view: View): void;
}

export function Sidebar({ sessions, currentId, view, onNew, onOpen, onView }: SidebarProps) {
  const { t } = useI18n();
  const groups = useMemo(() => {
    const map = new Map<string, SessionSummary[]>();
    for (const session of sessions) map.set(session.workspace, [...(map.get(session.workspace) ?? []), session]);
    return [...map];
  }, [sessions]);

  return (
    <nav className="sidebar" aria-label={t("ariaSidebar")}>
      <div className="sidebar__top">
        <button type="button" className="btn newbtn" onClick={onNew}><Plus size={14} aria-hidden />{t("newSession")}</button>
      </div>
      <div className="sidebar__list">
        {groups.length === 0 && <p className="sidebar__empty">{t("sidebarEmpty")}</p>}
        {groups.map(([workspace, items]) => (
          <section key={workspace} className="group">
            <h2 className="group__name" title={workspace}>{shortPath(workspace)}</h2>
            {items.map((session) => (
              <button
                key={session.id}
                type="button"
                className="session"
                aria-current={session.id === currentId && view === "chat" ? "true" : undefined}
                onClick={() => onOpen(session.id)}
              >
                <span className="session__title"><RichText text={session.title || t("newSession")} plain /></span>
                <span className="session__time">{formatRelative(session.updatedAt, t)}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
      <div className="sidebar__foot">
        <button type="button" className="navitem" aria-current={view === "privacy" ? "page" : undefined} onClick={() => onView("privacy")}>
          <EyeOff size={15} aria-hidden />{t("privacyEntry")}
        </button>
        <button type="button" className="navitem" aria-current={view === "notebook" ? "page" : undefined} onClick={() => onView("notebook")}>
          <NotebookPen size={15} aria-hidden />{t("notebookEntry")}
        </button>
        <button type="button" className="navitem" aria-current={view === "settings" ? "page" : undefined} onClick={() => onView("settings")}>
          <Settings2 size={15} aria-hidden />{t("settingsEntry")}
        </button>
      </div>
    </nav>
  );
}
