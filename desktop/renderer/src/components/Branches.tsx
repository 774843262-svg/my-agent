import { Check, ChevronRight, CircleStop, Fish, GitBranch, GitMerge, Square, TriangleAlert, X } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AgentBridge, Branch } from "../bridge/types";
import { useSession } from "../hooks/useSession";
import { useI18n } from "../i18n/I18nContext";
import { formatDuration, formatTokens } from "../lib/format";
import { buildTimeline, isRunning, type Turn } from "../lib/timeline";
import { summarize } from "../lib/toolSummary";
import { Conversation } from "./Conversation";
import { Notice } from "./Notice";
import { Template } from "./Text";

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

interface BranchPanelProps { bridge: AgentBridge; sessionId: string; groups: ReturnType<typeof branchGroups>; selected: string | undefined; onSelect(id: string): void; onClose(): void; onProblem(error: unknown): void }

/** 右边的抽屉：上面是所有分支，下面是选中的那个的完整过程。 */
export function BranchPanel({ bridge, sessionId, groups, selected, onSelect, onClose, onProblem }: BranchPanelProps) {
  const { t } = useI18n();
  const all = groups.flatMap(({ branches }) => branches);
  const current = all.find(({ id }) => id === selected) ?? all.at(-1);
  return (
    <aside className="branchpanel" aria-label={t("branchesTitle")}>
      <div className="branchpanel__head">
        <h2><GitBranch size={15} aria-hidden />{t("branchesTitle")}</h2>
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
      </div>
      {current && <BranchView key={current.id} bridge={bridge} sessionId={sessionId} branch={current} />}
    </aside>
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
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => { const element = scroller.current; if (element && stick.current) element.scrollTop = element.scrollHeight; }, [events]);
  return (
    <div ref={scroller} className="branchpanel__body" role="tabpanel" aria-label={branch.title} onScroll={(event) => { const element = event.currentTarget; stick.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40; }}>
      {status === "failed" && <Notice bad title={t("loadFailed")}><button type="button" className="btn btn--sm" onClick={reload}>{t("noticeRetry")}</button></Notice>}
      <Conversation turns={turns} thinking={running && last !== "tool_started" && last !== "reply_partial"} running={running} />
    </div>
  );
}
