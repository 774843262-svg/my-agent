import { Download, FolderOpen, ImageOff, X } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import type { ToolCall } from "../lib/timeline";
import { FileOpener } from "./ToolCall";

/** 读一张画好的图，返回能直接显示的地址。 */
export const PictureReader = createContext<(path: string) => Promise<string>>(() => Promise.reject(new Error()));

/** 画好的图直接显示在对话里，点一下放大。 */
export function Picture({ call }: { call: ToolCall }) {
  const { t } = useI18n();
  const read = useContext(PictureReader);
  const open = useContext(FileOpener);
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState<string>();
  const [missing, setMissing] = useState(false);
  // 名字以真正存下的为准。
  const path = call.name === "draw" && call.finished && !call.finished.isError ? /^Saved (.+\.png) \(/m.exec(call.finished.content)?.[1] : undefined;
  useEffect(() => {
    if (!path) return;
    let current = true;
    read(path).then((url) => { if (current) setSource(url); }, () => { if (current) setMissing(true); });
    return () => { current = false; };
  }, [path, read]);
  if (!path) return null;
  const name = path.split("/").at(-1)!;
  return (
    <figure className="picture">
      {source ? <button type="button" className="picture__open" aria-label={t("pictureZoom", name)} title={t("pictureZoom", name)} onClick={() => dialog.current?.showModal()}><img src={source} alt={name} /></button>
        : <div className="picture__blank">{missing && <><ImageOff size={18} aria-hidden />{t("pictureMissing")}</>}</div>}
      <figcaption>
        <span>{name}</span>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => open?.(path.replace(/png$/, "svg"), true)}><Download size={13} aria-hidden />{t("pictureSvg")}</button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => open?.(path, true)}><FolderOpen size={13} aria-hidden />{t("fileReveal")}</button>
      </figcaption>
      <dialog ref={dialog} className="lightbox" aria-label={name} onClick={() => dialog.current?.close()}>
        {source && <img src={source} alt={name} />}
        <button type="button" className="iconbtn lightbox__close" aria-label={t("pictureClose")} title={t("pictureClose")}><X size={18} aria-hidden /></button>
      </dialog>
    </figure>
  );
}
