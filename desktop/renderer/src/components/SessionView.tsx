import { ArrowDown, Undo2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AgentBridge, ModeChange, SessionSummary, Settings, SkillInfo } from "../bridge/types";
import { useSession } from "../hooks/useSession";
import { useI18n } from "../i18n/I18nContext";
import type { CommandId } from "../lib/commands";
import { buildTimeline, currentModes, isRunning, lastUserText, pendingApproval, pendingQuestion, undoable } from "../lib/timeline";
import { withFiles } from "../lib/files";
import { ApprovalPanel } from "./ApprovalPanel";
import { branchGroups, BranchOpener, BranchPanel } from "./Branches";
import { Composer } from "./Composer";
import { ContextMenu } from "./ContextMenu";
import { Conversation } from "./Conversation";
import { FileOpener } from "./ToolCall";
import { GoalBar } from "./GoalBar";
import { Notice } from "./Notice";
import { PictureReader } from "./Picture";
import { stopSpeaking } from "./Speech";
import { PlanPanel } from "./PlanPanel";
import { PrivacyPage } from "./PrivacyPage";
import { QuestionPanel } from "./QuestionPanel";

interface SessionViewProps {
  bridge: AgentBridge;
  session: SessionSummary;
  model: ReactNode;
  settings: Settings;
  onSettings(settings: Settings): void;
  onProblem(error: unknown): void;
  access: ReactNode;
  skills: SkillInfo[];
  view: "chat" | "privacy";
  draft: string;
  onDraft(text: string): void;
  files: string[];
  onAttach(files?: File[]): Promise<void>;
  onDetach(path?: string): void;
  /** 新会话的第一句话，订阅好之后才发出，取一次就清空。 */
  takeFirst(id: string): FirstMessage | undefined;
  onFeedback(text: string): void;
  onChange(): void;
  onNewSession(): void;
}

/** 新会话的第一句话，或者一开始就定下的目标。 */
export type FirstMessage = { text: string } | { goal: string };
const COMMANDS_HERE: readonly CommandId[] = ["file", "goal", "plan", "feedback", "compact", "permission", "model", "export"];

