import { useEffect, useRef } from "react";
import type { SkillInfo } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { lookOf, skillText } from "../lib/plugins";

interface SlashMenuProps { skills: SkillInfo[]; active: number; onHover(index: number): void; onChoose(skill: SkillInfo): void }

/** 输入 / 时出现的技能列表。键盘由输入框处理，焦点一直留在输入框里。 */
export function SlashMenu({ skills, active, onHover, onChoose }: SlashMenuProps) {
  const { t, lang } = useI18n();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [active]);
  return (
    <div className="slash">
      <div className="modelmenu__label">{t("slashTitle")}</div>
      <div ref={list} id="slash-list" role="listbox" aria-label={t("slashTitle")} className="slash__list">
        {skills.map((skill, index) => {
          const [Icon, tone] = lookOf(skill);
          const { title, description } = skillText(skill, lang);
          return (
            <div
              key={skill.name}
              id={`slash-${index}`}
              role="option"
              aria-selected={index === active}
              className="slash__item"
              onPointerMove={() => onHover(index)}
              onPointerDown={(event) => { event.preventDefault(); onChoose(skill); }}
            >
              <span className={`tile tile--sm tile--${tone}`}><Icon size={14} aria-hidden /></span>
              <span className="slash__title">{title}</span>
              <span className="slash__hint">{description}</span>
              <code>/{skill.name}</code>
            </div>
          );
        })}
      </div>
    </div>
  );
}
