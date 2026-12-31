import type { Lang } from "../i18n/messages";

export const RATES = [1, 1.25, 1.5, 1.75, 2] as const;
export type Rate = typeof RATES[number];
export interface Speaking { text: string; playing: boolean; /** 读到第几句，从 0 数。 */ at: number; total: number; problem?: boolean }
export interface SpeechState { rate: Rate; voice: string | undefined; now: Speaking | undefined }

const MASK = /\[\[[\w-]+:\d+:[^\]\s]+\]\]/g;

/** 把 Markdown 变成念得出来的话。代码不念，网址只说是链接。 */
export function spoken(markdown: string, lang: Lang): string {
  const say = (zh: string, en: string) => lang === "zh" ? zh : en;
  return markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]*\s*$|$(?![\s\S]))/gm, () => say("（这里有一段代码。）\n", "(Code left out.)\n"))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<?https?:\/\/[^\s>)，。；]+>?/g, say("链接", "link"))
    .replace(MASK, say("已遮住的内容", "hidden details"))
    .replace(/^[ \t]*\|?[ \t:|-]*-{2,}[ \t:|-]*\|?[ \t]*\n?$/gm, "")
    .replace(/^[ \t]*\|(.+)\|[ \t]*$/gm, (_, row: string) => row.split("|").map((cell) => cell.trim()).filter(Boolean).join(say("，", ", ")) + say("。", "."))
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+(\[[ xX]\]\s+)?)/gm, "").replace(/^\s*([-*_]\s*){3,}$/gm, "")
    .replace(/(\*\*|__|~~|`+)/g, "").replace(/(^|[\s（(])[*_](\S[^*_\n]*?)[*_](?=[\s）).,，。！？!?;；:：]|$)/g, "$1$2")
    .replace(/\n{2,}/g, "\n").trim();
}

/** 一句一句念：换速度、暂停都从当前位置接着来，也不会因为一段太长被系统掐断。 */
export function sentences(text: string): string[] {
  return text.split("\n").flatMap((line) => line.match(/[^。！？!?；;]+?(?:[。！？!?；;]+["”’）)]*|\.(?=\s)|$)/g) ?? [])
    .flatMap((part) => part.length > 160 ? part.match(/.{1,140}(?:[，,、：:\s]|$)|.{1,160}/gu) ?? [] : [part])
    .map((part) => part.trim()).filter((part) => /[\p{L}\p{N}]/u.test(part));
}

const chinese = (text: string) => (text.match(/\p{Script=Han}/gu)?.length ?? 0) * 4 > text.replace(/\s/g, "").length;

/** 能念这种语言的声音，好听的排前面。 */
export function voicesFor(text: string, voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const want = chinese(text) ? /^zh[-_]?(Hans|CN)?/i : /^en[-_]/i;
  const score = ({ name, lang }: SpeechSynthesisVoice) =>
    (/premium|高音质/i.test(name) ? 8 : /enhanced|优化音质/i.test(name) ? 6 : 0) + (/^zh[-_]CN/i.test(lang) || /^en[-_]US/i.test(lang) ? 2 : 0) + (/tingting|婷婷|samantha/i.test(name) ? 1 : 0);
  return voices.filter(({ lang, localService }) => localService && want.test(lang)).sort((a, b) => score(b) - score(a));
}

const KEY = "speech";
function saved(): Pick<SpeechState, "rate" | "voice"> {
  try {
    const { rate, voice } = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { rate?: unknown; voice?: unknown };
    return { rate: RATES.find((item) => item === rate) ?? 1, voice: typeof voice === "string" ? voice : undefined };
  } catch {
    return { rate: 1, voice: undefined };
  }
}

/** 整个窗口只有一个声音。点另一条回答，就换成念那一条。 */
export function createSpeaker(synth: SpeechSynthesis | undefined, make: (text: string) => SpeechSynthesisUtterance = (text) => new SpeechSynthesisUtterance(text)) {
  let state: SpeechState = { ...saved(), now: undefined };
  let parts: string[] = [];
  /** 当前这句念到第几个字。 */
  let offset = 0;
  /** 每次重新开口加一，被打断的那句再来消息就不理。 */
  let run = 0;
  // 不留着的话，正在念的那句会被回收，念完也收不到通知。
  const kept = new Set<SpeechSynthesisUtterance>();
  const listeners = new Set<() => void>();
  const set = (next: Partial<SpeechState>) => { state = { ...state, ...next }; for (const listener of listeners) listener(); };
  const update = (next: Partial<Speaking>) => { if (state.now) set({ now: { ...state.now, ...next } }); };
  const remember = () => { try { localStorage.setItem(KEY, JSON.stringify({ rate: state.rate, voice: state.voice })); } catch { /* 存不下就只在这次有效。 */ } };

  function speak() {
    const mine = ++run;
    synth?.cancel();
    const { now } = state;
    if (!now?.playing || !synth) return;
    const part = parts[now.at];
    if (part === undefined) return set({ now: undefined });
    const from = offset;
    const line = make(part.slice(from));
    kept.clear();
    kept.add(line);
    const usable = voicesFor(part, synth.getVoices());
    const voice = usable.find(({ voiceURI }) => voiceURI === state.voice) ?? usable[0];
    if (voice) line.voice = voice;
    line.lang = voice?.lang ?? (chinese(part) ? "zh-CN" : "en-US");
    line.rate = state.rate;
    line.onboundary = (event) => { if (mine === run) offset = from + event.charIndex; };
    line.onend = () => {
      if (mine !== run) return;
      offset = 0;
      update({ at: now.at + 1 });
      speak();
    };
    line.onerror = () => { if (mine === run) update({ playing: false, problem: true }); };
    synth.speak(line);
  }
  return {
    get: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    voices: (text: string) => synth ? voicesFor(text, synth.getVoices()) : [],
    start(text: string, lang: Lang) {
      parts = sentences(spoken(text, lang));
      offset = 0;
      set({ now: { text, playing: parts.length > 0 && !!synth, at: 0, total: parts.length, ...(!(parts.length && synth) && { problem: true }) } });
      speak();
    },
    toggle() { update({ playing: !state.now?.playing, problem: false }); speak(); },
    stop() { set({ now: undefined }); speak(); },
    setRate(rate: Rate) { set({ rate }); remember(); if (state.now?.playing) speak(); },
    setVoice(voice: string) { set({ voice }); remember(); if (state.now?.playing) speak(); },
  };
}
export type Speaker = ReturnType<typeof createSpeaker>;
