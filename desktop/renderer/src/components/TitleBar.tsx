import { ArrowLeft, Ellipsis, FolderOpen, PanelLeft, PencilLine, Pin, PinOff, SquareTerminal, Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { SessionSummary } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { shortPath } from "../lib/format";
import type { SessionActions } from "./SessionRow";
import { RichText } from "./Text";

interface TitleBarProps {
  session: SessionSummary | undefined;
  actions: SessionActions;
  /** 右边和当前页面无关的按钮。 */
  tail: ReactNode;
  sidebarOpen: boolean;
  onSidebar(): void;
  onShowProject(id: string): Promise<void>;
  /** 终端开着没有。 */
  terminal: boolean;
  onTerminal(id: string): void;
  /** 插件、提醒这些整页才有：回到对话。 */
  onBack?: (() => void) | undefined;
}

/** 会话上面的一条：标题和它的菜单在左，打开项目文件夹在右。 */
export function TitleBar({ session, actions, tail, sidebarOpen, onSidebar, onShowProject, terminal, onTerminal, onBack }: TitleBarProps) {
  const { t } = useI18n();
  const menu = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string>();
  /** 文件夹打不开的那个会话。 */
  const [gone, setGone] = useState<string>();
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
      {onBack && <button type="button" className="topbar__project topbar__back" onClick={onBack}><ArrowLeft size={15} aria-hidden /><span>{t("pageBack")}</span></button>}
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
          {gone === session.id && <span className="topbar__gone" role="alert">{t("projectGone")}</span>}
          <button type="button" className="topbar__project" title={shortPath(session.workspace)} onClick={() => { setGone(undefined); onShowProject(session.id).catch(() => setGone(session.id)); }}><FolderOpen size={15} aria-hidden /><span>{t("showProject")}</span></button>
          <button type="button" className="topbar__project" aria-pressed={terminal} onClick={() => onTerminal(session.id)}><SquareTerminal size={15} aria-hidden /><span>{t("terminal")}</span></button>
        </>
      )}
      {!session && <span className="topbar__space" />}
      {tail}
    </header>
  );
}
