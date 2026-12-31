import { ArrowDown, Ellipsis, FolderOpen, ListChecks, MessageCircleOff, PencilLine } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AgentBridge, BuddyState, SessionSummary, SkillInfo } from "../bridge/types";
import { useSession } from "../hooks/useSession";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import type { CommandId } from "../lib/commands";
import { withFiles } from "../lib/files";
import { buildTimeline, isRunning, pendingApproval, pendingQuestion } from "../lib/timeline";
import { ApprovalPanel } from "./ApprovalPanel";
import { BuddyFace, type Mood } from "./Buddy";
import { BuddyTasks } from "./BuddyTasks";
import { ChatLog } from "./ChatLog";
import { Composer } from "./Composer";
import { Notice } from "./Notice";
import { withQuotes, type Quote } from "../lib/quotes";
import { SelectionBar } from "./SelectionBar";
import { PictureReader } from "./Picture";
import { FloatingSpeech, stopSpeaking } from "./Speech";
import { MaskSource } from "./Redact";
import { QuestionPanel } from "./QuestionPanel";
import { FileOpener } from "./ToolCall";

const STARTERS = ["buddyStart1", "buddyStart2", "buddyStart3"] as const satisfies readonly MessageKey[];
const POKES = ["buddyPoke1", "buddyPoke2", "buddyPoke3", "buddyPoke4", "buddyPoke5"] as const satisfies readonly MessageKey[];

interface BuddyPageProps {
  bridge: AgentBridge;
  buddy: BuddyState | undefined;
  avatar: string | undefined;
  /** 用户给它起的名字。 */
  name: string;
  onRename(name: string): Promise<void>;
  /** 左栏收起时的展开按钮。 */
  lead: ReactNode;
  /** 右边和聊天无关的按钮。 */
  tail: ReactNode;
  model: ReactNode;
  access: ReactNode;
  skills: SkillInfo[];
  draft: string;
  onDraft(text: string): void;
  files: string[];
  onAttach(folder: string, files?: File[]): Promise<void>;
  onDetach(path?: string): void;
  onChange(): void;
  onFeedback(text: string): void;
}
const COMMANDS_HERE: readonly CommandId[] = ["file", "feedback", "compact", "permission", "model", "export"];

export function BuddyPage(props: BuddyPageProps) {
  const { bridge, lead, name } = props;
  const { t } = useI18n();
  const [session, setSession] = useState<SessionSummary>();
  const [error, setError] = useState<string>();
  const open = useCallback(() => { bridge.openBuddy().then(setSession, (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason))); }, [bridge]);
  useEffect(open, [open]);
  if (session) return <Chat key={session.id} {...props} session={session} onRestart={() => { setSession(undefined); open(); }} />;
  return (
    <>
      <header className={lead ? "topbar topbar--titled topbar--lights" : "topbar topbar--titled"}>{lead}<h1 className="topbar__title">{name}</h1></header>
      <main className="main buddy__wait">{error === undefined ? <BuddyFace size={120} mood="think" /> : <Notice bad title={t("loadFailed")} detail={error} />}</main>
    </>
  );
}