export function SessionView({ bridge, session, model, settings, onSettings, onProblem, access, skills, view, draft, onDraft, files, onAttach, onDetach, takeFirst, onFeedback, onChange, onNewSession }: SessionViewProps) {
  const { t, lang } = useI18n();
  const { id } = session;
  const { events, status, reload } = useSession(bridge, id, lang, onChange);
  const [sendError, setSendError] = useState<string>();
  const [atEnd, setAtEnd] = useState(true);
  const stick = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);

  const turns = useMemo(() => buildTimeline(events), [events]);
  const pending = useMemo(() => pendingApproval(events), [events]);
  const running = useMemo(() => isRunning(events), [events]);
  const question = useMemo(() => pendingQuestion(events), [events]);
  const modes = useMemo(() => currentModes(events), [events]);
  const changed = useMemo(() => undoable(events), [events]);
  const version = useMemo(() => events.filter(({ event }) => event.type === "turn_finished" || event.type === "compacted").length, [events]);
  const lastEvent = events.findLast(({ event }) => event.type !== "redacted" && event.type !== "warning" && event.type !== "compacted" && event.type !== "modes")?.event;
  // 有工具在跑或在等批准时，那一行自己会说明状态。
  const busy = lastEvent?.type === "tool_started" || lastEvent?.type === "branch" || lastEvent?.type === "approval_requested"
    || lastEvent?.type === "question_requested" || lastEvent?.type === "reply_partial"
    || (lastEvent?.type === "tool_decided" && lastEvent.decision !== "user_denied" && lastEvent.decision !== "deny");
  const thinking = running && !busy;

  const groups = useMemo(() => branchGroups(turns), [turns]);
  // 右边的分支抽屉：开着没有，看的是哪个。
  const [drawer, setDrawer] = useState(false);
  const [selected, setSelected] = useState<string>();
  const opener = useMemo(() => ({ selected: drawer ? selected : undefined, open: (branch: string) => { setSelected(branch); setDrawer(true); } }), [drawer, selected]);
  const shown = drawer && groups.length > 0;

  const run = useCallback((task: Promise<void>) => {
    setSendError(undefined);
    task.catch((error: unknown) => setSendError(error instanceof Error ? error.message : String(error)));
  }, []);
  useEffect(() => stopSpeaking, [id]);
  const readPicture = useCallback((path: string) => bridge.readPicture(id, path), [bridge, id]);
  const openFile = useCallback((path: string, reveal: boolean) => run(bridge.openFile(id, path, reveal)), [bridge, id, run]);
  const send = useCallback((text: string) => run(bridge.send(id, text)), [bridge, id, run]);

  useEffect(() => {
    const first = takeFirst(id);
    if (!first) return;
    if ("goal" in first) run(bridge.setMode(id, { goal: "set", text: first.goal }));
    else send(first.text);
  }, [bridge, id, run, send, takeFirst]);

  // 打开会话时草稿已经在输入框里，光标放到末尾，接着打的字才不会插到前面。
  useLayoutEffect(() => {
    const input = composer.current;
    input?.setSelectionRange(input.value.length, input.value.length);
  }, []);

  // 审批结束后，面板带着焦点一起消失，把焦点还给输入框。
  const pendingId = pending?.callId ?? question?.callId;
  useLayoutEffect(() => {
    if (!pendingId && document.activeElement === document.body) composer.current?.focus();
  }, [pendingId]);

  const measure = () => {
    const element = scroller.current;
    if (!element) return;
    const end = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
    stick.current = end;
    setAtEnd(end);
  };
  const toEnd = () => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  };

  // 停在底部时跟着新内容走；用户往上翻了就不动。自己发消息时总是回到底部。
  useLayoutEffect(() => {
    if (stick.current || lastEvent?.type === "user") toEnd();
    measure();
  }, [events, lastEvent, status, view]);
  useLayoutEffect(() => {
    if (!scroller.current) return;
    const observer = new ResizeObserver(() => { if (stick.current) toEnd(); });
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, [view]);

  if (view === "privacy") return <PrivacyPage events={events} />;

  const submit = () => { send(withFiles(draft.trim(), files)); onDraft(""); onDetach(); };
  const setMode = (change: ModeChange) => run(bridge.setMode(id, change));
  const command = (name: CommandId, rest: string) => {
    if (name === "goal") setMode(rest === "pause" || rest === "resume" || rest === "clear" ? { goal: rest } : { goal: "set", text: rest.replace(/^edit\s+/, "") });
    else if (name === "plan") {
      if (rest === "off" || (!rest && modes.plan)) setMode({ plan: false });
      else run(bridge.setMode(id, { plan: true }).then(() => { if (rest) send(rest); }));
    } else if (name === "compact") run(bridge.compactSession(id));
    else if (name === "export") run(bridge.exportSession(id).then(() => {}));
    else if (name === "feedback") onFeedback(rest);
  };
  const actions = running ? undefined : {
    // 目标的那一轮没有用户说的话，重试就是继续推进。
    onRetry: () => (modes.goal && !lastUserText(events) ? setMode({ goal: "resume" }) : send(lastUserText(events))),
    onContinue: () => send(t("continuePrompt")),
    onNewSession,
  };

  return (
    <div className={shown ? "split split--open" : "split"}>
    <main className="main">
      <div ref={scroller} onLoadCapture={() => { const element = scroller.current; if (element && stick.current) element.scrollTop = element.scrollHeight; }} className="main__scroll" onScroll={measure} onTransitionEnd={measure}>
        <div className="main__inner">
          {status === "loading" && events.length === 0 && (
            <div className="loading" role="status">
              <span className="loading__text">{t("loadingSession")}</span>
              {["62%", "88%", "74%"].map((width) => <div key={width} className="loading__line" style={{ width }} />)}
            </div>
          )}
          {status === "failed" && (
            <Notice bad title={t("loadFailed")} hint={t("loadFailedHint")}>
              <button type="button" className="btn btn--sm" onClick={reload}>{t("noticeRetry")}</button>
            </Notice>
          )}
          <FileOpener value={openFile}><PictureReader value={readPicture}><BranchOpener value={opener}><Conversation turns={turns} thinking={thinking} running={running} actions={actions} /></BranchOpener></PictureReader></FileOpener>
          {changed > 0 && !running && (
            <div className="undo">
              <span>{t("undoOffer", changed)}</span>
              <button type="button" className="btn btn--sm" onClick={() => run(bridge.undo(id))}><Undo2 size={13} aria-hidden />{t("undoButton")}</button>
            </div>
          )}
        </div>
      </div>
      <div className="dock">
        {!atEnd && (
          <button type="button" className="btn btn--sm dock__jump" onClick={toEnd}>
            <ArrowDown size={13} aria-hidden />{t("backToLatest")}
          </button>
        )}
        <div className="dock__inner">
          {sendError !== undefined && <Notice bad title={t("noticeErrorTitle")} detail={sendError} />}
          {pending && (
            <ApprovalPanel
              key={pending.callId}
              action={pending.action}
              branch={pending.branch}
              onDecide={(approved, reason, remember) => bridge.resolveApproval(id, pending.callId, approved, reason, remember)}
            />
          )}
          {question?.plan && <PlanPanel key={question.callId} plan={question.plan} pages={question.pages} onAnswer={(text) => bridge.answerQuestion(id, question.callId, text)} />}
          {question && !question.plan && <QuestionPanel key={question.callId} question={question} onAnswer={(text) => bridge.answerQuestion(id, question.callId, text)} />}
          {modes.goal && <GoalBar goal={modes.goal} onChange={setMode} />}
          <Composer
            commands={COMMANDS_HERE}
            onCommand={command}
            onImprove={(text) => bridge.improvePrompt(text, id)}
            planning={!!modes.plan}
            ref={composer}
            value={draft}
            onChange={onDraft}
            onSend={submit}
            onStop={() => { void bridge.cancel(id); }}
            running={running}
            model={model}
            context={<ContextMenu bridge={bridge} sessionId={id} settings={settings} running={running} version={version} onSettings={onSettings} onProblem={onProblem} onCompact={() => bridge.compactSession(id).catch((error: unknown) => setSendError(error instanceof Error ? error.message : String(error)))} />}
            access={access}
            skills={skills}
            files={files}
            onAttach={onAttach}
            onDetach={onDetach}
          />
        </div>
      </div>
    </main>
    {shown && <BranchPanel bridge={bridge} sessionId={id} groups={groups} selected={selected} onSelect={setSelected} onClose={() => setDrawer(false)} onProblem={onProblem} />}
    </div>
  );
}
