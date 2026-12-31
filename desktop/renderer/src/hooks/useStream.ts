import { useEffect, useRef, useState } from "react";
import { advance } from "../lib/stream";

export const still = () => document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 打开时已经写了很多，就从那里接着来，不从头放一遍。 */
const FRESH = 240;

/** 模型一段一段地给，这里匀开了显示。返回现在显示到第几个字。 */
export function useStream(content: string, writing: boolean): number {
  const [shown, setShown] = useState(() => writing && content.length <= FRESH && !still() ? 0 : content.length);
  const at = useRef(shown);
  const seen = useRef(content);
  useEffect(() => {
    // 模型重新写了一遍，从不一样的地方接着。
    if (!content.startsWith(seen.current.slice(0, Math.floor(at.current)))) at.current = 0;
    seen.current = content;
    if (still()) at.current = content.length;
    setShown(Math.floor(at.current));
    if (at.current >= content.length) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      // 很长的回答每次都要重新排一遍，隔开一点。
      if (now - last >= Math.min(80, content.length / 400)) {
        at.current = advance(at.current, content.length, now - last, writing);
        last = now;
        setShown(Math.floor(at.current));
      }
      if (at.current < content.length) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [content, writing]);
  return Math.min(shown, content.length);
}
