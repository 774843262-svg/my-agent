import { useCallback, useEffect, useRef, useState } from "react";
import { CONTEXT_LIMITS, type AgentBridge, type ContextUsage, type Settings } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { formatTokens } from "../lib/format";

const PARTS = [
  ["messages", "contextMessages"], ["tools", "contextTools"], ["system", "contextSystem"], ["skills", "contextSkills"], ["mcp", "contextMcp"], ["memory", "contextMemory"],
] as const satisfies readonly (readonly [keyof NonNullable<ContextUsage["parts"]>, MessageKey])[];
const RADIUS = 6.5;
const LENGTH = 2 * Math.PI * RADIUS;

interface ContextMenuProps {
  bridge: AgentBridge; sessionId: string; settings: Settings; running: boolean;
  /** 变了就重新读一次：说完一轮，或者刚压缩过。 */
  version: number;
  onSettings(settings: Settings): void;
  onCompact(): Promise<void>;
  onProblem(error: unknown): void;
}

/** 输入框里的用量圆环。点开看上下文被什么占着，调上限，或者现在就压缩。 */
export function ContextMenu({ bridge, sessionId, settings, running, version, onSettings, onCompact, onProblem }: ContextMenuProps) {
  const { t, lang } = useI18n();
  const [usage, setUsage] = useState<ContextUsage>();
  const [busy, setBusy] = useState(false);
  const open = useRef(false);
  const load = useCallback((detail: boolean) => { bridge.getContext(sessionId, detail).then(setUsage, (error: unknown) => { if (detail) onProblem(error); }); }, [bridge, sessionId, onProblem]);
  useEffect(() => load(open.current), [load, version, settings.contextTokens, settings.model]);

  const { max = settings.contextTokens, used = 0, compactAt = max, parts } = usage ?? {};
  const share = Math.min(1, used / max);
  const percent = (value: number) => (value > 0 && value / max < 0.001 ? "<0.1%" : `${((value / max) * 100).toFixed(1)}%`);
  const level = used >= compactAt * 0.9 ? "high" : used >= compactAt * 0.65 ? "mid" : "low";
  const tokens = (value: number) => formatTokens(value, lang);
  const compact = () => { setBusy(true); void onCompact().finally(() => { setBusy(false); load(true); }); };

  return (
    <>
      <button type="button" className={`iconbtn meter meter--${level}`} popoverTarget="context-menu" aria-label={t("contextButton", `${Math.round(share * 100)}%`)} title={t("contextButton", `${Math.round(share * 100)}%`)}>
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
          <circle cx="9" cy="9" r={RADIUS} />
          <circle className="meter__used" cx="9" cy="9" r={RADIUS} strokeDasharray={`${Math.max(share, used ? 0.02 : 0) * LENGTH} ${LENGTH}`} transform="rotate(-90 9 9)" />
        </svg>
      </button>
      <div id="context-menu" popover="auto" role="dialog" aria-label={t("contextTitle")} className="modelmenu contextmenu" onToggle={(event) => { open.current = event.newState === "open"; if (open.current) load(true); }}>
        <h2 className="contextmenu__title">{t("contextTitle")}</h2>
        <div className="contextmenu__sum"><strong className={`meter--${level}`}>{t("contextUsed", `${Math.round(share * 100)}%`)}</strong><span>{tokens(used)} / {tokens(max)}</span></div>
        <div className="contextbar" aria-hidden>
          {parts ? PARTS.map(([part]) => parts[part] > 0 && <span key={part} className={`part--${part}`} style={{ flexGrow: parts[part] }} />) : <span className="part--messages" style={{ flexGrow: used }} />}
          <span className="contextbar__free" style={{ flexGrow: Math.max(0, compactAt - used) }} />
          <span className="contextbar__reserve" style={{ flexGrow: Math.max(0, max - Math.max(compactAt, used)) }} />
        </div>
        <dl className="contextparts">
          {PARTS.map(([part, label]) => (
            <div key={part} className={`part--${part}`}><dt><i aria-hidden />{t(label)}</dt><dd>{parts ? tokens(parts[part]) : "…"}</dd><dd>{parts ? percent(parts[part]) : ""}</dd></div>
          ))}
          <div className="part--reserve"><dt><i aria-hidden />{t("contextReserve")}</dt><dd>{tokens(max - compactAt)}</dd><dd>{percent(max - compactAt)}</dd></div>
          <div className="part--free"><dt><i aria-hidden />{t("contextFree")}</dt><dd>{tokens(Math.max(0, compactAt - used))}</dd><dd>{percent(Math.max(0, compactAt - used))}</dd></div>
        </dl>
        <div className="contextmenu__row" role="radiogroup" aria-label={t("contextLimit")}>
          <span>{t("contextLimit")}</span>
          <div className="segmented">
            {CONTEXT_LIMITS.map((limit) => (
              <label key={limit} className="segmented__option">
                <input type="radio" name="context-limit" checked={settings.contextTokens === limit} onChange={() => { bridge.saveSettings({ contextTokens: limit }).then(onSettings, onProblem); }} />
                <span>{tokens(limit)}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="contextmenu__row">
          <span>{t("contextLeft", tokens(Math.max(0, compactAt - used)))}</span>
          <button type="button" className="btn btn--sm" disabled={running || busy || !used} onClick={compact}>{t(busy ? "contextCompacting" : "contextCompact")}</button>
        </div>
      </div>
    </>
  );
}
