import { ArrowUp, Square } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import type { SkillInfo } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { skillText } from "../lib/plugins";
import { SlashMenu } from "./SlashMenu";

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
  /** 输入 / 时可以选的技能。 */
  skills: SkillInfo[];
  /** 选文件夹的按钮，只有首页有；会话开始后文件夹就固定了。 */
  folder?: ReactNode;
}

export function Composer({ ref, value, onChange, onSend, onStop, running, model, access, skills, folder }: ComposerProps) {
  const { t, lang } = useI18n();
  const ready = value.trim().length > 0;
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const word = /^\/(\S*)$/.exec(value)?.[1]?.toLowerCase();
  const matches = word === undefined || dismissed ? []
    : skills.filter((skill) => (skill.name + skillText(skill, lang).title).toLowerCase().includes(word));
  const index = Math.min(active, matches.length - 1);
  const choose = ({ name }: SkillInfo) => { onChange(`/${name} `); setActive(0); };
  const edit = (text: string) => {
    setActive(0);
    if (!text.startsWith("/")) setDismissed(false);
    onChange(text);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 输入法选词时的按键不算；229 覆盖选词结束后才到的那一次按键。
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const picked = matches[index];
    if (picked) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) setActive((index + step + matches.length) % matches.length);
      else if (event.key === "Escape") setDismissed(true);
      else if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) choose(picked);
      if (step || ["Escape", "Tab", "Enter"].includes(event.key)) { event.preventDefault(); return; }
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (!running && ready) onSend();
  };

  return (
    <form className={folder ? "composer composer--home" : "composer"} onSubmit={(event) => { event.preventDefault(); if (!running && ready) onSend(); }}>
      {matches.length > 0 && <SlashMenu skills={matches} active={index} onHover={setActive} onChoose={choose} />}
      <div className="composer__card">
        <textarea
          ref={ref}
          rows={1}
          className="composer__input"
          aria-label={t("ariaComposer")}
          placeholder={t("composerPlaceholder")}
          value={value}
          aria-controls={matches.length ? "slash-list" : undefined}
          aria-activedescendant={matches.length ? `slash-${index}` : undefined}
          onChange={(event) => edit(event.target.value)}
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
