import { ArrowUp, Check, ChevronRight, CornerUpLeft, MessagesSquare, Plus, CircleStop, Fish, GitBranch, GitMerge, Square, TriangleAlert, X } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AgentBridge, Branch, StoredEvent } from "../bridge/types";
import { useFollow } from "../hooks/useFollow";
import { usePrefs } from "../hooks/usePrefs";
import { useSession } from "../hooks/useSession";
import { useI18n } from "../i18n/I18nContext";
import { formatDuration, formatTokens } from "../lib/format";
import { buildTimeline, isRunning, type Turn } from "../lib/timeline";
import { summarize } from "../lib/toolSummary";
import { Conversation } from "./Conversation";
import { Notice } from "./Notice";
import { withQuotes } from "../lib/quotes";
import { reason } from "../lib/reason";
import { RichText, Template } from "./Text";

/** 点开一个分支看它的过程，selected 是正开着的那个。 */
export const BranchOpener = createContext<{ selected: string | undefined; open(id: string): void }>({ selected: undefined, open() {} });

const TONES = ["#2B7BFF", "#12B58A", "#F08A3C", "#8A63F5"];
export const toneOf = (index: number) => TONES[index % TONES.length]!;

/** 进行中的每秒走一下。 */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

const STATUS = { running: "branchRunning", done: "branchDone", failed: "branchFailed", stopped: "branchStopped" } as const;
const ICONS = { done: Check, failed: TriangleAlert, stopped: CircleStop };

function BranchRow({ branch, index }: { branch: Branch; index: number }) {
  const { t, lang } = useI18n();
  const { selected, open } = useContext(BranchOpener);
  const { id, title, status, steps, tokens, startedAt, endedAt, doing } = branch;
  const now = useNow(status === "running");
  const Icon = status === "running" ? undefined : ICONS[status];
  const [name = "", ...rest] = doing?.split(" ") ?? [];
  const target = rest.join(" ");
  const summary = name ? summarize({ callId: id, turnId: "", name, args: target ? { path: target, pattern: target, name: target } : {}, cancelled: false }) : undefined;
  return (
    <li className={`branch branch--${status}`} style={{ "--branch": toneOf(index) } as React.CSSProperties}>
      <svg className="branch__wire" width="40" height="58" viewBox="0 0 40 58" aria-hidden><path d="M11 0V11Q11 29 29 29H40" /></svg>
      <button type="button" className="branch__card" aria-pressed={selected === id} aria-label={`${t("branchOpen")} ${title}`} onClick={() => open(id)}>
        <span className="branch__face"><Fish size={17} aria-hidden /></span>
        <span className="branch__text">
          <strong>{title}</strong>
          <span className="branch__now">{status === "running" ? summary ? <Template name={summary.key} args={summary.args} code={summary.code} /> : t("thinking") : t(STATUS[status])}</span>
        </span>
        <span className="branch__meta">{t("branchMeta", steps, formatDuration((endedAt ?? now) - startedAt), formatTokens(tokens, lang))}</span>
        <span className="branch__state">{Icon ? <Icon size={14} aria-hidden /> : <i />}</span>
        <ChevronRight size={14} className="branch__more" aria-hidden />
      </button>
    </li>
  );
}

/** 对话里的分支图：从主线分出去，各干各的，最后汇回来。 */
export function BranchTree({ branches }: { branches: Branch[] }) {
  const { t } = useI18n();
  const busy = branches.filter(({ status }) => status === "running").length;
  return (
    <section className={busy ? "branches branches--busy" : "branches"} aria-label={t("branchesTitle")}>
      <p className="branches__node"><GitBranch size={13} aria-hidden />{t("branchesSent", branches.length)}</p>
      <ul>{branches.map((branch, index) => <BranchRow key={branch.id} branch={branch} index={index} />)}</ul>
      <p className="branches__node branches__node--end"><GitMerge size={13} aria-hidden />{busy ? t("branchesWaiting", branches.length - busy, branches.length) : t("branchesBack")}</p>
    </section>
  );
}

/** 整个会话派出去过的，按派出的先后分组。 */
export const branchGroups = (turns: Turn[]) => turns.flatMap((turn) => turn.items.flatMap((item) => item.kind === "branches" && item.branches.length ? [{ key: item.key, branches: item.branches }] : []));

