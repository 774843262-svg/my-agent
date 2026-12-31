import { X } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";

/** 右上角的叉号。弹窗和要用户回应的卡片都用它。点别处就收起的菜单不需要。 */
export function CloseCorner({ label, disabled, onClick }: { label?: string; disabled?: boolean; onClick(): void }) {
  const { t } = useI18n();
  const name = label ?? t("pluginsClose");
  return <button type="button" className="iconbtn closecorner" aria-label={name} title={name} disabled={disabled} onClick={onClick}><X size={16} aria-hidden /></button>;
}
