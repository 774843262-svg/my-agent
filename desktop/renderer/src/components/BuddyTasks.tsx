import { CalendarClock, Check, LoaderCircle, Pause, Pencil, Play, Plus, Trash2, TriangleAlert, X, Zap } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { AgentBridge, BuddyState, BuddyTask, Repeat } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { formatRelative, formatWhen } from "../lib/format";
import { SafeText } from "./Text";

const REPEATS: readonly (readonly ["" | Repeat, MessageKey])[] = [["", "repeatOnce"], ["daily", "repeatDaily"], ["weekdays", "repeatWeekdays"], ["weekly", "repeatWeekly"], ["monthly", "repeatMonthly"]];
const nameOf = (repeat: Repeat) => REPEATS.find(([key]) => key === repeat)![1];

/** 输入框要的本地时间，到分钟。 */
function localValue(at: number) {
  const date = new Date(at);
  return new Date(at - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
function nextMorning() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return date.setHours(8, 0, 0, 0);
}

interface BuddyTasksProps { bridge: AgentBridge; buddy: BuddyState; running: boolean; onChange(): void; onClose(): void }

export function BuddyTasks({ bridge, buddy, running, onChange, onClose }: BuddyTasksProps) {
  const { t, lang } = useI18n();
  const [editing, setEditing] = useState<BuddyTask | "new">();
  const [failed, setFailed] = useState<string>();
  const run = (task: Promise<void>) => { task.then(() => setFailed(undefined), (error: unknown) => setFailed(error instanceof Error ? error.message : String(error))).finally(onChange); };
  const change = (id: number, what: Parameters<AgentBridge["changeBuddyTask"]>[1]) => run(bridge.changeBuddyTask(id, what));

  return (
    <aside className="tasks" aria-label={t("buddyTasks")}>
      <div className="tasks__head"><h2>{t("buddyTasks")}</h2><button type="button" className="iconbtn" aria-label={t("taskNew")} title={t("taskNew")} onClick={() => setEditing("new")}><Plus size={16} aria-hidden /></button><button type="button" className="iconbtn" aria-label={t("tasksHide")} title={t("tasksHide")} onClick={onClose}><X size={16} aria-hidden /></button></div>
      {editing && <TaskForm key={editing === "new" ? "new" : editing.id} bridge={bridge} task={editing === "new" ? undefined : editing} onDone={() => { setEditing(undefined); onChange(); }} />}
      {failed !== undefined && <p className="field__error" role="alert">{failed}</p>}
      {buddy.tasks.length === 0 && !editing && (
        <button type="button" className="tasks__empty" onClick={() => setEditing("new")}><CalendarClock size={22} aria-hidden /><span>{t("taskEmpty")}</span></button>
      )}
      <ul>
        {buddy.tasks.map((task) => (
          <li key={task.id} className={["task", (task.paused || task.at === undefined) && "task--off"].filter(Boolean).join(" ")}>
            <strong title={task.text}><SafeText text={task.title} /></strong>
            <span className="task__when">{task.paused ? t("taskPaused") : task.at === undefined ? t("taskOver") : formatWhen(task.at, lang)}{task.repeat && ` · ${t(nameOf(task.repeat))}`}</span>
            {task.last && (
              <span className={`task__last task__last--${task.last.status}`}>
                {task.last.status === "running" ? <LoaderCircle size={12} aria-hidden /> : task.last.status === "done" ? <Check size={12} aria-hidden /> : <TriangleAlert size={12} aria-hidden />}
                {task.last.status === "running" ? t("taskRunning") : t(task.last.status === "done" ? "taskDone" : "taskFailed", formatRelative(new Date(task.last.at).toISOString(), t))}
              </span>
            )}
            <div className="task__actions">
              <button type="button" className="iconbtn" disabled={running} aria-label={`${t("taskRun")} ${task.title}`} title={t("taskRun")} onClick={() => change(task.id, "run")}><Zap size={14} aria-hidden /></button>
              {task.at !== undefined && <button type="button" className="iconbtn" aria-label={`${t(task.paused ? "taskResume" : "taskPause")} ${task.title}`} title={t(task.paused ? "taskResume" : "taskPause")} onClick={() => change(task.id, task.paused ? "resume" : "pause")}>{task.paused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}</button>}
              <button type="button" className="iconbtn" aria-label={`${t("taskEdit")} ${task.title}`} title={t("taskEdit")} onClick={() => setEditing(task)}><Pencil size={14} aria-hidden /></button>
              <button type="button" className="iconbtn" aria-label={`${t("notebookRemove")} ${task.title}`} title={t("notebookRemove")} onClick={() => change(task.id, "remove")}><Trash2 size={14} aria-hidden /></button>
            </div>
          </li>
        ))}
      </ul>
      <label className="tasks__checkin">
        <span>{t("buddyCheckIn")}</span>
        <span className="switch"><input type="checkbox" role="switch" checked={buddy.checkIn} onChange={(event) => run(bridge.setBuddyCheckIn(event.target.checked))} /><i /></span>
      </label>
    </aside>
  );
}

function TaskForm({ bridge, task, onDone }: { bridge: AgentBridge; task: BuddyTask | undefined; onDone(): void }) {
  const { t } = useI18n();
  const [text, setText] = useState(task?.text ?? "");
  const [when, setWhen] = useState(() => localValue(task?.at ?? nextMorning()));
  const [repeat, setRepeat] = useState<"" | Repeat>(task?.repeat ?? "");
  const [problem, setProblem] = useState<string>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const at = new Date(when).getTime();
    // 内容没改就保留原来的标题。
    bridge.saveBuddyTask({ text: text.trim(), at, ...(task && { id: task.id, ...(task.text === text.trim() && { title: task.title }) }), ...(repeat && { repeat }) })
      .then(onDone, (error: unknown) => setProblem(error instanceof Error ? error.message : String(error)));
  };
  return (
    <form className="taskform" onSubmit={submit}>
      <label className="field"><span className="field__label">{t("taskWhat")}</span><textarea className="field__input field__input--long" rows={3} autoFocus required maxLength={4000} placeholder={t("taskWhatHint")} value={text} onChange={(event) => setText(event.target.value)} /></label>
      <label className="field"><span className="field__label">{t("taskWhen")}</span><input className="field__input" type="datetime-local" required value={when} onChange={(event) => setWhen(event.target.value)} /></label>
      <label className="field"><span className="field__label">{t("taskRepeat")}</span>
        <select className="field__input" value={repeat} onChange={(event) => setRepeat(event.target.value as "" | Repeat)}>{REPEATS.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select>
      </label>
      {problem !== undefined && <p className="field__error" role="alert">{problem}</p>}
      <div className="taskform__foot"><button type="button" className="btn btn--ghost btn--sm" onClick={onDone}>{t("taskCancel")}</button><button type="submit" className="btn btn--primary btn--sm" disabled={!text.trim() || !when}>{t("taskSave")}</button></div>
    </form>
  );
}
