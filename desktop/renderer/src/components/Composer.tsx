import { ArrowUp, ChevronDown, Folder, Laptop, ShieldAlert, Square } from "lucide-react";
import type { KeyboardEvent, Ref } from "react";
import { useI18n } from "../i18n/I18nContext";
import { baseName, shortPath } from "../lib/format";

interface ComposerProps {
  ref?: Ref<HTMLTextAreaElement>;
  value: string;
  onChange(value: string): void;
  onSend(): void;
  onStop?(): void;
  running?: boolean;
  workspace: string | null;
  model: string;
  onModel(): void;
  /** 首页的输入框高一些，还能换文件夹；会话开始后文件夹就固定了。 */
  onPick?(): void;
}

export function Composer({ ref, value, onChange, onSend, onStop, running, workspace, model, onModel, onPick }: ComposerProps) {
  const { t } = useI18n();
  const ready = value.trim().length > 0;

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 输入法选词时的回车不发送；229 覆盖选词结束后才到的那一次按键。
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!running && ready) onSend();
  };

  const place = <><Folder size={15} aria-hidden /><span>{workspace ? baseName(workspace) : t("emptyPickWorkspace")}</span></>;
  const title = workspace ? shortPath(workspace) : undefined;

  return (
    <form className={onPick ? "composer composer--home" : "composer"} onSubmit={(event) => { event.preventDefault(); if (!running && ready) onSend(); }}>
      <div className="composer__card">
        <textarea
          ref={ref}
          rows={1}
          className="composer__input"
          aria-label={t("ariaComposer")}
          placeholder={t("composerPlaceholder")}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="composer__foot">
          <span className="composer__rule" title={t("composerRuleTip")}><ShieldAlert size={15} aria-hidden />{t("composerRule")}</span>
          <button type="button" className="composer__model" title={t("composerModelTip")} onClick={onModel}><span>{model}</span><ChevronDown size={14} aria-hidden /></button>
          {running
            ? <button type="button" className="composer__send" aria-label={t("composerStop")} title={t("composerStop")} onClick={onStop}><Square size={11} fill="currentColor" aria-hidden /></button>
            : <button type="submit" className="composer__send" aria-label={t("composerSend")} title={t("composerSend")} disabled={!ready}><ArrowUp size={17} aria-hidden /></button>}
        </div>
      </div>
      <div className="composer__tray">
        {onPick
          ? <button type="button" className="composer__place" title={title} onClick={onPick}>{place}</button>
          : <span className="composer__place" title={title}>{place}</span>}
        <span className="composer__place"><Laptop size={15} aria-hidden /><span>{t("composerLocal")}</span></span>
        <span className="composer__hint">{t("composerHint")}</span>
      </div>
    </form>
  );
}
