import { Ellipsis, FolderOpen, PanelLeft, PencilLine, Pin, PinOff, SquarePen, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import type { SessionSummary } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { baseName, shortPath } from "../lib/format";
import type { SessionActions } from "./SessionRow";
import { RichText } from "./Text";

interface TitleBarProps {
  session: SessionSummary | undefined;
  actions: SessionActions;
  sidebarOpen: boolean;
  onSidebar(): void;
  onNewHere(workspace: string): void;
  onShowProject(id: string): void;
}

/** 会话上面的一条：标题和它的菜单在左，和项目有关的按钮在右。 */
export function TitleBar({ session, actions, sidebarOpen, onSidebar, onNewHere, onShowProject }: TitleBarProps) {
  const { t } = useI18n();
  const menu = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string>();
  const pick = (action: () => void) => () => { menu.current?.hidePopover(); action(); };
  const save = (value: string) => {
    setEditing(undefined);
    if (session && value.trim() && value.trim() !== session.title) actions.onRename(session.id, value.trim());
  };

  return (
    <header className={["topbar", !sidebarOpen && "topbar--lights", session && "topbar--titled"].filter(Boolean).join(" ")}>
      {!sidebarOpen && (
        <button type="button" className="iconbtn" aria-label={t("sidebarShow")} title={t("sidebarShow")} onClick={onSidebar}><PanelLeft size={16} aria-hidden /></button>
      )}
      {session && (
        <>
          {editing === session.id ? (
            <input
              className="topbar__edit"
              autoFocus
              aria-label={t("sessionRename")}
              maxLength={200}
              // 遮住的号码只有占位符，改名时让用户重新写。
              defaultValue={session.title.includes("[[") ? "" : session.title}
              onFocus={(event) => event.target.select()}
              onBlur={(event) => save(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === "Enter") save(event.currentTarget.value);
                else if (event.key === "Escape") setEditing(undefined);
              }}
            />
          ) : (
            <h1 className="topbar__title" onDoubleClick={() => setEditing(session.id)}><RichText text={session.title || t("untitled")} plain /></h1>
          )}
          <button type="button" className="iconbtn" popoverTarget="title-menu" aria-label={t("titleMore")} title={t("titleMore")}><Ellipsis size={16} aria-hidden /></button>
          <div ref={menu} id="title-menu" popover="auto" className="modelmenu modelmenu--session">
            <button type="button" className="modelmenu__item" onClick={pick(() => actions.onPin(session.id, !session.pinned))}>{session.pinned ? <PinOff size={15} aria-hidden /> : <Pin size={15} aria-hidden />}<span>{t(session.pinned ? "sessionUnpin" : "sessionPin")}</span></button>
            <button type="button" className="modelmenu__item" onClick={pick(() => setEditing(session.id))}><PencilLine size={15} aria-hidden /><span>{t("sessionRename")}</span></button>
            <button type="button" className="modelmenu__item modelmenu__item--bad" onClick={pick(() => actions.onDelete(session.id))}><Trash2 size={15} aria-hidden /><span>{t("sessionDelete")}</span></button>
          </div>
          <span className="topbar__space" />
          <button type="button" className="topbar__project" title={`${t("showProject")}\n${shortPath(session.workspace)}`} aria-label={t("showProject")} onClick={() => onShowProject(session.id)}><FolderOpen size={15} aria-hidden /><span>{baseName(session.workspace)}</span></button>
          <button type="button" className="iconbtn" aria-label={t("newHere")} title={t("newHere")} onClick={() => onNewHere(session.workspace)}><SquarePen size={16} aria-hidden /></button>
        </>
      )}
    </header>
  );
}
