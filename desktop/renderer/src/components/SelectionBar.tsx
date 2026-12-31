import { ArrowUp, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { CloseCorner } from "./Close";
import { useI18n } from "../i18n/I18nContext";
import { selectedText } from "../lib/quotes";
import { speakText } from "./Speech";

interface SelectionBarProps {
  /** 只管这里面选中的文字。 */
  area: RefObject<HTMLElement | null>;
  onQuote(text: string, reply: string): void;
  /** 小鲨鱼的聊天里没有支线。 */
  onSide?: ((text: string) => void) | undefined;
}

/** 选中回答里的一段，旁边浮出一条：在支线里问、引用、朗读。点引用后就地写回复。 */
export function SelectionBar({ area, onQuote, onSide }: SelectionBarProps) {
  const { t, lang } = useI18n();
  const [picked, setPicked] = useState<{ text: string; x: number; top: number; bottom: number; below: boolean }>();
  const [quoting, setQuoting] = useState(false);
  const [reply, setReply] = useState("");
  const bar = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  busy.current = quoting;
  const shown = useRef(false);
  shown.current = !!picked;

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const close = () => { shown.current = false; setPicked(undefined); setQuoting(false); setReply(""); };
    const check = () => {
      if (busy.current) return;
      const selection = window.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined;
      if (!range || range.collapsed || !element.contains(range.startContainer)) return close();
      // 连点三下选最后一段，选区会伸到外面的下一块，只算里面的。
      if (!element.contains(range.endContainer)) range.setEnd(element, element.childNodes.length);
      const text = selectedText(range);
      const box = range.getBoundingClientRect();
      const frame = element.getBoundingClientRect();
      if (!text || box.bottom < frame.top || box.top > frame.bottom) return close();
      const half = 170;
      setPicked({ text: text.slice(0, 4000), x: Math.min(Math.max(box.left + box.width / 2, frame.left + half), Math.max(frame.left + half, frame.right - half)), top: Math.max(box.top, frame.top + 110), bottom: box.bottom, below: box.top < frame.top + 110 && box.bottom < frame.bottom - 130 });
    };
    // 松开鼠标才出现，拖着选的时候不挡。
    // 点标题栏这些地方，选中的文字还留着，不能因此又冒出来。
    let inside = false;
    const up = () => { if (inside) setTimeout(check, 0); };
    const down = (event: PointerEvent) => {
      if (bar.current?.contains(event.target as Node)) { inside = false; return; }
      inside = element.contains(event.target as Node);
      close();
    };
    // 用输入法时按 Esc 是取消选字，不能连写了一半的回复一起关掉。
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.isComposing && event.keyCode !== 229) close(); };
    const key = (event: KeyboardEvent) => { if (event.shiftKey) check(); };
    // 回答还在写的时候页面会自己滚，浮条跟着选中的文字走，滚出去了才收起。
    const scroll = () => { if (shown.current) check(); };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointerdown", down);
    window.addEventListener("keyup", key);
    window.addEventListener("keydown", escape);
    element.addEventListener("scroll", scroll);
    return () => { window.removeEventListener("pointerup", up); window.removeEventListener("pointerdown", down); window.removeEventListener("keyup", key); window.removeEventListener("keydown", escape); element.removeEventListener("scroll", scroll); };
  }, [area]);

  if (!picked) return null;
  const done = () => { window.getSelection()?.removeAllRanges(); setPicked(undefined); setQuoting(false); setReply(""); };
  const place = { left: picked.x, ...(picked.below ? { top: picked.bottom + 8 } : { bottom: window.innerHeight - picked.top + 8 }) };
  if (quoting) {
    return (
      <div ref={bar} className="selreply" style={place} role="dialog" aria-label={t("quote")}>
        <CloseCorner onClick={done} />
        <blockquote>{picked.text}</blockquote>
        <form onSubmit={(event) => { event.preventDefault(); onQuote(picked.text, reply); done(); }}>
          <input autoFocus value={reply} maxLength={4000} aria-label={t("quoteReply")} placeholder={t("quoteReply")} onChange={(event) => setReply(event.target.value)} onKeyDown={(event) => { if (event.nativeEvent.isComposing || event.keyCode === 229) event.stopPropagation(); }} />
          <button type="submit" className="iconbtn" aria-label={t("quoteAdd")} title={t("quoteAdd")}><ArrowUp size={16} aria-hidden /></button>
        </form>
      </div>
    );
  }
  return (
    // 按下时不抢走选中的文字。
    <div ref={bar} className="selbar" style={place} role="toolbar" aria-label={t("selectionBar")} onPointerDown={(event) => event.preventDefault()}>
      {onSide && <><button type="button" onClick={() => { onSide(picked.text); done(); }}>{t("sideAsk")}</button><i /></>}
      <button type="button" onClick={() => setQuoting(true)}>{t("quote")}</button>
      <i />
      <button type="button" aria-label={t("speak")} title={t("speak")} onClick={() => { speakText(picked.text, lang); done(); }}><Volume2 size={15} aria-hidden /></button>
    </div>
  );
}
