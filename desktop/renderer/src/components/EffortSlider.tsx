import { useRef, type CSSProperties } from "react";
import type { Thinking } from "../bridge/types";
import { useFrames } from "../hooks/useFrames";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";

export const LEVEL_LABELS: Record<Thinking, MessageKey> = { off: "thinkingOff", low: "thinkingLow", high: "thinkingHigh", max: "thinkingMax" };
const HINTS: Record<Thinking, MessageKey> = { off: "thinkingOffHint", low: "thinkingLowHint", high: "thinkingHighHint", max: "thinkingMaxHint" };
/** 强度越高，颜色越浓、光流得越快、光点越多。 */
const FLOW: Record<Thinking, { colors: readonly string[]; speed: number; count: number }> = {
  off: { colors: [], speed: 0, count: 0 },
  low: { colors: ["#4AA6FF", "#8BE4FF", "#3C8DFF"], speed: 0.45, count: 7 },
  high: { colors: ["#2A62FF", "#1FC3FF", "#5B6BFF"], speed: 0.9, count: 13 },
  max: { colors: ["#6C4BFF", "#E858FF", "#2E9BFF", "#FF6FB5"], speed: 1.7, count: 22 },
};
const SEEDS = Array.from({ length: FLOW.max.count }, () => ({ x: Math.random() * 260, y: Math.random(), pace: 0.5 + Math.random(), size: 1.6 + Math.random() ** 2 * 3.4, phase: Math.random() * 7 }));

/** 一团边缘柔和的光。 */
function glow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, alpha: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const light = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  light.addColorStop(0, color);
  light.addColorStop(1, color + "00");
  ctx.globalAlpha = alpha;
  ctx.fillStyle = light;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

interface EffortSliderProps { levels: Thinking[]; level: Thinking; active: boolean; onChange(level: Thinking): void }

export function EffortSlider({ levels, level, active, onChange }: EffortSliderProps) {
  const { t } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const speed = useRef(0);
  const tide = useRef(20);
  const index = Math.max(0, levels.indexOf(level));

  useFrames(canvas, active && level !== "off", (ctx, _, dt) => {
    const { clientWidth: width, clientHeight: height } = ctx.canvas;
    const { colors, speed: target, count } = FLOW[level];
    speed.current += (target - speed.current) * Math.min(1, dt * 4);
    const t = (tide.current += dt * speed.current);
    ctx.fillStyle = colors[0]!;
    ctx.fillRect(0, 0, width, height);
    // 几团颜色慢慢流过，互相融在一起。
    for (let i = 0; i < 6; i++) {
      const x = ((i * 58 + t * (26 + (i % 3) * 9)) % (width + 140)) - 70;
      glow(ctx, x, height * (0.5 + 0.38 * Math.sin(t * 0.9 + i * 2.1)), 62, height * 0.95, colors[(i + 1) % colors.length]!, 0.85);
    }
    // 液体里的光带。
    ctx.globalCompositeOperation = "soft-light";
    for (let i = 0; i < 3; i++) glow(ctx, ((i * 96 + t * 62) % (width + 120)) - 60, height * 0.4, 44, height * 0.8, "#FFFFFF", 0.9);
    ctx.globalCompositeOperation = "source-over";
    // 近大远小的光点，越大越柔。
    for (const dot of SEEDS.slice(0, count)) {
      dot.x += speed.current * dot.pace * 34 * dt;
      if (dot.x > width + 10) dot.x = -10;
      const y = height * (0.2 + 0.6 * dot.y) + Math.sin(t * 1.6 + dot.phase) * 2.4;
      const twinkle = 0.45 + 0.4 * Math.sin(t * 2 + dot.phase);
      glow(ctx, dot.x, y, dot.size * 1.9, dot.size * 1.9, "#FFFFFF", twinkle * 0.75);
      glow(ctx, dot.x, y, dot.size * 0.7, dot.size * 0.7, "#FFFFFF", twinkle);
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
