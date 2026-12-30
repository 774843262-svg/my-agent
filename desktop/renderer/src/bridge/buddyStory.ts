import type { Lang } from "../i18n/messages";
import type { StoryContext } from "./storyContext";
import type { AgentEvent, StoredEvent } from "./types";

export const BUDDY_ID = "s-buddy";

/** 演示用的聊天记录：聊过一次，第二天早上跑了定时任务。 */
export function buddyHistory(lang: Lang): StoredEvent[] {
  const say = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const at = (hours: number, minutes = 0) => new Date(Date.now() - hours * 3_600_000 + minutes * 60_000).toISOString();
  const turn = (ts: string, turnId: string, user: Partial<Extract<AgentEvent, { type: "user" }>>, reply: string): StoredEvent[] => [
    { ts, event: { type: "user", turnId, content: "", ...user } }, { ts, event: { type: "reply", turnId, content: reply } }, { ts, event: { type: "turn_finished", turnId, status: "done", tokens: 800 } },
  ];
  return [
    ...turn(at(14), "b1", { content: say("今天开会，我的方案被同事抢着讲了，领导还夸他", "A coworker pitched my idea in the meeting today and got praised for it") },
      say("这人不讲究。你熬出来的东西，他张嘴就拿去领赏了。\n\n不过现在要紧的不是生气，是让领导知道源头在你这儿。明天把完整方案发出去，抄送他，就写“昨天会上提到的方案，细节我整理好了”。谁做的，一眼就看出来。",
        "That's low. You did the work and they collected the applause.\n\nWhat matters now is that your boss learns where it came from. Send the full write-up tomorrow and copy them in: “Here are the details of the plan from yesterday.” It will be obvious whose it is.")),
    ...turn(at(1), "b2", { content: say("看看项目文件夹里有没有新的待办文件，列给我", "List any new to-do files in my project"), trigger: { kind: "task", title: say("看看有没有新待办", "Check for new to-dos") } },
      say("看过了，多了一个：`待办/周五发布.md`，里面有 3 件事没勾。\n\n第二件写着“等测试环境”，这个会卡住后面，今天先催一下。", "Checked. One new file: `todo/friday-release.md`, with 3 open items.\n\nThe second one says “waiting for the test server”. That blocks the rest, so chase it today.")),
  ];
}

/** 演示用的回复，先一个字一个字出来。 */
export async function buddyStory({ turnId, emit, wait, pick, finish }: StoryContext) {
  const reply = pick("这事别急着点头。对方催得越紧，越说明条件对他有利。\n\n先问清楚一件事：不答应的话，你最坏会损失什么？", "Don't say yes yet. The harder they push, the better the deal is for them.\n\nAsk yourself one thing: what's the worst you lose by saying no?");
  await wait(500);
  for (const share of [0.3, 0.6]) {
    emit({ type: "reply_partial", turnId, content: reply.slice(0, Math.round(reply.length * share)) });
    await wait(120);
  }
  emit({ type: "reply", turnId, content: reply });
  finish("done", 860);
}
