import { FileText, X } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { RichText } from "./Text";

export function FileChip({ path, onRemove }: { path: string; onRemove?(): void }) {
  const { t } = useI18n();
  const name = path.split("/").at(-1) ?? path;
  return (
    <span className="filechip" title={path}>
      <FileText size={13} aria-hidden /><span><RichText text={name} plain /></span>
      {onRemove && <button type="button" aria-label={t("attachRemove", name)} onClick={onRemove}><X size={12} aria-hidden /></button>}
    </span>
  );
}
