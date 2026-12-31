import { useCallback, useEffect, useState } from "react";
import type { AgentBridge, StoredEvent } from "../bridge/types";
import type { Lang } from "../i18n/messages";

interface SessionState { events: StoredEvent[]; status: "loading" | "ready" | "failed" }

const keyOf = (stored: StoredEvent) => stored.ts + JSON.stringify(stored.event);

const EMPTY = { kind: "tool", name: "", detail: "" } as const;
const TEMPORARY = new Set(["reply_partial", "approval_requested", "question_requested", "modes", "queue", "origins"]);

// 审批里有真实内容，决定之后就从界面的记录里抹掉。正在生成的文字只保留最新一份。
export function appendEvent(events: StoredEvent[], stored: StoredEvent): StoredEvent[] {
  const { event } = stored;
  let next = events;
  if (event.type === "reply" || event.type === "reply_partial" || event.type === "turn_finished") {
    next = next.filter((item) => item.event.type !== "reply_partial");
  }
  if (event.type === "tool_decided" || event.type === "turn_finished") {
    next = next.map((item) => item.event.type === "approval_requested" && (event.type === "turn_finished" || item.event.callId === event.callId)
      ? { ...item, event: { ...item.event, action: EMPTY } } : item);
  }
  return [...next, stored];
}

// 先订阅再读取存档：读取期间到达的事件不会丢，合并时去掉重复的。
export function useSession(bridge: Pick<AgentBridge, "loadSession" | "subscribe">, id: string, lang: Lang, onChange: () => void) {
  const [state, setState] = useState<SessionState>({ events: [], status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ events: [], status: "loading" });
    const unsubscribe = bridge.subscribe(id, (stored) => {
      setState((prev) => ({ ...prev, events: appendEvent(prev.events, stored) }));
      if (stored.event.type === "user" || stored.event.type === "turn_finished") onChange();
    });
    bridge.loadSession(id).then(
      (stored) => {
        if (!active) return;
        const seen = new Set(stored.map(keyOf));
        setState((prev) => ({
          // 存档里已经带着还没结束的审批、提问和半截回复，先到的那些是旧的。
          events: prev.events.filter((item) => !seen.has(keyOf(item)) && !TEMPORARY.has(item.event.type)).reduce(appendEvent, stored),
          status: "ready",
        }));
      },
      () => { if (active) setState((prev) => ({ ...prev, status: "failed" })); },
    );
    return () => { active = false; unsubscribe(); };
  }, [bridge, id, lang, attempt, onChange]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { ...state, reload };
}
