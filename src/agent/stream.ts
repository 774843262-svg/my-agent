import type { ChatRequest } from "../llm/types.ts";
import type { Agent } from "./loop.ts";

// The local screen is trusted, so text is shown as it arrives. History and storage are masked separately.
export function streamReply({ events }: Agent) {
  let thinking = false;
  let shown = false;
  return {
    delta(delta: Parameters<NonNullable<ChatRequest["onDelta"]>>[0]) {
      if ("reasoning" in delta) {
        if (!thinking) events.thinking?.();
        thinking = true;
      } else if (delta.content && events.reply_delta) {
        shown = true;
        events.reply_delta(delta.content);
      }
    },
    restart() {
      thinking = shown = false;
      events.restart?.();
    },
    end(content?: string | null) {
      if (content && !shown) (events.reply_delta ?? events.reply)(content);
      events.replyEnd?.();
    },
  };
}
