import { useMemo, useRef } from "react";
import icon from "../assets/shark.png";
import { useFrames } from "../hooks/useFrames";
import { createSea } from "../lib/sea";

export function Logo({ size }: { size: number }) {
  return <img className="logo" src={icon} width={size} height={size} alt="" draggable={false} />;
}

/** 铺满首页的小海。只是背景，不挡点击；系统要求减少动态效果时停在一帧。 */
export function Sea() {
  const canvas = useRef<HTMLCanvasElement>(null);
  // 按屏幕的实际像素画，边缘才清楚。
  const scale = window.devicePixelRatio || 1;
  const sea = useMemo(() => createSea(scale), [scale]);
  useFrames(canvas, true, (ctx, time, dt) => sea.draw(ctx, canvas.current!.clientWidth, canvas.current!.clientHeight, time, dt));
  return <canvas ref={canvas} className="sea" aria-hidden />;
}