/** 用户自己开的支线对话，按开的先后。 */
export function sideList(events: StoredEvent[]): Branch[] {
  const all = new Map<string, Branch>();
  for (const { event } of events) if (event.type === "side") all.set(event.branch.id, event.branch);
  return [...all.values()];
}

const WIDTH = "panel-width";

/** 正要开的支线：引用的那段，还没有问。 */
export const NEW_SIDE = "new";

interface BranchPanelProps { sides: Branch[]; /** 新支线里引用的那段。 */ quote: string; /** 把支线的回答挂到主线的输入框。 */ onBring(text: string): void; bridge: AgentBridge; sessionId: string; groups: ReturnType<typeof branchGroups>; selected: string | undefined; onSelect(id: string): void; onClose(): void; onProblem(error: unknown): void }

/** 右边的抽屉：上面是所有分支，下面是选中的那个的完整过程。 */
export function BranchPanel({ bridge, sessionId, groups, sides, quote, onBring, selected, onSelect, onClose, onProblem }: BranchPanelProps) {
  const { t } = useI18n();
  const all = [...groups.flatMap(({ branches }) => branches), ...sides];
  const fresh = selected === NEW_SIDE;
  const current = fresh ? undefined : all.find(({ id }) => id === selected) ?? all.at(-1);
  const panel = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH)) || 0);
  /** 0 是恢复原来的宽度。太宽太窄由样式挡住，这里记下真正能用的范围。 */
  const resize = (next: number) => {
    const value = next && Math.round(Math.min(Math.max(next, 280), window.innerWidth));
    setWidth(value);
    localStorage.setItem(WIDTH, String(value));
  };
  const title = t(fresh || current?.kind === "side" ? "sideTitle" : "branchesTitle");
  return (
    <aside ref={panel} className="branchpanel" aria-label={title} style={width ? { "--panel": width + "px" } as React.CSSProperties : undefined}>
      <div
        className="branchpanel__edge" role="separator" aria-orientation="vertical" aria-label={t("panelResize")} title={t("panelResize")} tabIndex={0}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(panel.current!.getBoundingClientRect().right - event.clientX); }}
        onDoubleClick={() => resize(0)}
        onKeyDown={(event) => { const step = { ArrowLeft: 24, ArrowRight: -24 }[event.key]; if (step) { event.preventDefault(); resize(panel.current!.offsetWidth + step); } }}
      />
      <div className="branchpanel__head">
        <h2>{fresh || current?.kind === "side" ? <MessagesSquare size={15} aria-hidden /> : <GitBranch size={15} aria-hidden />}{title}</h2>
        <button type="button" className="btn btn--sm" disabled={fresh} onClick={() => onSelect(NEW_SIDE)}><Plus size={13} aria-hidden />{t("sideNew")}</button>
        {current?.status === "running" && <button type="button" className="btn btn--sm" onClick={() => { bridge.stopBranch(sessionId, current.id).catch(onProblem); }}><Square size={10} fill="currentColor" aria-hidden />{t("branchStop")}</button>}
        <button type="button" className="iconbtn" aria-label={t("branchesHide")} title={t("branchesHide")} onClick={onClose}><X size={16} aria-hidden /></button>
      </div>
      <div className="branchpanel__tabs" role="tablist" aria-label={t("branchesTitle")}>
        {groups.map(({ key, branches }) => (
          <div key={key} className="branchpanel__group" role="presentation">
            {branches.map((branch, index) => (
              <button key={branch.id} type="button" role="tab" aria-selected={branch.id === current?.id} className={`branchtab branchtab--${branch.status}`} style={{ "--branch": toneOf(index) } as React.CSSProperties} onClick={() => onSelect(branch.id)}><i /><span>{branch.title}</span></button>
            ))}
          </div>
        ))}
        {(sides.length > 0 || fresh) && (
          <div className="branchpanel__group" role="presentation">
            {sides.map((side) => <button key={side.id} type="button" role="tab" aria-selected={side.id === current?.id} className={`branchtab branchtab--${side.status}`} style={{ "--branch": "var(--blue)" } as React.CSSProperties} onClick={() => onSelect(side.id)}><MessagesSquare size={12} aria-hidden /><span><RichText text={side.title} plain /></span></button>)}
            {fresh && <button type="button" role="tab" aria-selected className="branchtab" style={{ "--branch": "var(--blue)" } as React.CSSProperties}><MessagesSquare size={12} aria-hidden /><span>{t("sideNew")}</span></button>}
          </div>
        )}
      </div>
      {current ? <BranchView key={current.id} bridge={bridge} sessionId={sessionId} branch={current} /> : <div className="branchpanel__body"><p className="sidehint">{t("sideHint")}</p></div>}
      {(fresh || current?.kind === "side") && <SideInput key={current?.id ?? NEW_SIDE + quote} quote={fresh ? quote : ""} running={current?.status === "running"} onAsk={(text) => bridge.askSide(sessionId, current?.id ?? null, text).then(onSelect)} onBring={current && current.status !== "running" ? () => { bridge.loadBranch(sessionId, current.id).then((events) => { const last = events.flatMap(({ event }) => event.type === "reply" ? [event.content] : []).at(-1); if (last) onBring(last); }, onProblem); } : undefined} />}
    </aside>
  );
}

