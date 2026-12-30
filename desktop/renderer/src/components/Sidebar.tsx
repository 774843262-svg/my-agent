import { Blocks, ChevronDown, Clock, EyeOff, Folder, FolderOpen, PanelLeft, Search, Settings, SquarePen } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { SessionSummary } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { baseName, shortPath } from "../lib/format";
import { BuddyFace } from "./Buddy";
import { Avatar } from "./Logo";
import { SessionRow, type SessionActions } from "./SessionRow";

export type View = "chat" | "privacy" | "notebook" | "plugins" | "buddy";

interface SidebarProps {
  sessions: SessionSummary[];
  name: string | undefined;
  avatar: string | undefined;
  /** 小鲨鱼有没看过的消息。 */
  buddyName: string;
  unread: boolean;
  /** 每按一次快捷键加一，打开搜索框。 */
  searches: number;
  currentId: string | null;
  view: View;
  onHide(): void;
  onNew(): void;
  onNewIn(workspace: string): void;
  actions: SessionActions;
  onView(view: View): void;
  onSettings(): void;
}

export function Sidebar({ sessions, name, avatar, buddyName, unread, searches, currentId, view, onHide, onNew, onNewIn, actions, onView, onSettings }: SidebarProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState<string | undefined>(searches ? "" : undefined);
  useEffect(() => { if (searches) setQuery((old) => old ?? ""); }, [searches]);
  // 用户点过的文件夹按用户的来；没点过时只展开最近用的那个。
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const folders = useMemo(() => {
    const map = new Map<string, SessionSummary[]>();
    for (const session of sessions) if (!session.pinned) map.set(session.workspace, [...(map.get(session.workspace) ?? []), session]);
    return [...map].map(([path, items], index) => ({ path, items, open: toggled[path] ?? index === 0 }));
  }, [sessions, toggled]);

  const row = (session: SessionSummary) => (
    <SessionRow key={session.id} session={session} current={session.id === currentId && (view === "chat" || view === "privacy")} {...actions} />
  );
  const word = query?.trim().toLowerCase();
  const found = word ? sessions.filter((session) => (session.title + session.workspace).toLowerCase().includes(word)) : undefined;
  // 已经在展开的文件夹里显示的，不在下面重复。
  const shown = new Set(folders.filter((folder) => folder.open).map((folder) => folder.path));
  const recent = sessions.filter((session) => !session.pinned && !shown.has(session.workspace));
  const pinned = sessions.filter((session) => session.pinned);

  return (
    <nav className="sidebar" aria-label={t("ariaSidebar")}>
      <div className="topbar topbar--lights">
        <button type="button" className="iconbtn" aria-label={t("sidebarHide")} title={t("sidebarHide")} onClick={onHide}><PanelLeft size={16} aria-hidden /></button>
        <button type="button" className="iconbtn" aria-label={t("search")} title={t("search")} aria-pressed={query !== undefined} onClick={() => setQuery(query === undefined ? "" : undefined)}><Search size={16} aria-hidden /></button>
      </div>
      {query !== undefined && (
        <div className="sidebar__search">
          <input
            type="search"
            autoFocus
            aria-label={t("search")}
            placeholder={t("searchPlaceholder")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) setQuery(undefined); }}
          />
        </div>
      )}
      <div className="sidebar__nav">
        <button type="button" className="navitem" onClick={onNew}><SquarePen size={16} aria-hidden />{t("newSession")}</button>
        <button type="button" className="navitem navitem--buddy" aria-current={view === "buddy" ? "page" : undefined} onClick={() => onView("buddy")}><BuddyFace size={20} still /><span className="navitem__name">{buddyName}</span>{unread && <span className="dot"><span className="sr-only">{t("buddyUnread")}</span></span>}</button>
        <button type="button" className="navitem" aria-current={view === "plugins" ? "page" : undefined} onClick={() => onView("plugins")}><Blocks size={16} aria-hidden />{t("pluginsTitle")}</button>
        <button type="button" className="navitem" aria-current={view === "notebook" ? "page" : undefined} onClick={() => onView("notebook")}><Clock size={16} aria-hidden />{t("notebookEntry")}</button>
        <button type="button" className="navitem" aria-current={view === "privacy" ? "page" : undefined} onClick={() => onView("privacy")}><EyeOff size={16} aria-hidden />{t("privacyEntry")}</button>
      </div>
      <div className="sidebar__list">
        {sessions.length === 0 && <p className="sidebar__empty">{t("sidebarEmpty")}</p>}
        {found ? (found.length ? found.map(row) : <p className="sidebar__empty">{t("searchEmpty")}</p>) : (
          <>
            {pinned.length > 0 && <h2 className="sidebar__label">{t("sidebarPinned")}</h2>}
            {pinned.map(row)}
            {folders.length > 0 && <h2 className="sidebar__label">{t("sidebarProjects")}</h2>}
            {folders.map(({ path, items, open }) => {
              const Icon = open ? FolderOpen : Folder;
              return (
                <section key={path}>
                  <div className="folder">
                    <button type="button" className="folder__name" title={shortPath(path)} aria-expanded={open} onClick={() => setToggled({ ...toggled, [path]: !open })}>
                      <Icon size={16} aria-hidden /><span>{baseName(path)}</span><ChevronDown size={13} className="folder__chevron" aria-hidden />
                    </button>
                    <button type="button" className="folder__new" aria-label={t("newIn", baseName(path))} title={t("newIn", baseName(path))} onClick={() => onNewIn(path)}><SquarePen size={14} aria-hidden /></button>
                  </div>
                  {open && <div className="folder__items">{items.map(row)}</div>}
                </section>
              );
            })}
            {recent.length > 0 && <h2 className="sidebar__label">{t("sidebarRecent")}</h2>}
            {recent.map(row)}
          </>
        )}
      </div>
      <div className="sidebar__foot">
        <button type="button" className="sidebar__me" title={t("profileEdit")} onClick={onSettings}><Avatar src={avatar} size={22} /><span className="sidebar__name">{name || t("appName")}</span></button>
        <button type="button" className="iconbtn iconbtn--gear" aria-label={t("settingsEntry")} title={t("settingsEntry")} onClick={onSettings}><Settings size={16} aria-hidden /></button>
      </div>
    </nav>
  );
}
