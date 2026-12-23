import { Check, ChevronDown, Folder, FolderPlus, Search } from "lucide-react";
import { useRef, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { baseName, shortPath } from "../lib/format";

interface FolderMenuProps { workspace: string | null; folders: string[]; onChoose(path: string): void; onBrowse(): void }

/** 首页选文件夹：先列出用过的，要找别的才打开系统窗口。 */
export function FolderMenu({ workspace, folders, onChoose, onBrowse }: FolderMenuProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const word = query.trim().toLowerCase();
  const shown = folders.filter((path) => path.toLowerCase().includes(word));
  const close = () => menu.current?.hidePopover();

  return (
    <>
      <button
        type="button"
        className="menubtn menubtn--folder"
        popoverTarget="folder-menu"
        title={workspace ? shortPath(workspace) : undefined}
        aria-label={workspace ? t("folderButton", baseName(workspace)) : t("emptyPickWorkspace")}
      >
        <Folder size={15} aria-hidden /><span>{workspace ? baseName(workspace) : t("emptyPickWorkspace")}</span><ChevronDown size={14} aria-hidden />
      </button>
      <div ref={menu} id="folder-menu" popover="auto" role="dialog" aria-label={t("emptyPickWorkspace")} className="modelmenu modelmenu--start" onToggle={(event) => { if (event.newState === "open") search.current?.focus();
        else setQuery(""); }}>
        {folders.length > 0 && (
          <>
            <label className="menusearch">
              <Search size={14} aria-hidden />
              <input ref={search} type="search" aria-label={t("folderSearch")} placeholder={t("folderSearch")} value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <div className="modelmenu__label">{t("folderRecent")}</div>
            <div className="modelmenu__list">
              {shown.map((path) => (
                <button key={path} type="button" className="modelmenu__item" title={shortPath(path)} aria-pressed={path === workspace} onClick={() => { onChoose(path); close(); }}>
                  <Folder size={15} aria-hidden /><span>{baseName(path)}</span>{path === workspace && <Check size={15} aria-hidden />}
                </button>
              ))}
              {shown.length === 0 && <p className="modelmenu__note">{t("searchEmpty")}</p>}
            </div>
            <hr className="modelmenu__line" />
          </>
        )}
        <button type="button" className="modelmenu__item" onClick={() => { close(); onBrowse(); }}><FolderPlus size={15} aria-hidden /><span>{t("folderBrowse")}</span></button>
      </div>
    </>
  );
}
