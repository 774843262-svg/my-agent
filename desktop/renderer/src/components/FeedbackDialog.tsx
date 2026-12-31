import { useEffect, useRef, useState, type FormEvent } from "react";
import { CloseCorner } from "./Close";
import { useI18n } from "../i18n/I18nContext";
import { reason } from "../lib/reason";

/** 写一段反馈，再到 GitHub 上由用户自己提交。 */
export function FeedbackDialog({ onSend, onClose }: { onSend(text: string): Promise<void>; onClose(): void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [failed, setFailed] = useState<string>();
  useEffect(() => { dialog.current?.showModal(); }, []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim()) onSend(text.trim()).then(() => dialog.current?.close(), (error: unknown) => setFailed(reason(error)));
  };
  return (
    <dialog ref={dialog} className="settings feedback" aria-labelledby="feedback-title" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <h1 id="feedback-title">{t("cmdFeedback")}</h1>
        <textarea className="field__input field__input--long" rows={6} autoFocus required maxLength={4000} aria-label={t("cmdFeedback")} placeholder={t("feedbackPlaceholder")} value={text} onChange={(event) => setText(event.target.value)} />
        <p className="field__hint">{t("feedbackNote")}</p>
        {failed !== undefined && <p className="field__error" role="alert">{failed}</p>}
        <div className="form__actions">
          <button type="submit" className="btn btn--primary" disabled={!text.trim()}>{t("feedbackSend")}</button>
          <button type="button" className="btn btn--ghost" onClick={() => dialog.current?.close()}>{t("pluginsCancel")}</button>
        </div>
      </form>
      {/* 放在后面，打开时光标才会先落在输入框里。 */}
      <CloseCorner onClick={() => dialog.current?.close()} />
    </dialog>
  );
}
