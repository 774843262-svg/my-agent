import { useRef, type CSSProperties } from "react";
import type { Thinking } from "../bridge/types";
import { useFrames } from "../hooks/useFrames";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";

export const LEVEL_LABELS: Record<Thinking, MessageKey> = { off: "thinkingOff", low: "thinkingLow", high: "thinkingHigh", max: "thinkingMax" };
const HINTS: Record<Thinking, MessageKey> = { off: "thinkingOffHint", low: "thinkingLowHint", high: "thinkingHighHint", max: "thinkingMaxHint" };
/** 强度越高，粒子越多、流得越快。 */
const FLOW: Record<Thinking, { count: number; speed: number }> = {
  off: { count: 0, speed: 0 }, low: { count: 14, speed: 26 }, high: { count: 34, speed: 58 }, max: { count: 70, speed: 110 },
};
const SEEDS = Array.from({ length: FLOW.max.count }, () => ({ x: Math.random() * 260, y: Math.random(), pace: 0.5 + Math.random(), size: 0.6 + Math.random() * 1.1, phase: Math.random() * 7 }));

interface EffortSliderProps { levels: Thinking[]; level: Thinking; active: boolean; onChange(level: Thinking): void }

export function EffortSlider({ levels, level, active, onChange }: EffortSliderProps) {
  const { t } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const speed = useRef(0);
  const index = Math.max(0, levels.indexOf(level));

  useFrames(canvas, active && level !== "off", (ctx, time, dt) => {
    const { clientWidth: width, clientHeight: height } = ctx.canvas;
    const { count, speed: target } = FLOW[level];
    speed.current += (target - speed.current) * Math.min(1, dt * 5);
    ctx.lineCap = "round";
    ctx.strokeStyle = "#FFFFFF";
    for (const dot of SEEDS.slice(0, count)) {
      dot.x += speed.current * dot.pace * dt;
      if (dot.x > width + 12) dot.x = -12;
      const y = height * (0.14 + 0.72 * dot.y) + Math.sin(time * 2 + dot.phase) * 1.4;
      ctx.globalAlpha = 0.3 + 0.6 * Math.abs(Math.sin(time * 1.7 + dot.phase));
      ctx.lineWidth = dot.size * 1.5;
      ctx.beginPath();
      ctx.moveTo(dot.x, y);
      ctx.lineTo(dot.x - speed.current * dot.pace * 0.11, y);
      ctx.stroke();
    }
  });

  return (
    <div className={`effort effort--${level}`}>
      <div className="effort__head"><strong>{t(LEVEL_LABELS[level])}</strong><span>{t(HINTS[level])}</span></div>
      <div className="effort__slider" style={{ "--at": index / (levels.length - 1) } as CSSProperties}>
        <span className="effort__dots" aria-hidden>{levels.map((item) => <i key={item} />)}</span>
        <span className="effort__fill" aria-hidden><canvas ref={canvas} /></span>
        <span className="effort__knob" aria-hidden />
        <input
          type="range"
          min={0}
          max={levels.length - 1}
          step={1}
          value={index}
          aria-label={t("thinkingLabel")}
          aria-valuetext={t(LEVEL_LABELS[level])}
          onChange={(event) => onChange(levels[Number(event.target.value)] ?? "off")}
        />
      </div>
    </div>
  );
}
