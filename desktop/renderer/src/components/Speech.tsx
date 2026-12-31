import { Pause, Play, Square, Volume2 } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useI18n } from "../i18n/I18nContext";
import { createSpeaker, RATES } from "../lib/speech";

const speaker = createSpeaker(globalThis.speechSynthesis);

/** 离开这个会话时不再念。 */
export const stopSpeaking = () => { if (speaker.get().now) speaker.stop(); };

/** 朗读一条回答。念的时候展开成一条小播放器：暂停、停止、倍速和声音。 */
export function SpeakButton({ text }: { text: string }) {
  const { t, lang } = useI18n();
  const { now, rate, voice } = useSyncExternalStore(speaker.subscribe, speaker.get);
  const mine = now?.text === text ? now : undefined;
  // 系统的声音列表要等一下才有。
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!mine) return;
    const update = () => refresh((count) => count + 1);
    speechSynthesis.addEventListener("voiceschanged", update);
    return () => speechSynthesis.removeEventListener("voiceschanged", update);
  }, [mine === undefined]);
  if (!mine) return <button type="button" className="btn btn--ghost btn--sm" onClick={() => speaker.start(text, lang)}><Volume2 size={14} aria-hidden /><span>{t("speak")}</span></button>;
  const voices = speaker.voices(text);
  return (
    <div className="speech" role="group" aria-label={t("speak")}>
      <button type="button" className="speech__play" aria-label={t(mine.playing ? "speakPause" : "speakResume")} title={t(mine.playing ? "speakPause" : "speakResume")} onClick={speaker.toggle}>{mine.playing ? <Pause size={13} fill="currentColor" aria-hidden /> : <Play size={13} fill="currentColor" aria-hidden />}</button>
      {mine.problem ? <span className="speech__problem" role="alert">{t("speakFailed")}</span> : <progress max={mine.total} value={mine.at} aria-label={t("speakProgress", Math.min(mine.at + 1, mine.total), mine.total)} />}
      <div className="speech__rates" role="radiogroup" aria-label={t("speakRate")}>
        {RATES.map((item) => <button key={item} type="button" role="radio" aria-checked={item === rate} onClick={() => speaker.setRate(item)}>{item}×</button>)}
      </div>
      {voices.length > 1 && (
        <select className="speech__voice" aria-label={t("speakVoice")} title={t("speakVoice")} value={voices.some(({ voiceURI }) => voiceURI === voice) ? voice : voices[0]!.voiceURI} onChange={(event) => speaker.setVoice(event.target.value)}>
          {voices.map(({ voiceURI, name }) => <option key={voiceURI} value={voiceURI}>{name}</option>)}
        </select>
      )}
      <button type="button" className="btn btn--ghost btn--sm" onClick={speaker.stop}><Square size={10} fill="currentColor" aria-hidden /><span>{t("speakStop")}</span></button>
    </div>
  );
}
