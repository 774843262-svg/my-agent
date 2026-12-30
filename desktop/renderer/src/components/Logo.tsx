import { useEffect, useRef } from "react";
import icon from "../assets/shark.png";
import { runFrames } from "../hooks/useFrames";
import { createOcean } from "../lib/ocean";
import { createSea } from "../lib/sea";

export function Logo({ size }: { size: number }) {
  return <img className="logo" src={icon} width={size} height={size} alt="" draggable={false} />;
}

/** 用户自己的头像，没选过就用应用图标。 */
export function Avatar({ src, size }: { src: string | undefined; size: number }) {
  return src ? <img className="avatar" src={src} width={size} height={size} alt="" draggable={false} /> : <Logo size={size} />;
}

/** 铺满首页的小海。只是背景，不挡点击；显卡用不了时就不显示。 */
export function Sea() {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 画布每次新建：交还过的 WebGL 画面不能再用。
    const canvas = document.createElement("canvas");
    const ocean = createOcean(canvas);
    if (!ocean) return;
    holder.current!.append(canvas);
    const sea = createSea();
    const stop = runFrames((time, dt) => {
      const { clientWidth, clientHeight } = canvas;
      if (clientWidth && clientHeight) ocean.draw(sea.step(clientWidth, clientHeight, time, dt), clientWidth, clientHeight, window.devicePixelRatio || 1, time);
    });
    return () => { stop(); ocean.dispose(); canvas.remove(); };
  }, []);
  return <div ref={holder} className="sea" aria-hidden />;
}
