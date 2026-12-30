import { ArrowUp, ClipboardList, Plus, Square, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import type { SkillInfo } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { skillText } from "../lib/plugins";
import { FileChip } from "./FileChip";
import { COMMANDS, parseCommand, type CommandId } from "../lib/commands";
import { SlashMenu, type Choice } from "./SlashMenu";

interface ComposerProps {
  ref?: Ref<HTMLTextAreaElement>;
  placeholder?: string;
  value: string;
  onChange(value: string): void;
  onSend(): void;
  onStop?(): void;
  running?: boolean;
  /** 模型按钮和它的菜单。 */
  model: ReactNode;
  /** 上下文用量，只有会话里有。 */
  context?: ReactNode;
  /** 权限按钮和它的菜单。 */
  access: ReactNode;
  /** 输入 / 时可以选的技能。 */
  skills: SkillInfo[];
  files: string[];
  /** 不给文件时打开系统窗口让用户选。 */
  onAttach(files?: File[]): Promise<void>;
  onDetach(path: string): void;
  /** 这里能用的指令，和用户选中以后要做的事。文件、权限和模型由输入框自己处理。 */
  commands: readonly CommandId[];
  onCommand(id: CommandId, rest: string): void;
  /** 计划模式开着。 */
  planning?: boolean;
  /** 选文件夹的按钮，只有首页有；会话开始后文件夹就固定了。 */
  folder?: ReactNode;
}

export function Composer({ ref, placeholder, value, onChange, onSend, onStop, running, model, context, access, skills, files, onAttach, onDetach, commands, onCommand, planning, folder }: ComposerProps) {
  const { t, lang } = useI18n();
  const ready = value.trim().length > 0 || files.length > 0;
  const [dropping, setDropping] = useState(false);
  const [problem, setProblem] = useState<string>();
  const attach = useRef(onAttach);
  attach.current = onAttach;
  const add = (list?: File[]) => { attach.current(list).then(() => setProblem(undefined), (error: unknown) => setProblem(error instanceof Error ? error.message : String(error))); };

  // 文件拖到窗口里任何地方都行。
  useEffect(() => {
    let depth = 0;
    const has = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const enter = (event: DragEvent) => { if (has(event)) { depth++; setDropping(true); } };
    const leave = (event: DragEvent) => { if (has(event) && --depth <= 0) { depth = 0; setDropping(false); } };
    const over = (event: DragEvent) => { if (has(event)) event.preventDefault(); };
    const drop = (event: DragEvent) => {
      if (!has(event)) return;
      event.preventDefault();
      depth = 0;
      setDropping(false);
      const list = [...event.dataTransfer!.files];
      if (list.length) add(list);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [plus, setPlus] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const word = /^\/(\S*)$/.exec(value)?.[1]?.toLowerCase();
  const choices: Choice[] = plus || (word !== undefined && !dismissed) ? [
    ...COMMANDS.filter(({ id, title }) => commands.includes(id) && (plus || (id + t(title)).toLowerCase().includes(word ?? ""))).map((command) => ({ command })),
    ...(plus ? [] : skills.filter((skill) => (skill.name + skillText(skill, lang).title).toLowerCase().includes(word ?? "")).map((skill) => ({ skill }))),
  ] : [];
  const index = Math.min(active, choices.length - 1);
  const close = () => { setPlus(false); setActive(0); };
  // 点到输入框外面就收起。
  useEffect(() => {
    if (!plus) return;
    const away = (event: PointerEvent) => { if (!form.current?.contains(event.target as Node)) setPlus(false); };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [plus]);

  const run = (id: CommandId, rest: string) => {
    if (id === "file") add();
    else if (id === "permission" || id === "model") {
      const menu = document.getElementById(id === "model" ? "model-menu" : "access-menu");
      const source = form.current?.querySelector<HTMLElement>(`[popovertarget="${menu?.id}"]`);
      // 等这次点击结束再打开，不然会被当成点了外面，马上又收起。
      setTimeout(() => (menu as { showPopover?(options?: { source: HTMLElement }): void } | null)?.showPopover?.(source ? { source } : undefined), 0);
    } else onCommand(id, rest);
  };
  const choose = (choice: Choice) => {
    const typed = word !== undefined;
    close();
    if ("skill" in choice) return onChange(`/${choice.skill.name} `);
    const { id } = choice.command;
    // 目标要接着写内容；其他的选中就执行。
    if (id === "goal") onChange("/goal ");
    else {
      if (typed) onChange("");
      run(id, "");
    }
    form.current?.querySelector("textarea")?.focus();
  };
  const edit = (text: string) => {
    close();
    if (!text.startsWith("/")) setDismissed(false);
    onChange(text);
  };
  const submit = () => {
    if (running || !ready) return;
    const command = parseCommand(value, commands);
    if (!command) return onSend();
    if (files.length > 0 && command.id !== "file") return setProblem(t("cmdNoFiles"));
    if (command.id === "goal" && !command.rest) return setProblem(t("cmdGoalEmpty"));
    setProblem(undefined);
    onChange("");
    run(command.id, command.rest);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 输入法选词时的按键不算；229 覆盖选词结束后才到的那一次按键。
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const picked = choices[index];
    if (picked) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) setActive((index + step + choices.length) % choices.length);
      else if (event.key === "Escape") { if (plus) close(); else setDismissed(true); }
      else if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) choose(picked);
      if (step || ["Escape", "Tab", "Enter"].includes(event.key)) { event.preventDefault(); return; }
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    submit();
  };

  return (
    <form className={folder ? "composer composer--home" : "composer"} ref={form} onSubmit={(event) => { event.preventDefault(); submit(); }}>
      {choices.length > 0 && <SlashMenu choices={choices} active={index} onHover={setActive} onChoose={choose} />}
      <div className={dropping ? "composer__card composer__card--drop" : "composer__card"}>
        {dropping && <div className="composer__drop">{t("attachDrop")}</div>}
        {files.length > 0 && <div className="filechips">{files.map((path) => <FileChip key={path} path={path} onRemove={() => onDetach(path)} />)}</div>}
        <textarea
          ref={ref}
          rows={1}
          className="composer__input"
          aria-label={t("ariaComposer")}
          placeholder={planning ? t("planPlaceholder") : placeholder ?? t("composerPlaceholder")}
          value={value}
          aria-controls={choices.length ? "slash-list" : undefined}
          aria-activedescendant={choices.length ? `slash-${index}` : undefined}
          onChange={(event) => edit(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {problem !== undefined && <p className="field__error" role="alert">{problem}</p>}
        <div className="composer__foot">
          <button type="button" className="iconbtn composer__add" aria-label={t("plusMenu")} title={t("plusMenu")} aria-haspopup="listbox" aria-expanded={plus} onClick={() => { setPlus(!plus); setActive(0); form.current?.querySelector("textarea")?.focus(); }}><Plus size={17} aria-hidden /></button>
          {planning && <button type="button" className="menubtn planchip" aria-label={t("planLeave")} title={t("planLeave")} onClick={() => onCommand("plan", "off")}><ClipboardList size={14} aria-hidden /><span>{t("cmdPlan")}</span><X size={12} aria-hidden /></button>}
          {folder}
          {access}
          {model}
          {context}
          {/* 两个按钮分开：共用一个时，点“停止”会顺带把没发的字发出去。 */}
          {running
            ? <button key="stop" type="button" className="composer__send composer__send--stop" aria-label={t("composerStop")} title={t("composerStop")} onClick={onStop}><Square size={11} fill="currentColor" aria-hidden /></button>
            : <button key="send" type="submit" className="composer__send" aria-label={t("composerSend")} title={t("composerHint")} disabled={!ready}><ArrowUp size={17} aria-hidden /></button>}
        </div>
      </div>
    </form>
  );
}
