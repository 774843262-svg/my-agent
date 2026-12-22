import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentBridge, ModelInfo, Settings, Thinking } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";

const LABELS: Record<Thinking, MessageKey> = { off: "thinkingOff", low: "thinkingLow", high: "thinkingHigh", max: "thinkingMax" };

interface ModelMenuProps { bridge: AgentBridge; settings: Settings; onSettings(settings: Settings): void; onManage(): void }

/** 输入框里的模型按钮：点开就地选模型和思考强度，下一条消息起生效。 */
export function ModelMenu({ bridge, settings, onSettings, onManage }: ModelMenuProps) {
  const { t } = useI18n();
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [failed, setFailed] = useState(false);
  // 拖动滑块时先显示新位置，不等保存回来。
  const [level, setLevel] = useState(settings.thinking);
  const menu = useRef<HTMLDivElement>(null);
  const { baseURL, hasApiKey, model, thinking } = settings;

  const load = useCallback(() => {
    if (!hasApiKey) return;
    bridge.listModels().then((list) => { setModels(list); setFailed(false); }, () => setFailed(true));
  }, [bridge, hasApiKey]);
  useEffect(load, [load, baseURL]);
  useEffect(() => setLevel(thinking), [thinking]);

  const save = (patch: { model?: string; thinking?: Thinking }) => {
    bridge.saveSettings(patch).then(onSettings, () => setLevel(thinking));
  };
  const current = models.find(({ id }) => id === model);
  // 清单里没有当前模型时也要列出来，否则看不出现在用的是哪个。
  const list = current ? models : [{ id: model, name: model, efforts: [] }, ...models];
  const levels: Thinking[] = ["off", ...(current?.efforts ?? [])];
  const adjustable = levels.length > 1;

  return (
    <>
      <button type="button" className="modelbtn" popoverTarget="model-menu" aria-label={t("modelButton", current?.name ?? model)}>
        <span>{current?.name ?? model}</span>
        {adjustable && level !== "off" && <span className="modelbtn__level">{t(LABELS[level])}</span>}
        <ChevronDown size={14} aria-hidden />
      </button>
      <div ref={menu} id="model-menu" popover="auto" role="dialog" aria-label={t("modelMenu")} className="modelmenu" onToggle={(event) => { if (event.newState === "open") load(); }}>
        {adjustable && (
          <div className="effort">
            <div className="effort__head"><span>{t("thinkingLabel")}</span><strong>{t(LABELS[level])}</strong></div>
            <div className="effort__slider">
              <input
                type="range"
                min={0}
                max={levels.length - 1}
                step={1}
                value={Math.max(0, levels.indexOf(level))}
                aria-label={t("thinkingLabel")}
                aria-valuetext={t(LABELS[level])}
                onChange={(event) => {
                  const next = levels[Number(event.target.value)] ?? "off";
                  setLevel(next);
                  save({ thinking: next });
                }}
              />
              <span className="effort__dots" aria-hidden>{levels.map((item) => <i key={item} className={item === level ? "is-here" : undefined} />)}</span>
            </div>
          </div>
        )}
        <div className="modelmenu__label">{t("modelLabel")}</div>
        <div className="modelmenu__list">
          {list.map(({ id, name }) => (
            <button key={id} type="button" className="modelmenu__item" aria-pressed={id === model} onClick={() => { if (id !== model) save({ model: id }); menu.current?.hidePopover(); }}>
              <span>{name}</span>{id === model && <Check size={15} aria-hidden />}
            </button>
          ))}
        </div>
        {(failed || !hasApiKey) && (
          <div className="modelmenu__foot">
            <span role="status">{t(hasApiKey ? "modelsFailed" : "modelsNoKey")}</span>
            <button type="button" className="btn btn--sm" onClick={() => { menu.current?.hidePopover(); onManage(); }}>{t("modelsManage")}</button>
          </div>
        )}
      </div>
    </>
  );
}
