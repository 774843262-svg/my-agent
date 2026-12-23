import { LoaderCircle, Undo2 } from "lucide-react";
import { memo } from "react";
import { useI18n } from "../i18n/I18nContext";
import type { Item, Turn } from "../lib/timeline";
import { CopyButton } from "./CodeBlock";
import { Markdown } from "./Markdown";
import { Notice, OutcomeNotice, type OutcomeActions } from "./Notice";
import { RichText, Template } from "./Text";
import { ReadGroup, ToolCallView } from "./ToolCall";

const Reply = memo(function Reply({ content }: { content: string }) {
  const { t } = useI18n();
  return (
    <div className="msg msg--agent">
      <span className="sr-only">{t("agentLabel")}</span>
      <Markdown source={content} />
    </div>
  );
});

function TimelineItem({ item, actions }: { item: Item; actions?: OutcomeActions }) {
  const { t } = useI18n();
  switch (item.kind) {
    case "user":
      return (
        <div className="msg msg--user">
          <span className="sr-only">{t("userLabel")}</span>
          <div className="msg__body"><RichText text={item.content} /></div>
        </div>
      );
    case "reply": return <Reply content={item.content} />;
    case "reads": return <ReadGroup calls={item.calls} />;
    case "call": return <div className="toolgroup"><ToolCallView call={item.call} /></div>;
    case "warning": return <Notice title={t("warningTitle")} detail={item.text} />;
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
  return item?.kind === "reply" && <div className="msg__actions"><CopyButton text={item.content} /></div>;
}

interface ConversationProps { turns: Turn[]; thinking: boolean; actions?: OutcomeActions }

export function Conversation({ turns, thinking, actions }: ConversationProps) {
  const { t } = useI18n();
  return (
    <div role="log" aria-label={t("ariaConversation")}>
      {turns.map((turn, index) => (
        <div key={turn.turnId} className="turn">
          {turn.items.map((item) => (
            // 只有最后一轮的提示带按钮，旧的只留记录。
            <TimelineItem key={item.key} item={item} actions={index === turns.length - 1 ? actions : undefined} />
          ))}
          {(index < turns.length - 1 || actions) && <CopyReply item={turn.items.at(-1)} />}
          {thinking && index === turns.length - 1 && (
            <div className="thinking"><LoaderCircle size={14} className="spin" aria-hidden /><span className="shimmer">{t("thinking")}</span></div>
          )}
        </div>
      ))}
    </div>
  );
}
