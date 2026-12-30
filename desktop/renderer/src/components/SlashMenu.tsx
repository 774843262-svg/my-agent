import { useEffect, useRef } from "react";
import type { SkillInfo } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import type { Command } from "../lib/commands";
import { lookOf, skillText } from "../lib/plugins";

export type Choice = { command: Command } | { skill: SkillInfo };
interface SlashMenuProps { choices: Choice[]; active: number; onHover(index: number): void; onChoose(choice: Choice): void }

const groupOf = (choice: Choice): MessageKey => "skill" in choice ? "slashTitle" : choice.command.group === "add" ? "cmdAdd" : "cmdRun";

/** 点“+”或输入 / 时出现的菜单。键盘由输入框处理，焦点一直留在输入框里。 */
export function SlashMenu({ choices, active, onHover, onChoose }: SlashMenuProps) {
  const { t, lang } = useI18n();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.querySelector(`#slash-${active}`)?.scrollIntoView({ block: "nearest" }); }, [active]);
  const row = (choice: Choice) => {
    if ("command" in choice) {
      const { id, icon: Icon, title, hint } = choice.command;
      return <><span className="slash__icon"><Icon size={16} aria-hidden /></span><span className="slash__title">{t(title)}{lang === "zh" && <small>{id}</small>}</span><span className="slash__hint slash__hint--end">{hint && t(hint)}</span></>;
    }
    const [Icon, tone] = lookOf(choice.skill);
    const { title, description } = skillText(choice.skill, lang);
    return <><span className={`tile tile--sm tile--${tone}`}><Icon size={14} aria-hidden /></span><span className="slash__title">{title}</span><span className="slash__hint">{description}</span><code>/{choice.skill.name}</code></>;
  };
  return (
    <div className="slash">
      <div ref={list} id="slash-list" role="listbox" aria-label={t("slashMenu")} className="slash__list">
        {choices.map((choice, index) => {
          const group = groupOf(choice);
          const first = index === 0 || groupOf(choices[index - 1]!) !== group;
          return (
            <div key={"skill" in choice ? "s-" + choice.skill.name : choice.command.id} role="presentation">
              {first && <div className="modelmenu__label" role="presentation">{t(group)}</div>}
              <div
                id={`slash-${index}`}
                role="option"
                aria-selected={index === active}
                className="slash__item"
                onPointerMove={() => onHover(index)}
                onPointerDown={(event) => { event.preventDefault(); onChoose(choice); }}
              >
                {row(choice)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
