import { X } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { RichText } from "./Text";

/** 附件：左边一张写着类型的小纸，右边是名字和所在的文件夹。 */
export function FileChip({ path, onRemove }: { path: string; onRemove?(): void }) {
  const { t } = useI18n();
  const parts = path.split("/");
  const name = parts.at(-1) ?? path;
  const dot = name.lastIndexOf(".");
  const kind = dot > 0 ? name.slice(dot + 1).toUpperCase().slice(0, 4) : "";
  return (
    <span className="filechip" title={path}>
      <span className="filechip__page" aria-hidden><i /><i /><i /><i /><b>{kind}</b></span>
      <span className="filechip__text"><strong><RichText text={dot > 0 ? name.slice(0, dot) : name} plain /></strong><small><RichText text={parts.at(-2) ?? t("attachHere")} plain /></small></span>
      {onRemove && <button type="button" aria-label={t("attachRemove", name)} title={t("attachRemove", name)} onClick={onRemove}><X size={12} aria-hidden /></button>}
    </span>
  );
}
