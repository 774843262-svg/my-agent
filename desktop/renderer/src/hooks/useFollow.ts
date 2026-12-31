import { useEffect, useRef, useState } from "react";
import { still } from "./useStream";

/** 停在底部时跟着新内容平滑地往下走，用户往上翻了就不动。ready 是滚动区域在不在。 */
export function useFollow(ready: boolean) {
  const scroller = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  const stick = useRef(true);
  /** 上次放到的位置。 */
  const placed = useRef(0);
  const frame = useRef(0);

  const rest = (element: HTMLElement) => element.scrollHeight - element.scrollTop - element.clientHeight;
  // 滚动的通知要晚一点才到。位置变高了又没到底，就是用户刚往上翻了。
  const lifted = (element: HTMLElement) => element.scrollTop < placed.current - 1 && rest(element) > 1;
  const halt = () => { cancelAnimationFrame(frame.current); frame.current = 0; };
  const toEnd = () => {
    const element = scroller.current;
    if (!element) return;
    halt();
    stick.current = true;
    element.scrollTop = element.scrollHeight;
    placed.current = element.scrollTop;
    setAtEnd(true);
  };
  const glide = () => {
    frame.current = 0;
    const element = scroller.current;
    if (!element) return;
    if (lifted(element)) { stick.current = false; return; }
    const left = rest(element);
    if (left > 1) {
      element.scrollTop += Math.max(1, left * 0.2);
      frame.current = requestAnimationFrame(glide);
    }
    placed.current = element.scrollTop;
  };
  const follow = () => {
    const element = scroller.current;
    if (!element) return;
    if (lifted(element)) { stick.current = false; halt(); }
    if (!stick.current) return setAtEnd(rest(element) < 40);
    // 刚打开，或者一下多出很多，直接到底。
    if (!placed.current || rest(element) > element.clientHeight || still()) toEnd();
    else if (!frame.current) glide();
  };
  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    if (lifted(element)) { stick.current = false; halt(); }
    else if (rest(element) < 40) stick.current = true;
    else if (!frame.current) stick.current = false;
    placed.current = element.scrollTop;
    setAtEnd(stick.current || rest(element) < 40);
  };

  const latest = useRef(follow);
  latest.current = follow;
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    // 换了页面，从头算。
    placed.current = 0;
    if (stick.current) latest.current();
    // 文字是一点点长出来的，看内容的高度才跟得上。
    const observer = new ResizeObserver(() => latest.current());
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => { observer.disconnect(); halt(); };
  }, [ready]);
  return { scroller, atEnd, toEnd, follow, onScroll };
}
