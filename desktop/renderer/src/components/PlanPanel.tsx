import { ClipboardList } from "lucide-react";
import { useState, type FormEvent } from "react";
import { APPROVE_PLAN } from "../bridge/types";
import { CloseCorner } from "./Close";
import { useI18n } from "../i18n/I18nContext";
import { reason } from "../lib/reason";
import { Markdown } from "./Markdown";

/** 计划写好了，等用户批准，或者说说哪里要改。 */
export function PlanPanel({ plan, pages, onAnswer, onClose }: { /** 不批准也不改，停下这一轮。 */ onClose(): void; plan: string; /** 一份规范有好几页，这时 plan 是它的名字。 */ pages?: { path: string; text: string }[] | undefined; onAnswer(text: string): Promise<void> }) {
  const { t } = useI18n();
  const [page, setPage] = useState(0);
  const [text, setText] = useState("");
  const title = t(pages ? "specReview" : "planReview");
  const names: Record<string, string> = { "proposal.md": t("specProposal"), "design.md": t("specDesign"), "tasks.md": t("specTasks") };
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const answer = (value: string) => {
    if (busy) return;
    setBusy(true);
    onAnswer(value).catch((error: unknown) => { setBusy(false); setFailed(reason(error)); });
  };
  const submit = (event: FormEvent) => { event.preventDefault(); if (text.trim()) answer(text.trim()); };
  return (
    <section className="question planreview" aria-label={title}>
      <CloseCorner label={t("panelStop")} onClick={onClose} />
      <h2 className="question__title"><ClipboardList size={16} aria-hidden />{title}{pages && <code>{plan}</code>}</h2>
      {pages && <div className="planreview__tabs" role="tablist" aria-label={title}>{pages.map(({ path }, index) => <button key={path} type="button" role="tab" aria-selected={index === page} onClick={() => setPage(index)}>{names[path] ?? `${t("specSpec")} ${path.replace(/^specs\/|\/spec\.md$/g, "")}`}</button>)}</div>}
      <div key={page} className="planreview__body" tabIndex={0}><Markdown source={pages ? pages[page]!.text : plan} /></div>
      <form className="planreview__foot" onSubmit={submit}>
        <button type="button" className="btn btn--primary" disabled={busy} onClick={() => answer(APPROVE_PLAN)}>{t(pages ? "specApprove" : "planApprove")}</button>
        <input value={text} maxLength={20_000} aria-label={t("planChange")} placeholder={t("planChange")} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.nativeEvent.isComposing || event.keyCode === 229) event.stopPropagation(); }} />
        <button type="submit" className="btn" disabled={busy || !text.trim()}>{t("planKeep")}</button>
      </form>
      {failed !== undefined && <p className="field__error" role="alert">{failed}</p>}
    </section>
  );
}