function Chat({ bridge, buddy, avatar, name, onRename, lead, tail, model, access, skills, draft, onDraft, files, onAttach, onDetach, onChange, onFeedback, session, onRestart }: BuddyPageProps & { session: SessionSummary; onRestart(): void }) {
  const { t, lang } = useI18n();
  const { id } = session;
  const { events, status } = useSession(bridge, id, lang, onChange);
  const [problem, setProblem] = useState<string>();
  const [panel, setPanel] = useState(() => window.innerWidth >= 1200);
  const [atEnd, setAtEnd] = useState(true);
  const [poke, setPoke] = useState<MessageKey>();
  const [cheer, setCheer] = useState(false);
  const stick = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const turns = useMemo(() => buildTimeline(events), [events]);
  const running = useMemo(() => isRunning(events), [events]);
  const pending = useMemo(() => pendingApproval(events), [events]);
  const question = useMemo(() => pendingQuestion(events), [events]);
  const last = events.at(-1)?.event;

  const run = useCallback((task: Promise<unknown>) => {
    setProblem(undefined);
    task.catch((reason: unknown) => setProblem(reason instanceof Error ? reason.message : String(reason)));
  }, []);
  const [renaming, setRenaming] = useState(false);
  const rename = (value: string) => {
    setRenaming(false);
    if (value.trim() && value.trim() !== name) run(onRename(value.trim()));
  };
  const send = (text: string) => { stick.current = true; run(bridge.send(id, text)); };
  useEffect(() => stopSpeaking, []);
  const readPicture = useCallback((path: string) => bridge.readPicture(id, path), [bridge, id]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const openFile = useCallback((path: string, reveal: boolean) => run(bridge.openFile(id, path, reveal)), [bridge, id, run]);

  // 说完话高兴一会儿。
  const wasRunning = useRef(false);
  useEffect(() => {
    const done = wasRunning.current && !running;
    wasRunning.current = running;
    if (!done) return;
    setCheer(true);
    const timer = setTimeout(() => setCheer(false), 3200);
    return () => clearTimeout(timer);
  }, [running]);
  useEffect(() => {
    if (!poke) return;
    const timer = setTimeout(() => setPoke(undefined), 3200);
    return () => clearTimeout(timer);
  }, [poke]);
  // 正在看这一页就算看到了。
  const unread = buddy?.unread ?? false;
  useEffect(() => {
    if (!unread) return;
    const see = () => { if (document.hasFocus()) void bridge.seeBuddy().then(onChange); };
    see();
    window.addEventListener("focus", see);
    return () => window.removeEventListener("focus", see);
  }, [bridge, unread, onChange]);

  const hour = new Date().getHours();
  const mood: Mood = running ? "think" : cheer || poke ? "happy" : hour < 6 && !draft ? "sleep" : "idle";

  const measure = () => {
    const element = scroller.current;
    if (!element) return;
    const end = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
    stick.current = end;
    setAtEnd(end);
  };
  const toEnd = () => { const element = scroller.current; if (element) element.scrollTop = element.scrollHeight; };
  useLayoutEffect(() => {
    if (stick.current || last?.type === "user") toEnd();
    measure();
  }, [events, last, status, panel]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => { if (stick.current) toEnd(); });
    if (scroller.current) observer.observe(scroller.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { composer.current?.focus(); }, []);

  const say = POKES[Math.floor(Math.random() * POKES.length)] ?? "buddyPoke1";
  const empty = status === "ready" && turns.length === 0;
  return (
    <MaskSource bridge={bridge} sessionId={id}>
      <header className={lead ? "topbar topbar--titled topbar--lights" : "topbar topbar--titled"}>
        {lead}
        <BuddyFace size={22} still />
        {renaming ? (
          <input
            className="topbar__edit buddy__rename"
            autoFocus
            aria-label={t("buddyRename")}
            maxLength={20}
            defaultValue={name}
            onFocus={(event) => event.target.select()}
            onBlur={(event) => rename(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Enter") event.currentTarget.blur();
              else if (event.key === "Escape") setRenaming(false);
            }}
          />
        ) : <h1 className="topbar__title" onDoubleClick={() => setRenaming(true)}>{name}</h1>}
        <span className="buddy__status" role="status">{t(running ? "buddyThinking" : mood === "sleep" ? "buddySleepy" : "buddyOnline")}</span>
        <span className="topbar__space" />
        {tail}
        <button type="button" className="topbar__project" aria-pressed={panel} onClick={() => setPanel(!panel)}><ListChecks size={15} aria-hidden /><span>{t("buddyTasks")}</span></button>
        <button type="button" className="iconbtn" popoverTarget="buddy-menu" aria-label={t("titleMore")} title={t("titleMore")}><Ellipsis size={16} aria-hidden /></button>
        <div ref={menu} id="buddy-menu" popover="auto" className="modelmenu modelmenu--session modelmenu--end">
          <button type="button" className="modelmenu__item" onClick={() => { menu.current?.hidePopover(); setRenaming(true); }}><PencilLine size={15} aria-hidden /><span>{t("buddyRename")}</span></button>
          <button type="button" className="modelmenu__item" onClick={() => { menu.current?.hidePopover(); run(bridge.showProject(id)); }}><FolderOpen size={15} aria-hidden /><span>{t("buddyFolder")}</span></button>
          <button type="button" className="modelmenu__item modelmenu__item--bad" onClick={() => { menu.current?.hidePopover(); run(bridge.deleteSession(id).then((gone) => { if (gone) onRestart(); })); }}><MessageCircleOff size={15} aria-hidden /><span>{t("buddyRestart")}</span></button>
        </div>
      </header>
      <div className={panel ? "buddy buddy--panel" : "buddy"}>
        <main className="main">
          <div ref={scroller} onLoadCapture={() => { const element = scroller.current; if (element && stick.current) element.scrollTop = element.scrollHeight; }} className="main__scroll buddy__scroll" onScroll={measure}>
            <div className="main__inner">
              {status === "failed" && <Notice bad title={t("loadFailed")} hint={t("loadFailedHint")} />}
              {empty && (
                <div className="buddy__hello">
                  <BuddyFace size={168} mood={running ? "think" : "happy"} />
                  <h2>{t("buddyHello", name)}</h2>
                  <div className="buddy__starters">{STARTERS.map((key) => <button key={key} type="button" className="btn" onClick={() => send(t(key))}>{t(key)}</button>)}</div>
                </div>
              )}
              <FileOpener value={openFile}><PictureReader value={readPicture}><ChatLog turns={turns} running={running} waiting={!!pending || !!question} avatar={avatar} name={name} onRetry={send} /></PictureReader></FileOpener>
            </div>
          </div>
          <div className="dock">
            {!atEnd && <button type="button" className="btn btn--sm dock__jump" onClick={toEnd}><ArrowDown size={13} aria-hidden />{t("backToLatest")}</button>}
            <div className="dock__inner">
              {!empty && !pending && !question && (
                <div className="buddy__perch">
                  {poke && <span className="buddy__poke" role="status">{t(poke)}</span>}
                  <button type="button" aria-label={t("buddyPokeLabel", name)} title={t("buddyPokeLabel", name)} onClick={() => setPoke(say)}><BuddyFace size={72} mood={mood} /></button>
                </div>
              )}
              {problem !== undefined && <Notice bad title={t("noticeErrorTitle")} detail={problem} />}
              {pending && <ApprovalPanel key={pending.callId} action={pending.action} onDecide={(approved, reason, remember) => bridge.resolveApproval(id, pending.callId, approved, reason, remember)} />}
              {question && <QuestionPanel key={question.callId} question={question} onAnswer={(text) => bridge.answerQuestion(id, question.callId, text)} onClose={() => run(bridge.cancel(id))} />}
              <div className="abovecomposer"><FloatingSpeech /></div>
              <SelectionBar area={scroller} onQuote={(text, reply) => { setQuotes((list) => [...list, { id: (list.at(-1)?.id ?? 0) + 1, text, reply }].slice(-8)); composer.current?.focus(); }} />
              <Composer
                commands={COMMANDS_HERE}
                onImprove={(text) => bridge.improvePrompt(text, id)}
                quotes={quotes}
                onUnquote={(quote) => setQuotes((list) => list.filter((item) => item.id !== quote))}
                onCommand={(command, rest) => {
                  if (command === "compact") run(bridge.compactSession(id));
                  else if (command === "export") run(bridge.exportSession(id));
                  else if (command === "feedback") onFeedback(rest);
                }}
                ref={composer}
                placeholder={t("buddyPlaceholder", name)}
                value={draft}
                onChange={onDraft}
                onSend={() => { send(withFiles(withQuotes(draft.trim(), quotes), files)); setQuotes([]); onDraft(""); onDetach(); }}
                onStop={() => { void bridge.cancel(id); }}
                running={running}
                model={model}
                access={access}
                skills={skills}
                files={files}
                onAttach={(list) => onAttach(session.workspace, list)}
                onDetach={onDetach}
              />
            </div>
          </div>
        </main>
        {panel && buddy && <BuddyTasks bridge={bridge} buddy={buddy} running={running} onChange={onChange} onClose={() => setPanel(false)} />}
      </div>
    </MaskSource>
  );
}
