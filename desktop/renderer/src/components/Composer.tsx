import { ArrowUp, Square } from "lucide-react";
import type { KeyboardEvent, ReactNode, Ref } from "react";
import { useI18n } from "../i18n/I18nContext";

interface ComposerProps {
  ref?: Ref<HTMLTextAreaElement>;
  value: string;
  onChange(value: string): void;
  onSend(): void;
  onStop?(): void;
  running?: boolean;
  /** 模型按钮和它的菜单。 */
  model: ReactNode;
  /** 权限按钮和它的菜单。 */
  access: ReactNode;
  /** 选文件夹的按钮，只有首页有；会话开始后文件夹就固定了。 */
  folder?: ReactNode;
}

export function Composer({ ref, value, onChange, onSend, onStop, running, model, access, folder }: ComposerProps) {
  const { t } = useI18n();
  const ready = value.trim().length > 0;

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 输入法选词时的回车不发送；229 覆盖选词结束后才到的那一次按键。
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!running && ready) onSend();
  };

  return (
    <form className={folder ? "composer composer--home" : "composer"} onSubmit={(event) => { event.preventDefault(); if (!running && ready) onSend(); }}>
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
          {folder}
          {access}
          {model}
          {running
            ? <button type="button" className="composer__send composer__send--stop" aria-label={t("composerStop")} title={t("composerStop")} onClick={onStop}><Square size={11} fill="currentColor" aria-hidden /></button>
            : <button type="submit" className="composer__send" aria-label={t("composerSend")} title={t("composerHint")} disabled={!ready}><ArrowUp size={17} aria-hidden /></button>}
        </div>
      </div>
    </form>
  );
}
