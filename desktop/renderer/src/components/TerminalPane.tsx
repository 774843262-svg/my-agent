import { CornerUpLeft, RotateCcw, SquareTerminal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AgentBridge } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";

interface TerminalPaneProps { bridge: AgentBridge; sessionId: string; folder: string; onQuote(text: string): void; onProblem(error: unknown): void }

let height = 260;

/** 对话下面的终端。内容由主进程画在留出的那块地方，这里只有标题栏和拖动的边。 */
export function TerminalPane({ bridge, sessionId, folder, onQuote, onProblem }: TerminalPaneProps) {
  const { t } = useI18n();
  const page = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(height);
  useEffect(() => {
    let last = "";
    let frame = 0;
    const place = (bounds: Parameters<AgentBridge["placeTerminal"]>[0]) => {
      const next = JSON.stringify(bounds);
      if (next !== last) void bridge.placeTerminal(bounds).catch(() => {});
      last = next;
    };
    const check = () => {
      const box = page.current?.getBoundingClientRect();
      // 有浮窗盖在上面时先让开。
      const covered = document.querySelector("dialog:modal");
      place(!covered && box && box.width > 0 ? { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) } : null);
      frame = requestAnimationFrame(check);
    };
    check();
    return () => { cancelAnimationFrame(frame); place(null); };
  }, [bridge]);
  // 换到另一个项目的会话，就换成那个项目的终端。
  useEffect(() => { bridge.openTerminal(sessionId).catch(onProblem); }, [bridge, sessionId, onProblem]);

  return (
    <section className="terminal" aria-label={t("terminal")} style={{ height: tall }}>
      <div
        className="terminal__edge"
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const bottom = event.currentTarget.parentElement!.getBoundingClientRect().bottom;
          height = Math.round(Math.min(Math.max(bottom - event.clientY, 130), window.innerHeight * 0.65));
          setTall(height);
        }}
      />
      <div className="terminal__bar">
        <SquareTerminal size={14} aria-hidden /><strong>{t("terminal")}</strong><span>{folder}</span>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => { bridge.terminalSelection().then((text) => { if (text.trim()) onQuote(text.trim().slice(-4000)); else onProblem(new Error(t("terminalNothing"))); }, onProblem); }}><CornerUpLeft size={13} aria-hidden />{t("terminalQuote")}</button>
        <button type="button" className="iconbtn" aria-label={t("terminalNew")} title={t("terminalNew")} onClick={() => { bridge.restartTerminal(sessionId).catch(onProblem); }}><RotateCcw size={14} aria-hidden /></button>
        <button type="button" className="iconbtn" aria-label={t("terminalClose")} title={t("terminalClose")} onClick={() => { bridge.closeTerminal().catch(onProblem); }}><X size={15} aria-hidden /></button>
      </div>
      <div ref={page} className="terminal__page" />
    </section>
  );
}
