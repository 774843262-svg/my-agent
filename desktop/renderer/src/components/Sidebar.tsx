import { Blocks, ChevronDown, Clock, EyeOff, Folder, FolderOpen, PanelLeft, Search, Settings, SquarePen } from "lucide-react";
import { useMemo, useState } from "react";
import type { SessionSummary } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { baseName, formatRelative, shortPath } from "../lib/format";
import { Logo } from "./Logo";
import { RichText } from "./Text";

export type View = "chat" | "privacy" | "notebook" | "plugins";

interface SidebarProps {
  sessions: SessionSummary[];
  currentId: string | null;
  view: View;
  onHide(): void;
  onNew(): void;
  onNewIn(workspace: string): void;
  onOpen(id: string): void;
  onView(view: View): void;
  onSettings(): void;
}

export function Sidebar({ sessions, currentId, view, onHide, onNew, onNewIn, onOpen, onView, onSettings }: SidebarProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState<string>();
  // 用户点过的文件夹按用户的来；没点过时只展开最近用的那个。
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const folders = useMemo(() => {
    const map = new Map<string, SessionSummary[]>();
    for (const session of sessions) map.set(session.workspace, [...(map.get(session.workspace) ?? []), session]);
    return [...map].map(([path, items], index) => ({ path, items, open: toggled[path] ?? index === 0 }));
  }, [sessions, toggled]);

  const row = (session: SessionSummary) => (
    <button
      key={session.id}
      type="button"
      className="session"
      title={`${shortPath(session.workspace)} · ${formatRelative(session.updatedAt, t)}`}
      aria-current={session.id === currentId && (view === "chat" || view === "privacy") ? "true" : undefined}
      onClick={() => onOpen(session.id)}
    >
      <span className="session__title"><RichText text={session.title || t("untitled")} plain /></span>
    </button>
  );
  const word = query?.trim().toLowerCase();
  const found = word ? sessions.filter((session) => (session.title + session.workspace).toLowerCase().includes(word)) : undefined;
  // 已经在展开的文件夹里显示的，不在下面重复。
  const shown = new Set(folders.filter((folder) => folder.open).map((folder) => folder.path));
  const recent = sessions.filter((session) => !shown.has(session.workspace));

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
        <button type="button" className="navitem" aria-current={view === "plugins" ? "page" : undefined} onClick={() => onView("plugins")}><Blocks size={16} aria-hidden />{t("pluginsTitle")}</button>
        <button type="button" className="navitem" aria-current={view === "notebook" ? "page" : undefined} onClick={() => onView("notebook")}><Clock size={16} aria-hidden />{t("notebookEntry")}</button>
        <button type="button" className="navitem" aria-current={view === "privacy" ? "page" : undefined} onClick={() => onView("privacy")}><EyeOff size={16} aria-hidden />{t("privacyEntry")}</button>
      </div>
      <div className="sidebar__list">
        {sessions.length === 0 && <p className="sidebar__empty">{t("sidebarEmpty")}</p>}
        {found ? (found.length ? found.map(row) : <p className="sidebar__empty">{t("searchEmpty")}</p>) : (
          <>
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
        <Logo size={28} />
        <span className="sidebar__name">{t("appName")}</span>
        <button type="button" className="iconbtn iconbtn--gear" aria-label={t("settingsEntry")} title={t("settingsEntry")} onClick={onSettings}><Settings size={17} aria-hidden /></button>
      </div>
    </nav>
  );
}
