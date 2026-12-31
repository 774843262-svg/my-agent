import { ArrowLeft, ArrowRight, Eraser, Globe, RotateCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AgentBridge, BrowserState } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";

interface BrowserPaneProps { bridge: AgentBridge; state: BrowserState; /** 有浮窗盖在上面，网页先让开。 */ covered: boolean; onProblem(error: unknown): void }

/** 右边的浏览器。网页由主进程画在留出的那块地方，这里只有工具栏。 */
export function BrowserPane({ bridge, state, covered, onProblem }: BrowserPaneProps) {
  const { t } = useI18n();
  const { url, loading, back, forward, problem } = state;
  const page = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState<string>();
  const go = (to: string) => { bridge.browse(to).catch(onProblem); };
  const shown = !covered && !!url && (!problem || problem === "download");

  // 网页是盖在窗口上的一层，位置每帧核对，变了才告诉主进程。
  useEffect(() => {
    let last = "";
    let frame = 0;
    const place = (bounds: Parameters<AgentBridge["placeBrowser"]>[0]) => {
      const next = JSON.stringify(bounds);
      if (next !== last) void bridge.placeBrowser(bounds).catch(() => {});
      last = next;
    };
    const check = () => {
      const box = page.current?.getBoundingClientRect();
      // 任何弹窗打开时网页都让开，不然会盖住弹窗和它的叉号。
      place(shown && !document.querySelector("dialog:modal") && box && box.width > 0 ? { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) } : null);
      frame = requestAnimationFrame(check);
    };
    check();
    return () => { cancelAnimationFrame(frame); place(null); };
  }, [bridge, shown]);

  // 点到网页时，这边收不到点击，开着的菜单要自己收起来。
  useEffect(() => {
    const close = () => { for (const menu of document.querySelectorAll<HTMLElement>(":popover-open")) menu.hidePopover(); };
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, []);

  return (
    <section className="browser" aria-label={t("browserTitle")}>
      <form
        className="topbar browser__bar"
        onSubmit={(event) => { event.preventDefault(); if (typed?.trim()) go(typed.trim()); setTyped(undefined); (document.activeElement as HTMLElement | null)?.blur(); }}
      >
        <button type="button" className="iconbtn" disabled={!back} aria-label={t("browserBack")} title={t("browserBack")} onClick={() => go(":back")}><ArrowLeft size={16} aria-hidden /></button>
        <button type="button" className="iconbtn" disabled={!forward} aria-label={t("browserForward")} title={t("browserForward")} onClick={() => go(":forward")}><ArrowRight size={16} aria-hidden /></button>
        <button type="button" className="iconbtn" disabled={!url} aria-label={t(loading ? "browserStop" : "browserReload")} title={t(loading ? "browserStop" : "browserReload")} onClick={() => go(loading ? ":stop" : ":reload")}>{loading ? <X size={16} aria-hidden /> : <RotateCw size={15} aria-hidden />}</button>
        <input
          className="browser__address"
          aria-label={t("browserAddress")}
          placeholder={t("browserAddress")}
          autoFocus={!url}
          spellCheck={false}
          maxLength={4000}
          value={typed ?? url}
          onFocus={(event) => { setTyped(url); requestAnimationFrame(() => event.target.select()); }}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={() => setTyped(undefined)}
        />
        <button type="button" className="iconbtn" aria-label={t("browserClear")} title={t("browserClear")} onClick={() => { bridge.clearBrowser().catch(onProblem); }}><Eraser size={15} aria-hidden /></button>
        <button type="button" className="iconbtn" aria-label={t("browserClose")} title={t("browserClose")} onClick={() => go(":close")}><X size={16} aria-hidden /></button>
        {loading && <span className="browser__loading" />}
      </form>
      {problem === "download" && <p className="browser__note" role="status">{t("browserDownload")}</p>}
      <div ref={page} className="browser__page">
        {!url && <div className="browser__empty"><Globe size={26} aria-hidden /><p>{t("browserEmpty")}</p></div>}
        {problem && problem !== "download" && <div className="browser__empty"><Globe size={26} aria-hidden /><p>{t("browserFailed")}</p><code>{problem}</code><button type="button" className="btn btn--sm" onClick={() => go(":reload")}>{t("noticeRetry")}</button></div>}
      </div>
    </section>
  );
}
