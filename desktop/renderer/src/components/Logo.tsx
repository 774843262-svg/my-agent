import { useMemo, useRef } from "react";
import icon from "../assets/shark.png";
import { useFrames } from "../hooks/useFrames";
import { createShark } from "../lib/shark";

export function Logo({ size }: { size: number }) {
  return <img className="logo" src={icon} width={size} height={size} alt="" draggable={false} />;
}

const SIZE = 184;

/** 首页的流光鲨鱼。鼠标靠近时光点会让开。 */
export function Shark() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<{ x: number; y: number }>(undefined);
  // 按屏幕的实际像素画，边缘才清楚。
  const scale = window.devicePixelRatio || 1;
  const draw = useMemo(() => createShark(Math.round(SIZE * scale)), [scale]);
  useFrames(canvas, true, (ctx, time, dt) => {
    ctx.scale(1 / scale, 1 / scale);
    draw(ctx, time, dt, pointer.current);
  });
  return (
    <canvas
      ref={canvas}
      className="shark"
      aria-hidden
      onPointerMove={({ nativeEvent: { offsetX, offsetY } }) => { pointer.current = { x: offsetX * scale, y: offsetY * scale }; }}
      onPointerLeave={() => { pointer.current = undefined; }}
    />
  );
}
