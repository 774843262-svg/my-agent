import { Check, ChevronRight, CircleDashed, Target, Undo2 } from "lucide-react";
import { Fragment, memo, useContext, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";
import { usePrefs } from "../hooks/usePrefs";
import { useStream } from "../hooks/useStream";
import { tidy } from "../lib/stream";
import { splitFiles } from "../lib/files";
import { splitQuotes } from "../lib/quotes";
import { formatDuration, formatTokens } from "../lib/format";
import type { Item, PlanStep, ToolCall, Turn } from "../lib/timeline";
import { CopyButton } from "./CodeBlock";
import { BranchTree } from "./Branches";
import { Logo } from "./Logo";
import { Markdown } from "./Markdown";
import { CodeRunner } from "./RunCode";
import { Picture } from "./Picture";
import { SpeakButton } from "./Speech";
import { Notice, OutcomeNotice, type OutcomeActions } from "./Notice";
import { RichText, Template } from "./Text";
import { FileChip } from "./FileChip";
import { FileCard, ReadGroup, refused, ToolCallView } from "./ToolCall";

const Reply = memo(function Reply({ content, partial }: { content: string; partial?: true | undefined }) {
  const { t } = useI18n();
  const runner = useContext(CodeRunner);
  const shown = useStream(content, !!partial);
  const writing = !!partial || shown < content.length;
  // 写完以后不换掉，正选着的文字才不会丢。
  const live = useRef(writing).current;
  return (
    <div className="msg msg--agent">
      <span className="sr-only">{t("agentLabel")}</span>
      {/* 没写完的代码不能运行。 */}
      <CodeRunner value={writing ? undefined : runner}><Markdown source={writing ? tidy(content.slice(0, shown)) : content} live={live} /></CodeRunner>
    </div>
  );
});

/** 进度卡片：一句说明，下面是每一步。一直在第一次出现的地方，只更新内容。 */
function Plan({ intro, steps, finished }: { intro?: string | undefined; steps: PlanStep[]; /** 顺利结束后，最后一步也打勾。 */ finished: boolean }) {
  const { t } = useI18n();
  const shown = steps.map((step) => finished && step.status === "doing" ? { ...step, status: "done" as const } : step);
  const done = shown.filter((step) => step.status === "done").length;
  return (
    <section className="plan" aria-label={t("planTitle")}>
      <div className="plan__head"><p>{intro ? <RichText text={intro} plain /> : t("planTitle")}</p><span>{done}/{steps.length}</span></div>
      <ol>
        {shown.map(({ title, status }, index) => (
          <li key={index} className={`plan__step plan__step--${status}`} aria-current={status === "doing" ? "step" : undefined}>
            <span className="plan__dot">{status === "done" ? <Check size={11} strokeWidth={3.4} aria-hidden /> : status === "todo" && <CircleDashed size={18} strokeWidth={1.6} aria-hidden />}</span>
            <span><RichText text={title} plain /><span className="sr-only">{t(status === "done" ? "branchDone" : status === "doing" ? "branchRunning" : "stepWaiting")}</span></span>
          </li>
        ))}
      </ol>
    </section>
  );
}

type StepItem = Extract<Item, { kind: "reads" | "call" }>;
type Block = { kind: "steps"; key: string; items: StepItem[] } | Exclude<Item, StepItem> | Extract<Item, { kind: "call" }>;

/** 把挨着的步骤合成一段。被拒绝的调用留在外面。 */
function blocks(items: Item[]): Block[] {
  const out: Block[] = [];
  for (const item of items) {
    if ((item.kind !== "reads" && item.kind !== "call") || (item.kind === "call" && refused(item.call))) { out.push(item); continue; }
    const last = out.at(-1);
    if (last?.kind === "steps") last.items.push(item);
    else out.push({ kind: "steps", key: item.key, items: [item] });
  }
  return out;
}

const callsOf = (item: StepItem): ToolCall[] => item.kind === "reads" ? item.calls : [item.call];

/** 一段步骤。做的时候逐条显示，顺利做完就收成一行，点开还能看全。 */
function Steps({ items, settled }: { items: StepItem[]; settled: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const calls = items.flatMap(callsOf);
  const { foldSteps } = usePrefs();
  const folds = foldSteps && settled && calls.length > 2;
  const failed = calls.filter((call) => call.finished?.isError).length;
  const total = calls.reduce((sum, call) => sum + (call.finished?.ms ?? 0), 0);
  return (
    <div className="stepsblock">
      {folds && (
        <button type="button" className="steps__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="steps__done"><Check size={13} aria-hidden /></span>
          <span>{t("stepsDone", calls.length)}{total >= 1000 && ` · ${formatDuration(total)}`}{failed > 0 && ` · ${t("stepsFailed", failed)}`}</span>
          <ChevronRight size={14} className={open ? "tool__chevron is-open" : "tool__chevron"} aria-hidden />
        </button>
      )}
      {(!folds || open) && (
        <div className="steps__body">
          <div className="toolgroup steps">
            {folds
              ? calls.map((call) => <ToolCallView key={call.callId} call={call} />)
              : items.map((item) => item.kind === "reads" ? <ReadGroup key={item.key} calls={item.calls} /> : <ToolCallView key={item.key} call={item.call} />)}
          </div>
        </div>
      )}
      {calls.map((call) => <Fragment key={call.callId}><FileCard call={call} /><Picture call={call} /></Fragment>)}
    </div>
  );
}

function TimelineItem({ item, settled, actions }: { item: Exclude<Block, { kind: "steps" }>; settled: boolean; actions?: OutcomeActions }) {
  const { t, lang } = useI18n();
  switch (item.kind) {
    case "user": {
      const { text, files } = splitFiles(item.content);
      if (item.trigger?.kind === "goal") return <p className="roundmark"><Target size={13} aria-hidden />{t("goalMark", item.trigger.round, item.trigger.max)}</p>;
      return (
        <div className="msg msg--user">
          <span className="sr-only">{t("userLabel")}</span>
          <div className="msg__body">
            {item.plan && <span className="plantag">{t("cmdPlan")}</span>}
            {splitQuotes(text).map((part, at) => part.quoted ? <blockquote key={at}><RichText text={part.text} /></blockquote> : <p key={at}><RichText text={part.text} /></p>)}
            {files.length > 0 && <div className="filechips">{files.map((path) => <FileChip key={path} path={path} />)}</div>}
          </div>
        </div>
      );
    }
    case "reply": return <Reply content={item.content} partial={item.partial} />;
    case "branches": return item.branches.length > 0 ? <BranchTree branches={item.branches} /> : <div className="toolgroup"><ToolCallView call={item.call} /></div>;
    case "plan": return <Plan intro={item.intro} steps={item.steps} finished={settled} />;
    case "call": return <div className="toolgroup"><ToolCallView call={item.call} /></div>;
    case "warning": return <Notice title={t("warningTitle")} detail={item.text} />;
    case "compacted": return <div className="compacted"><span>{t("contextCompacted", formatTokens(item.before, lang), formatTokens(item.after, lang))}</span></div>;
    case "undone":
      return (
        <div className="toolgroup">
          {item.files.map(({ path, ok }) => (
            <div key={path} className={ok ? "decision" : "decision decision--bad"}>
              <Undo2 size={14} aria-hidden />
              <span><Template name={ok ? "undoDone" : "undoFailed"} args={[path]} code={[0]} /></span>
            </div>
          ))}
        </div>
      );
    case "notice": return <OutcomeNotice status={item.status} error={item.error} actions={actions} />;
  }
}

function CopyReply({ item }: { item?: Item }) {
  return item?.kind === "reply" && <div className="msg__actions"><CopyButton text={item.content} /><SpeakButton text={item.content} /></div>;
}

interface BlocksProps {
  items: Item[];
  /** 这一轮已经结束，步骤可以收起。 */
  settled: boolean;
  actions?: OutcomeActions | undefined;
  /** 换一种方式显示回复。 */
  reply?(content: string): ReactNode;
}

export function Blocks({ items, settled, actions, reply }: BlocksProps) {
  // 中途停下或出错的那一轮不收起，方便看停在哪。
  const folded = settled && items.every((item) => item.kind !== "notice");
  return blocks(items).map((block) => block.kind === "steps" ? <Steps key={block.key} items={block.items} settled={folded} />
    : reply && block.kind === "reply" ? <Fragment key={block.key}>{reply(block.content)}</Fragment>
      : <TimelineItem key={block.key} item={block} settled={folded} actions={actions} />);
}

interface ConversationProps { turns: Turn[]; thinking: boolean; running: boolean; actions?: OutcomeActions }

export function Conversation({ turns, thinking, running, actions }: ConversationProps) {
  const { t } = useI18n();
  return (
    <div role="log" aria-label={t("ariaConversation")}>
      {turns.map((turn, index) => (
        <div key={turn.turnId} className="turn">
          {/* 只有最后一轮的提示带按钮，旧的只留记录。 */}
          <Blocks items={turn.items} settled={!(running && index === turns.length - 1)} actions={index === turns.length - 1 ? actions : undefined} />
          {(index < turns.length - 1 || actions) && <CopyReply item={turn.items.at(-1)} />}
          {thinking && index === turns.length - 1 && (
            <div className="thinking"><span className="swim"><Logo size={26} /></span><span className="shimmer">{t("thinking")}</span></div>
          )}
        </div>
      ))}
    </div>
  );
}