/** 支线底下的输入框。回车发送。 */
function SideInput({ quote, running, onAsk, onBring }: { quote: string; running: boolean; onAsk(text: string): Promise<unknown>; onBring: (() => void) | undefined }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [quoted, setQuoted] = useState(quote);
  const { sendWith } = usePrefs();
  const [problem, setProblem] = useState<string>();
  const ask = () => {
    if (running || !text.trim()) return;
    const message = withQuotes(text.trim(), quoted ? [{ text: quoted, reply: "" }] : []);
    setText("");
    setProblem(undefined);
    onAsk(message).then(() => setQuoted(""), (error: unknown) => { setText(text); setProblem(reason(error)); });
  };
  return (
    <form className="sideinput" onSubmit={(event) => { event.preventDefault(); ask(); }}>
      {onBring && <button type="button" className="btn btn--ghost btn--sm sideinput__bring" onClick={onBring}><CornerUpLeft size={13} aria-hidden />{t("sideBring")}</button>}
      <div className="sideinput__card">
        {quoted && <div className="quotechip"><CornerUpLeft size={14} aria-hidden /><span>“<RichText text={quoted.replace(/\s+/g, " ")} plain />”</span><button type="button" className="iconbtn" aria-label={t("quoteRemove")} title={t("quoteRemove")} onClick={() => setQuoted("")}><X size={14} aria-hidden /></button></div>}
        <textarea autoFocus rows={2} value={text} maxLength={20_000} aria-label={t("sidePlaceholder")} placeholder={t("sidePlaceholder")} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && (sendWith === "enter" || event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); ask(); } }} />
        <button type="submit" className="composer__send" aria-label={t("sideSend")} title={t("sideSend")} disabled={running || !text.trim()}><ArrowUp size={16} aria-hidden /></button>
      </div>
      {problem !== undefined && <p className="field__error" role="alert">{problem}</p>}
    </form>
  );
}

function BranchView({ bridge, sessionId, branch }: { bridge: AgentBridge; sessionId: string; branch: Branch }): ReactNode {
  const { t, lang } = useI18n();
  const source = useMemo(() => ({ loadSession: (id: string) => bridge.loadBranch(sessionId, id), subscribe: bridge.subscribe.bind(bridge) }), [bridge, sessionId]);
  const quiet = useRef(() => {}).current;
  const { events, status, reload } = useSession(source, branch.id, lang, quiet);
  const turns = useMemo(() => buildTimeline(events), [events]);
  const running = useMemo(() => isRunning(events), [events]);
  const last = events.at(-1)?.event.type;
  const { scroller, follow, onScroll } = useFollow(true);
  useEffect(follow, [events]);
  return (
    <div ref={scroller} className="branchpanel__body" role="tabpanel" aria-label={branch.title} onScroll={onScroll}>
      {status === "failed" && <Notice bad title={t("loadFailed")}><button type="button" className="btn btn--sm" onClick={reload}>{t("noticeRetry")}</button></Notice>}
      <div><Conversation turns={turns} thinking={running && last !== "tool_started" && last !== "reply_partial"} running={running} /></div>
    </div>
  );
}
