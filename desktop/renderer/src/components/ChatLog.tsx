import { AlarmClock } from "lucide-react";
import { memo } from "react";
import { useI18n } from "../i18n/I18nContext";
import { bubbles } from "../lib/bubbles";
import { splitQuotes } from "../lib/quotes";
import { splitFiles } from "../lib/files";
import { formatWhen } from "../lib/format";
import type { Item, Turn } from "../lib/timeline";
import { Avatar } from "./Logo";
import { BuddyFace } from "./Buddy";
import { Blocks } from "./Conversation";
import { FileChip } from "./FileChip";
import { Markdown } from "./Markdown";
import { SpeakButton } from "./Speech";
import { RichText } from "./Text";

const GAP_MS = 20 * 60_000;

const Said = memo(function Said({ content }: { content: string }) {
  return bubbles(content).map((part, index) => <div key={index} className="bubble"><Markdown source={part} /></div>);
});

function User({ item, avatar }: { item: Extract<Item, { kind: "user" }>; avatar: string | undefined }) {
  const { t } = useI18n();
  const { text, files } = splitFiles(item.content);
  return (
    <div className="chat__mine">
      <span className="sr-only">{t("userLabel")}</span>
      <div className="chat__stack">
        {text && <div className="bubble bubble--mine">{splitQuotes(text).map((part, at) => part.quoted ? <blockquote key={at}><RichText text={part.text} /></blockquote> : <p key={at}><RichText text={part.text} /></p>)}</div>}
        {files.length > 0 && <div className="filechips">{files.map((path) => <FileChip key={path} path={path} />)}</div>}
      </div>
      {avatar && <Avatar src={avatar} size={26} />}
    </div>
  );
}

interface ChatLogProps { turns: Turn[]; running: boolean; waiting: boolean; avatar: string | undefined; name: string; onRetry(text: string): void }

/** 像聊天软件那样显示：两边头像、分开的气泡、隔久了标时间。 */
export function ChatLog({ turns, running, waiting, avatar, name, onRetry }: ChatLogProps) {
  const { t, lang } = useI18n();
  return (
    <div className="chat" role="log" aria-label={t("ariaConversation")}>
      {turns.map((turn, index) => {
        const user = turn.items.find((item) => item.kind === "user");
        const trigger = user?.trigger;
        const rest = turn.items.filter((item) => item !== user);
        const latest = index === turns.length - 1;
        const typing = running && latest && !waiting && rest.at(-1)?.kind !== "reply";
        const gap = Date.parse(turn.at) - Date.parse(turns[index - 1]?.at ?? "1970") > GAP_MS;
        return (
          <section key={turn.turnId} className="chat__turn">
            {gap && <time className="chat__time">{formatWhen(Date.parse(turn.at), lang)}</time>}
            {trigger?.kind === "task" && <p className="chat__due"><AlarmClock size={13} aria-hidden /><RichText text={t("buddyDue", trigger.title)} plain /></p>}
            {user && !trigger && <User item={user} avatar={avatar} />}
            {(rest.length > 0 || typing) && (
              <div className="chat__theirs">
                <BuddyFace size={30} still />
                <div className="chat__stack">
                  <span className="sr-only">{name}</span>
                  <Blocks
                    items={rest}
                    settled={!(running && latest)}
                    actions={latest && !running && user && !trigger ? { onRetry: () => onRetry(user.content), onContinue: () => onRetry(t("continuePrompt")) } : undefined}
                    reply={(content) => <Said content={content} />}
                  />
                  {!(running && latest) && rest.at(-1)?.kind === "reply" && <div className="chat__speak"><SpeakButton text={(rest.at(-1) as Extract<Item, { kind: "reply" }>).content} /></div>}
                  {typing && <div className="bubble bubble--typing" role="status" aria-label={t("buddyThinking")}><i /><i /><i /></div>}
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
