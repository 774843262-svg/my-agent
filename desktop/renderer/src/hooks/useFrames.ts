import { useEffect, useRef, type RefObject } from "react";

type Draw = (ctx: CanvasRenderingContext2D, time: number, dt: number) => void;

/** 在画布上逐帧绘制。窗口失去焦点时停下省电；系统要求减少动态效果时只画一帧静止画面。 */
export function useFrames(canvas: RefObject<HTMLCanvasElement | null>, active: boolean, draw: Draw): void {
  const latest = useRef(draw);
  useEffect(() => { latest.current = draw; });
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!active || !element || !ctx) return;
    let frame = 0;
    let last = 0;
    let time = 0;
    const paint = (dt: number) => {
      const scale = window.devicePixelRatio || 1;
      const width = Math.round(element.clientWidth * scale);
      const height = Math.round(element.clientHeight * scale);
      if (element.width !== width || element.height !== height) Object.assign(element, { width, height });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      latest.current(ctx, time += dt, dt);
    };
    const loop = (now: number) => {
      paint(last ? Math.min(0.05, (now - last) / 1000) : 0);
      last = now;
      frame = requestAnimationFrame(loop);
    };
    const stop = () => { cancelAnimationFrame(frame); frame = 0; last = 0; };
    const start = () => { if (!frame) frame = requestAnimationFrame(loop); };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (let i = 0; i < 30; i++) paint(1 / 30);
      return;
    }
    start();
    window.addEventListener("focus", start);
    window.addEventListener("blur", stop);
    return () => {
      stop();
      window.removeEventListener("focus", start);
      window.removeEventListener("blur", stop);
    };
  }, [active, canvas]);
}
