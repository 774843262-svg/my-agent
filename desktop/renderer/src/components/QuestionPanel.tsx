import { CircleHelp } from "lucide-react";
import { useState, type FormEvent } from "react";
import { CloseCorner } from "./Close";
import { useI18n } from "../i18n/I18nContext";
import { reason } from "../lib/reason";
import type { PendingQuestion } from "../lib/timeline";
import { SafeText } from "./Text";

interface QuestionPanelProps { question: PendingQuestion; onAnswer(text: string): Promise<void>; /** 不回答，停下这一轮。 */ onClose(): void }

// 不抢焦点：用户正在打字时按下的回车不会变成回答。
export function QuestionPanel({ question: { question, options = [] }, onAnswer, onClose }: QuestionPanelProps) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const answer = (value: string) => {
    if (busy || !value.trim()) return;
    setBusy(true);
    onAnswer(value.trim()).catch((error: unknown) => { setBusy(false); setFailed(reason(error)); });
  };
  const submit = (event: FormEvent) => { event.preventDefault(); answer(text); };
  return (
    <section className="question" aria-label={t("questionTitle")}>
      <CloseCorner label={t("panelStop")} onClick={onClose} />
      <h2 className="question__title"><CircleHelp size={16} aria-hidden />{t("questionTitle")}</h2>
      <p className="question__text"><SafeText text={question} /></p>
      {options.length > 0 && (
        <div className="question__options">
          {options.map((option) => (
            <button key={option} type="button" className="btn question__option" disabled={busy} onClick={() => answer(option)}><SafeText text={option} /></button>
          ))}
        </div>
      )}
      <form className="approval__actions approval__actions--deny" onSubmit={submit}>
        <label className="approval__reason">
          <span className="sr-only">{t("questionPlaceholder")}</span>
          <input
            value={text}
            maxLength={20_000}
            placeholder={t("questionPlaceholder")}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => { if (event.nativeEvent.isComposing || event.keyCode === 229) event.stopPropagation(); }}
          />
        </label>
        <button type="submit" className="btn btn--primary" disabled={busy || !text.trim()}>{t("questionSend")}</button>
      </form>
      {failed !== undefined && <p className="field__error" role="alert">{failed}</p>}
    </section>
  );
}
