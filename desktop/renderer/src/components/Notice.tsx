import { CircleAlert, CircleStop, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { OutcomeStatus } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { SafeText } from "./Text";

interface NoticeProps { title: string; detail?: string; hint?: string; bad?: boolean; icon?: LucideIcon; children?: ReactNode }

export function Notice({ title, detail, hint, bad, icon: Icon = CircleAlert, children }: NoticeProps) {
  return (
    <div className={bad ? "notice notice--bad" : "notice"} role={bad ? "alert" : "status"}>
      <Icon size={16} className="notice__icon" aria-hidden />
      <div className="notice__body">
        <div className="notice__title">{title}</div>
        {detail && <div className="notice__detail"><SafeText text={detail} /></div>}
        {hint && <div className="notice__hint">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

export interface OutcomeActions { onRetry(): void; onContinue(): void; onNewSession?(): void }

const TEXT: Record<Exclude<OutcomeStatus, "done">, { title: MessageKey; hint: MessageKey }> = {
  aborted: { title: "noticeAborted", hint: "noticeAbortedHint" },
  stuck: { title: "noticeStuck", hint: "noticeStuckHint" },
  limit: { title: "noticeLimit", hint: "noticeLimitHint" },
  length: { title: "noticeLength", hint: "noticeLengthHint" },
  rejected: { title: "noticeRejected", hint: "noticeRejectedHint" },
  error: { title: "noticeErrorTitle", hint: "noticeErrorHint" },
};

interface OutcomeProps { status: OutcomeStatus; error?: string; actions?: OutcomeActions }

export function OutcomeNotice({ status, error, actions }: OutcomeProps) {
  const { t } = useI18n();
  if (status === "done") return null;
  const { title, hint } = TEXT[status];
  return (
    <Notice
      title={t(title)}
      detail={error}
      hint={t(hint)}
      bad={status === "error" || status === "rejected"}
      icon={status === "aborted" ? CircleStop : CircleAlert}
    >
      {actions && status === "error" && <button type="button" className="btn btn--sm" onClick={actions.onRetry}>{t("noticeRetry")}</button>}
      {actions && status === "length" && <button type="button" className="btn btn--sm" onClick={actions.onContinue}>{t("noticeContinue")}</button>}
      {actions?.onNewSession && status === "limit" && <button type="button" className="btn btn--sm" onClick={actions.onNewSession}>{t("noticeNewSession")}</button>}
    </Notice>
  );
}
