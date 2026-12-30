import { CircleAlert, X } from "lucide-react";
import { useEffect } from "react";
import { useI18n } from "../i18n/I18nContext";
import { SafeText } from "./Text";

/** 没做成的小事在底部说一声，几秒后自己消失。 */
export function Toast({ text, onClose }: { text: string; onClose(): void }) {
  const { t } = useI18n();
  useEffect(() => {
    const timer = setTimeout(onClose, 8000);
    return () => clearTimeout(timer);
  }, [text, onClose]);
  return (
    <div className="toast" role="alert">
      <CircleAlert size={15} aria-hidden />
      <span>{t("notDone")}<SafeText text={text} /></span>
      <button type="button" className="iconbtn" aria-label={t("settingsClose")} onClick={onClose}><X size={14} aria-hidden /></button>
    </div>
  );
}
