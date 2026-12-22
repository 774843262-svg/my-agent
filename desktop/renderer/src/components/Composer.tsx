import { ArrowUp, Folder, ShieldAlert, Square } from "lucide-react";
import type { KeyboardEvent, ReactNode, Ref } from "react";
import { useI18n } from "../i18n/I18nContext";
import { baseName, shortPath } from "../lib/format";

interface ComposerProps {
  ref?: Ref<HTMLTextAreaElement>;
  value: string;
  onChange(value: string): void;
  onSend(): void;
  onStop?(): void;
  running?: boolean;
  workspace?: string | null;
  /** 模型按钮和它的菜单。 */
  model: ReactNode;
  /** 首页的输入框高一些，还能选文件夹；会话开始后文件夹就固定了。 */
  onPick?(): void;
}

export function Composer({ ref, value, onChange, onSend, onStop, running, workspace, model, onPick }: ComposerProps) {
  const { t } = useI18n();
  const ready = value.trim().length > 0;

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 输入法选词时的回车不发送；229 覆盖选词结束后才到的那一次按键。
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!running && ready) onSend();
  };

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
          {onPick && (
            <button type="button" className="composer__pick" title={workspace ? shortPath(workspace) : undefined} onClick={onPick}>
              <Folder size={15} aria-hidden /><span>{workspace ? baseName(workspace) : t("emptyPickWorkspace")}</span>
            </button>
          )}
          <span className="composer__rule" title={t("composerRuleTip")}><ShieldAlert size={15} aria-hidden />{t("composerRule")}</span>
          {model}
          {running
            ? <button type="button" className="composer__send" aria-label={t("composerStop")} title={t("composerStop")} onClick={onStop}><Square size={11} fill="currentColor" aria-hidden /></button>
            : <button type="submit" className="composer__send" aria-label={t("composerSend")} title={t("composerHint")} disabled={!ready}><ArrowUp size={17} aria-hidden /></button>}
        </div>
      </div>
    </form>
  );
}
