import { BellRing, NotebookPen, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { AgentBridge, Notebook, ReminderItem } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { formatWhen } from "../lib/format";
import { Notice } from "./Notice";
import { SafeText } from "./Text";

const REPEATS: Record<NonNullable<ReminderItem["repeat"]>, MessageKey> = {
  daily: "repeatDaily", weekdays: "repeatWeekdays", weekly: "repeatWeekly", monthly: "repeatMonthly",
};

export function NotebookPage({ bridge, workspace }: { bridge: AgentBridge; workspace: string | null }) {
  const { t, lang } = useI18n();
  const [notebook, setNotebook] = useState<Notebook>();
  const [error, setError] = useState<string>();
  const run = useCallback((change?: Promise<void>) => {
    Promise.resolve(change).then(() => bridge.getNotebook(workspace)).then(
      (value) => { setNotebook(value); setError(undefined); },
      (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)),
    );
  }, [bridge, workspace]);
  useEffect(() => run(), [run]);

  const row = (key: string, text: string, meta: string, remove: () => void): ReactNode => (
    <li key={key} className="note">
      <span className="note__text"><SafeText text={text} /></span>
      <span className="note__meta">{meta}</span>
      <button type="button" className="btn btn--ghost btn--sm" aria-label={`${t("notebookRemove")} ${text}`} title={t("notebookRemove")} onClick={remove}><Trash2 size={14} aria-hidden /></button>
    </li>
  );
  return (
    <main className="main main--page">
      <div className="main__scroll">
        <div className="page">
          <div className="page__head">
            <h1 className="page__title">{t("notebookTitle")}</h1>
            <p className="page__sub">{t("notebookLead")}</p>
          </div>
          {error !== undefined && <Notice bad title={t("notebookFailed")} detail={error} />}
          {notebook && (
            <>
              <section className="section">
                <h2 className="section__title section__title--icon"><BellRing size={14} aria-hidden />{t("notebookReminders")}</h2>
                {notebook.reminders.length === 0 && <p className="records__empty">{t("notebookNoReminders")}</p>}
                <ul>{notebook.reminders.map(({ id, text, at, repeat }) => row(String(id), text,
                  formatWhen(at, lang) + (repeat ? " · " + t(REPEATS[repeat]) : ""), () => run(bridge.cancelReminder(id))))}</ul>
              </section>
              <section className="section">
                <h2 className="section__title section__title--icon"><NotebookPen size={14} aria-hidden />{t("notebookMemories")}</h2>
                {notebook.memories.length === 0 && <p className="records__empty">{t("notebookNoMemories")}</p>}
                <ul>{notebook.memories.map(({ id, text, scope }) => row(id, text,
                  t(scope === "user" ? "scopeUser" : "scopeProject"), () => run(bridge.forget(workspace, id))))}</ul>
              </section>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
