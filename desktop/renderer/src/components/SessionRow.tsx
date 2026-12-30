import { Ellipsis, PencilLine, Pin, PinOff, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import type { SessionSummary } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { formatRelative, shortPath } from "../lib/format";
import { RichText } from "./Text";

export interface SessionActions {
  onOpen(id: string): void;
  onRename(id: string, title: string): void;
  onPin(id: string, pinned: boolean): void;
  onDelete(id: string): void;
}

/** 左栏里的一个会话。悬停时出现“更多”，可以改名、置顶、删除。 */
export function SessionRow({ session, current, onOpen, onRename, onPin, onDelete }: SessionActions & { session: SessionSummary; current: boolean }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const { id, title, workspace, pinned = false } = session;
  const menuId = "session-" + id;
  const pick = (action: () => void) => () => { menu.current?.hidePopover(); action(); };

  if (editing) {
    const save = (value: string) => {
      setEditing(false);
      if (value.trim() && value.trim() !== title) onRename(id, value.trim());
    };
    return (
      <input
        className="session session__edit"
        autoFocus
        aria-label={t("sessionRename")}
        maxLength={200}
        // 遮住的号码只有占位符，改名时让用户重新写。
        defaultValue={title.includes("[[") ? "" : title}
        onFocus={(event) => event.target.select()}
        onBlur={(event) => save(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Enter") save(event.currentTarget.value);
          else if (event.key === "Escape") setEditing(false);
        }}
      />
    );
  }
  return (
    <div className="sessionrow">
      <button type="button" className="session" title={`${shortPath(workspace)} · ${formatRelative(session.updatedAt, t)}`} aria-current={current ? "true" : undefined} onClick={() => onOpen(id)} onDoubleClick={() => setEditing(true)}>
        <span className="session__title"><RichText text={title || t("untitled")} plain /></span>
      </button>
      <button type="button" className="sessionrow__more" popoverTarget={menuId} aria-label={t("sessionMore")} title={t("sessionMore")}><Ellipsis size={15} aria-hidden /></button>
      <div ref={menu} id={menuId} popover="auto" className="modelmenu modelmenu--session">
        <button type="button" className="modelmenu__item" onClick={pick(() => onPin(id, !pinned))}>{pinned ? <PinOff size={15} aria-hidden /> : <Pin size={15} aria-hidden />}<span>{t(pinned ? "sessionUnpin" : "sessionPin")}</span></button>
        <button type="button" className="modelmenu__item" onClick={pick(() => setEditing(true))}><PencilLine size={15} aria-hidden /><span>{t("sessionRename")}</span></button>
        <button type="button" className="modelmenu__item modelmenu__item--bad" onClick={pick(() => onDelete(id))}><Trash2 size={15} aria-hidden /><span>{t("sessionDelete")}</span></button>
      </div>
    </div>
  );
}
