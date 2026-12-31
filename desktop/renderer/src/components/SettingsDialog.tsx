import { Bell, Camera, Check, Cpu, HardDrive, Keyboard, MessageSquareText, Minus, Palette, Plus, SlidersHorizontal, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AgentBridge, Settings } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { shortPath } from "../lib/format";
import { DEFAULTS, MAX_INSTRUCTIONS, SIZES, type Prefs } from "../lib/prefs";
import { reason } from "../lib/reason";
import { Avatar } from "./Logo";
import { Markdown } from "./Markdown";

export type SettingsSection = "general" | "look" | "chat" | "notice" | "model" | "data" | "keys";
interface SettingsDialogProps { bridge: AgentBridge; settings: Settings; initial: SettingsSection; onSaved(settings: Settings): void; onClose(): void }

const SECTIONS: readonly { id: SettingsSection; icon: LucideIcon; label: MessageKey }[] = [
  { id: "general", icon: SlidersHorizontal, label: "settingsGeneral" },
  { id: "look", icon: Palette, label: "settingsAppearance" },
  { id: "chat", icon: MessageSquareText, label: "settingsChat" },
  { id: "notice", icon: Bell, label: "settingsNotice" },
  { id: "model", icon: Cpu, label: "modelLabel" },
  { id: "data", icon: HardDrive, label: "settingsData" },
  { id: "keys", icon: Keyboard, label: "settingsKeys" },
];

const LANGUAGES = [["zh", "langZh"], ["en", "langEn"]] as const;
const APPEARANCES = [["system", "appearanceSystem"], ["light", "appearanceLight"], ["dark", "appearanceDark"]] as const;

