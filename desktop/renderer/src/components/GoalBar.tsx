import { Check, CircleCheck, Pause, Pencil, Play, Target, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import type { Goal, ModeChange } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { SafeText } from "./Text";

const STATUS: Record<Goal["status"], MessageKey> = { active: "goalActive", paused: "goalPaused", blocked: "goalBlocked", done: "goalDone" };

/** 输入框上面的一条：现在的目标、推进到第几轮，和能对它做的事。 */
export function GoalBar({ goal, onChange }: { goal: Goal; onChange(change: ModeChange): void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const { text, status, round, max, note } = goal;
  const Icon = status === "done" ? CircleCheck : status === "blocked" ? TriangleAlert : Target;
  const save = (value: string) => {
    setEditing(false);
    if (value.trim() && value.trim() !== text) onChange({ goal: "set", text: value.trim() });
  };
  return (
    <section className={`goalbar goalbar--${status}`} aria-label={t("cmdGoal")}>
      <Icon size={16} aria-hidden />
      <div className="goalbar__body">
        {editing
          ? <textarea autoFocus rows={2} maxLength={4000} aria-label={t("goalEdit")} defaultValue={text} onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); save(event.currentTarget.value); } else if (event.key === "Escape") setEditing(false);
          }} onBlur={(event) => save(event.target.value)} />
          : <p title={text}><SafeText text={text} /></p>}
        <span role="status">{t(STATUS[status])} · {t("goalRound", round, max)}{note && status !== "active" && <> · <SafeText text={note} /></>}</span>
      </div>
      {status !== "done" && <button type="button" className="iconbtn" aria-label={t("goalEdit")} title={t("goalEdit")} onClick={() => setEditing(!editing)}>{editing ? <Check size={14} aria-hidden /> : <Pencil size={14} aria-hidden />}</button>}
      {status === "active" && <button type="button" className="iconbtn" aria-label={t("goalPause")} title={t("goalPause")} onClick={() => onChange({ goal: "pause" })}><Pause size={14} aria-hidden /></button>}
      {(status === "paused" || status === "blocked") && <button type="button" className="iconbtn" aria-label={t("goalResume")} title={t("goalResume")} onClick={() => onChange({ goal: "resume" })}><Play size={14} aria-hidden /></button>}
      <button type="button" className="iconbtn" aria-label={t("goalClear")} title={t("goalClear")} onClick={() => onChange({ goal: "clear" })}><X size={15} aria-hidden /></button>
    </section>
  );
}
