import { ArrowUp, Folder, Square } from "lucide-react";
import type { KeyboardEvent, Ref } from "react";
import { useI18n } from "../i18n/I18nContext";
import { shortPath } from "../lib/format";

interface ComposerProps {
  ref?: Ref<HTMLTextAreaElement>;
  value: string;
  onChange(value: string): void;
  onSend(): void;
  onStop?(): void;
  running?: boolean;
  workspace: string | null;
  model: string;
}

export function Composer({ ref, value, onChange, onSend, onStop, running, workspace, model }: ComposerProps) {
  const { t } = useI18n();
  const ready = value.trim().length > 0;

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 输入法选词时的回车不发送；229 覆盖选词结束后才到的那一次按键。
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!running && ready) onSend();
  };

  return (
    <form className="composer" onSubmit={(event) => { event.preventDefault(); if (!running && ready) onSend(); }}>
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
        {workspace && (
          <div className="composer__ctx" title={`${t("composerWorkspace")} ${workspace}`}>
            <Folder size={13} aria-hidden />
            <span className="sr-only">{t("composerWorkspace")}</span>
            <span>{shortPath(workspace)}</span>
          </div>
        )}
        <div className="composer__ctx" title={`${t("composerModel")} ${model}`}>
          <span className="sr-only">{t("composerModel")}</span>
          <span>{model}</span>
        </div>
        <span className="composer__hint">{t("composerHint")}</span>
        {running
          ? <button type="button" className="btn composer__send" onClick={onStop}><Square size={12} aria-hidden />{t("composerStop")}</button>
          : <button type="submit" className="btn btn--primary composer__send" disabled={!ready}><ArrowUp size={14} aria-hidden />{t("composerSend")}</button>}
      </div>
    </form>
  );
}
