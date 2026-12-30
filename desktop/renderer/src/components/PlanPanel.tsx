import { ClipboardList } from "lucide-react";
import { useState, type FormEvent } from "react";
import { APPROVE_PLAN } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { reason } from "../lib/reason";
import { Markdown } from "./Markdown";

/** 计划写好了，等用户批准，或者说说哪里要改。 */
export function PlanPanel({ plan, onAnswer }: { plan: string; onAnswer(text: string): Promise<void> }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const answer = (value: string) => {
    if (busy) return;
    setBusy(true);
    onAnswer(value).catch((error: unknown) => { setBusy(false); setFailed(reason(error)); });
  };
  const submit = (event: FormEvent) => { event.preventDefault(); if (text.trim()) answer(text.trim()); };
  return (
    <section className="question planreview" aria-label={t("planReview")}>
      <h2 className="question__title"><ClipboardList size={16} aria-hidden />{t("planReview")}</h2>
      <div className="planreview__body" tabIndex={0}><Markdown source={plan} /></div>
      <form className="planreview__foot" onSubmit={submit}>
        <button type="button" className="btn btn--primary" disabled={busy} onClick={() => answer(APPROVE_PLAN)}>{t("planApprove")}</button>
        <input value={text} maxLength={20_000} aria-label={t("planChange")} placeholder={t("planChange")} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.nativeEvent.isComposing || event.keyCode === 229) event.stopPropagation(); }} />
        <button type="submit" className="btn" disabled={busy || !text.trim()}>{t("planKeep")}</button>
      </form>
      {failed !== undefined && <p className="field__error" role="alert">{failed}</p>}
    </section>
  );
}