function Segmented<T extends string>({ name, label, options, value, onChange }: {
  name: string; label: string; options: readonly (readonly [T, MessageKey])[]; value: T; onChange(value: T): void;
}) {
  const { t } = useI18n();
  return (
    <div className="field field--row" role="radiogroup" aria-label={label}>
      <span className="field__label">{label}</span>
      <div className="field__row">
        <div className="segmented">
          {options.map(([option, text]) => (
            <label key={option} className="segmented__option">
              <input type="radio" name={name} checked={value === option} onChange={() => onChange(option)} />
              <span>{t(text)}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

const SEND = [["enter", "sendEnter"], ["mod", "sendMod"]] as const;
const LOOK = ["uiSize", "replySize", "codeSize", "wrapCode", "wide", "calm"] as const satisfies (keyof Prefs)[];
const KEYS: readonly (readonly [MessageKey, string])[] = [
  ["newSession", "⌘ N"], ["keySearch", "⌘ K"], ["keyBuddy", "⌘ J"], ["settingsTitle", "⌘ ,"], ["keyQueue", "⌘ ⏎"], ["keyLine", "⇧ ⏎"], ["slashMenu", "/"], ["keyClose", "Esc"],
];

/** 一行一个开关。 */
function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <label className="field field--row">
      <span><span className="field__label">{label}</span>{hint && <span className="field__hint">{hint}</span>}</span>
      <span className="switch"><input type="checkbox" role="switch" aria-label={label} checked={on} onChange={(event) => onChange(event.target.checked)} /><i /></span>
    </label>
  );
}

/** 字号：减、加，中间是现在的大小。 */
function Size({ name, label, value, onChange }: { name: keyof typeof SIZES; label: string; value: number; onChange(value: number): void }) {
  const { t } = useI18n();
  const [min, max] = SIZES[name];
  // 连着点的时候，不等上一次存好。
  const [shown, setShown] = useState(value);
  useEffect(() => setShown(value), [value]);
  const change = (next: number) => { setShown(next); onChange(next); };
  return (
    <div className="field field--row" role="group" aria-label={label}>
      <span className="field__label">{label}</span>
      <span className="stepper">
        <button type="button" className="iconbtn" aria-label={`${t("sizeDown")} ${label}`} title={t("sizeDown")} disabled={shown <= min} onClick={() => change(shown - 1)}><Minus size={14} aria-hidden /></button>
        <output aria-live="polite">{shown}</output>
        <button type="button" className="iconbtn" aria-label={`${t("sizeUp")} ${label}`} title={t("sizeUp")} disabled={shown >= max} onClick={() => change(shown + 1)}><Plus size={14} aria-hidden /></button>
      </span>
    </div>
  );
}

/** 给 agent 的长期要求。 */
function Instructions({ value, onChange, onSave }: { value: string; onChange(text: string): void; onSave(): void }) {
  const { t } = useI18n();
  return (
    <label className="field">
      <span className="field__label">{t("settingsWishes")}</span>
      <textarea className="field__input field__input--long" rows={5} maxLength={MAX_INSTRUCTIONS} value={value} placeholder={t("settingsWishesExample")} onChange={(event) => onChange(event.target.value)} onBlur={onSave} />
      <span className="field__hint">{t("settingsWishesHint")}</span>
    </label>
  );
}

/** 缩略图：左边栏、内容面板、一句话和一条回复。 */
function Scene({ dark, clip }: { dark: boolean; clip?: string }) {
  const [back, pane, line, bubble] = dark ? ["#0E1014", "#1B1F27", "#3A4250", "#2A3A5E"] : ["#E9EEF7", "#FFFFFF", "#D3DBE8", "#DCE8FF"];
  return (
    <g clipPath={clip}>
      <rect width="160" height="100" fill={back} />
      <rect x="42" y="6" width="112" height="88" rx="8" fill={pane} />
      {[14, 24, 34].map((y) => <rect key={y} x="9" y={y} width={y === 14 ? 24 : 18} height="4" rx="2" fill={line} />)}
      <rect x="100" y="18" width="44" height="12" rx="6" fill={bubble} />
      <rect x="54" y="42" width="66" height="4" rx="2" fill={line} />
      <rect x="54" y="51" width="48" height="4" rx="2" fill={line} />
      <rect x="54" y="72" width="90" height="13" rx="6.5" fill={pane} stroke={line} />
      <circle cx="137" cy="78.500" r="4" fill="#2B7BFF" />
    </g>
  );
}

/** 头像和名字，显示在左下角。 */
function Profile({ bridge, settings, onSaved }: { bridge: AgentBridge; settings: Settings; onSaved(settings: Settings): void }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState<string>();
  const run = (task: Promise<Settings>) => { task.then((next) => { onSaved(next); setFailed(undefined); }, (error: unknown) => setFailed(error instanceof Error ? error.message : String(error))); };
  const save = (value: string) => { if (value.trim() !== (settings.name ?? "")) run(bridge.saveSettings({ name: value.trim() })); };
  return (
    <div className="profile">
      <button type="button" className="profile__avatar" aria-label={t("profileAvatar")} title={t("profileAvatar")} onClick={() => run(bridge.pickAvatar())}><Avatar src={settings.avatar} size={56} /><Camera size={16} aria-hidden /></button>
      <label className="field">
        <span className="field__label">{t("profileName")}</span>
        <input className="field__input" defaultValue={settings.name ?? ""} maxLength={40} placeholder={t("appName")} onBlur={(event) => save(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} />
      </label>
      {settings.avatar && <button type="button" className="btn btn--ghost btn--sm" onClick={() => run(bridge.pickAvatar(true))}>{t("profileReset")}</button>}
      {failed !== undefined && <p className="field__error" role="alert">{failed}</p>}
    </div>
  );
}

function ThemePicker({ value, onChange }: { value: Settings["appearance"]; onChange(value: Settings["appearance"]): void }) {
  const { t } = useI18n();
  return (
    <div className="themes" role="radiogroup" aria-label={t("settingsAppearance")}>
      <span className="field__label">{t("settingsAppearance")}</span>
      <div className="themes__row">
        {APPEARANCES.map(([option, text]) => (
          <label key={option} className="theme">
            <input type="radio" name="appearance" checked={value === option} onChange={() => onChange(option)} />
            <svg className="theme__art" viewBox="0 0 160 100" aria-hidden>
              <Scene dark={option === "dark"} />
              {option === "system" && <><clipPath id="theme-half"><path d="M96 0H160V100H64Z" /></clipPath><Scene dark clip="url(#theme-half)" /></>}
            </svg>
            <span>{t(text)}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

// 密钥只能写入，不能读回；输入框里的内容保存后立刻清掉。
function KeyField({ bridge, saved, fromEnv, onSaved }: { bridge: AgentBridge; saved: boolean; fromEnv?: boolean; onSaved(): void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(!saved);
  const [value, setValue] = useState("");
  const [empty, setEmpty] = useState(false);
  const [failed, setFailed] = useState<string>();
  const close = () => { setValue(""); setEmpty(false); setEditing(false); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) { setEmpty(true); return; }
    void bridge.saveApiKey(value.trim()).then(() => { close(); setFailed(undefined); onSaved(); }, (error: unknown) => setFailed(error instanceof Error ? error.message : String(error)));
  };

  if (!editing) {
    return (
      <div className="field">
        <span className="field__label">{t("settingsApiKey")}</span>
        <div className="field__row">
          <span className="field__status"><Check size={14} aria-hidden />{t(fromEnv ? "settingsKeyFromEnv" : "settingsKeySaved")}</span>
          <button type="button" className="btn" onClick={() => setEditing(true)}>{t(fromEnv ? "settingsKeySaveHere" : "settingsKeyReplace")}</button>
        </div>
        <p className="field__hint">{t("settingsKeyHint")}</p>
      </div>
    );
  }
  return (
    <form className="field" onSubmit={submit}>
      <label className="field__label" htmlFor="api-key">{t("settingsApiKey")}</label>
      <div className="field__row">
        <input
          id="api-key"
          type="password"
          autoComplete="off"
          autoFocus={saved}
          className="field__input field__input--grow"
          placeholder={t("settingsKeyNew")}
          value={value}
          aria-invalid={empty}
          onChange={(event) => { setValue(event.target.value); setEmpty(false); }}
        />
        <button type="submit" className="btn btn--primary">{t("settingsKeySave")}</button>
        {saved && <button type="button" className="btn btn--ghost" onClick={close}>{t("settingsKeyCancel")}</button>}
      </div>
      {empty && <p className="field__error" role="alert">{t("settingsKeyEmpty")}</p>}
      {failed && <p className="field__error" role="alert">{failed}</p>}
    </form>
  );
}

/** 浮在主界面上的设置窗口。点外面、按 Esc 或点叉都能关。 */
export function SettingsDialog({ bridge, settings, initial, onSaved, onClose }: SettingsDialogProps) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [section, setSection] = useState(initial);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const [baseURL, setBaseURL] = useState(settings.baseURL);
  const [model, setModel] = useState(settings.model);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState<string>();
  /** 保存后真的连一次：能用几个模型，或者没连上的原因。 */
  const [link, setLink] = useState<{ count: number } | { error: string }>();
  const dirty = baseURL.trim() !== settings.baseURL || model.trim() !== settings.model;
  const badUrl = !/^https?:\/\/\S+$/.test(baseURL.trim());
  const save = (patch: Parameters<AgentBridge["saveSettings"]>[0]) => bridge.saveSettings(patch).then((next) => {
    onSaved(next);
    setFailed(undefined);
    if (patch.baseURL) { setBaseURL(next.baseURL); setModel(next.model); }
    return next;
  }, (error: unknown) => { setFailed(reason(error)); throw error; });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (badUrl || !model.trim()) return;
    setLink(undefined);
    save({ baseURL: baseURL.trim(), model: model.trim() }).then((next) => {
      setSaved(true);
      if (next.hasApiKey) bridge.listModels().then((list) => setLink({ count: list.length }), (error: unknown) => setLink({ error: reason(error) }));
    }, () => {});
  };

  const { dataDir } = settings;
  const movable = dataDir && bridge.changeDataDir;
  const set = (patch: Parameters<AgentBridge["saveSettings"]>[0]) => { save(patch).catch(() => {}); };
  const [cleared, setCleared] = useState(false);
  const [wishes, setWishes] = useState(settings.instructions);
  const written = useRef(wishes);
  const stored = useRef(wishes);
  /** 离开输入框或关掉窗口就存。 */
  const keep = () => {
    const instructions = written.current.trim();
    if (instructions === stored.current) return;
    stored.current = instructions;
    set({ instructions });
  };
  const leave = useRef(keep);
  leave.current = keep;
  useEffect(() => () => leave.current(), []);

  return (
    <dialog ref={dialog} className="settings" aria-labelledby="settings-title" onClose={onClose} onMouseDown={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div className="settings__box">
        <header className="settings__head">
          <h1 id="settings-title">{t("settingsTitle")}</h1>
          <button type="button" className="iconbtn" aria-label={t("settingsClose")} title={t("settingsClose")} onClick={() => dialog.current?.close()}><X size={17} aria-hidden /></button>
        </header>
        <nav className="settings__nav" aria-label={t("settingsTitle")}>
          {SECTIONS.map(({ id, icon: Icon, label }) => (
            <button key={id} type="button" className="navitem" aria-current={section === id ? "page" : undefined} onClick={() => setSection(id)}><Icon size={16} aria-hidden />{t(label)}</button>
          ))}
        </nav>
        <div key={section} className="settings__body">
          {failed !== undefined && <p className="field__error" role="alert">{t("notDone")}{failed}</p>}
          {section === "general" && (
            <div>
              <Profile bridge={bridge} settings={settings} onSaved={onSaved} />
              <Segmented name="language" label={t("settingsLanguage")} options={LANGUAGES} value={settings.language} onChange={(language) => { save({ language }).catch(() => {}); }} />
            </div>
          )}
          {section === "look" && (
            <div>
              <ThemePicker value={settings.appearance} onChange={(appearance) => { set({ appearance }); }} />
              <Size name="uiSize" label={t("settingsUiSize")} value={settings.uiSize} onChange={(uiSize) => set({ uiSize })} />
              <Size name="replySize" label={t("settingsReplySize")} value={settings.replySize} onChange={(replySize) => set({ replySize })} />
              <Size name="codeSize" label={t("settingsCodeSize")} value={settings.codeSize} onChange={(codeSize) => set({ codeSize })} />
              <div className="sample msg" inert><Markdown source={t("settingsSample")} /></div>
              <Toggle label={t("settingsWrap")} on={settings.wrapCode} onChange={(wrapCode) => set({ wrapCode })} />
              <Toggle label={t("settingsWide")} hint={t("settingsWideHint")} on={settings.wide} onChange={(wide) => set({ wide })} />
              <Toggle label={t("settingsCalm")} hint={t("settingsCalmHint")} on={settings.calm} onChange={(calm) => set({ calm })} />
              {LOOK.some((name) => settings[name] !== DEFAULTS[name]) && <button type="button" className="btn settings__reset" onClick={() => set(Object.fromEntries(LOOK.map((name) => [name, DEFAULTS[name]])))}>{t("settingsReset")}</button>}
            </div>
          )}
          {section === "chat" && (
            <div>
              <Instructions value={wishes} onChange={(text) => { setWishes(text); written.current = text; }} onSave={keep} />
              <Segmented name="send" label={t("settingsSend")} options={SEND} value={settings.sendWith} onChange={(sendWith) => set({ sendWith })} />
              <Toggle label={t("settingsFold")} hint={t("settingsFoldHint")} on={settings.foldSteps} onChange={(foldSteps) => set({ foldSteps })} />
            </div>
          )}
          {section === "notice" && (
            <div>
              <p className="field__hint settings__intro">{t("settingsNoticeHint")}</p>
              <Toggle label={t("settingsNotifyAsk")} hint={t("settingsNotifyAskHint")} on={settings.notifyAsk} onChange={(notifyAsk) => set({ notifyAsk })} />
              <Toggle label={t("settingsNotifyDone")} on={settings.notifyDone} onChange={(notifyDone) => set({ notifyDone })} />
              <Toggle label={t("settingsSound")} on={settings.sound} onChange={(sound) => set({ sound })} />
            </div>
          )}
          {section === "keys" && <dl className="keys">{KEYS.map(([label, key]) => <div key={label}><dt>{t(label)}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>}
          {section === "model" && (
            <>
              <form className="form" onSubmit={submit}>
                <div className="field">
                  <label className="field__label" htmlFor="base-url">{t("settingsBaseUrl")}</label>
                  <input id="base-url" className="field__input mono" maxLength={500} value={baseURL} aria-invalid={badUrl} onChange={(event) => { setBaseURL(event.target.value); setSaved(false); }} />
                  {badUrl && <p className="field__error" role="alert">{t("settingsUrlInvalid")}</p>}
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="model">{t("settingsModel")}</label>
                  <input id="model" className="field__input mono" maxLength={200} value={model} onChange={(event) => { setModel(event.target.value); setSaved(false); }} />
                </div>
                <div className="form__actions">
                  <button type="submit" className="btn btn--primary" disabled={!dirty || badUrl || !model.trim()}>{t("settingsSave")}</button>
                  <span className="form__status" role="status">{dirty ? t("settingsUnsaved") : saved ? t("settingsSaved") : ""}</span>
                </div>
                {link && ("count" in link ? <p className="field__hint" role="status">{t("settingsLinked", link.count)}</p> : <p className="field__error" role="alert">{t("settingsNotLinked", link.error)}</p>)}
              </form>
              <div className="form form--next">
                <KeyField bridge={bridge} key={String(settings.hasApiKey)} saved={settings.hasApiKey} fromEnv={settings.keyFromEnv} onSaved={() => { void bridge.getSettings().then(onSaved); }} />
              </div>
            </>
          )}
          {section === "data" && (
            <div className="form">
            {movable && <div className="field">
              <span className="field__label">{t("settingsDataDir")}</span>
              <div className="field__row">
                <span className="field__status mono">{shortPath(dataDir)}</span>
                <button type="button" className="btn" onClick={() => { void bridge.changeDataDir?.(); }}>{t("settingsDataDirChange")}</button>
              </div>
              <p className="field__hint">{t("settingsDataDirHint")}</p>
            </div>}
              <div className="field">
                <span className="field__label">{t("browserTitle")}</span>
                <div className="field__row"><button type="button" className="btn" onClick={() => { bridge.clearBrowser().then((done) => { if (done) setCleared(true); }, (error: unknown) => setFailed(reason(error))); }}>{t("browserClear")}</button>{cleared && <span className="field__status" role="status"><Check size={14} aria-hidden />{t("settingsCleared")}</span>}</div>
                <p className="field__hint">{t("settingsBrowserHint")}</p>
              </div>
            </div>
          )}
        </div>
        <p className="settings__note">{t("settingsLead")}</p>
      </div>
    </dialog>
  );
}
