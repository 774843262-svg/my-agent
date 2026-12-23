import { useMemo, useRef } from "react";
import icon from "../assets/shark.png";
import { useFrames } from "../hooks/useFrames";
import { createShark } from "../lib/shark";

export function Logo({ size }: { size: number }) {
  return <img className="logo" src={icon} width={size} height={size} alt="" draggable={false} />;
}

const SCALE = 1.75;

/** 首页的粒子鲨鱼。鼠标靠近时粒子会散开。 */
export function Shark() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<{ x: number; y: number }>(undefined);
  const draw = useMemo(() => createShark(), []);
  useFrames(canvas, true, (ctx, time, dt) => {
    ctx.translate(24, 0);
    ctx.scale(SCALE, SCALE);
    draw(ctx, time, dt, { dark: document.documentElement.dataset["theme"] === "dark", pointer: pointer.current });
  });
  return (
    <canvas
      ref={canvas}
      className="shark"
      aria-hidden
      onPointerMove={({ nativeEvent: { offsetX, offsetY } }) => { pointer.current = { x: (offsetX - 24) / SCALE, y: offsetY / SCALE }; }}
      onPointerLeave={() => { pointer.current = undefined; }}
    />
  );
}
