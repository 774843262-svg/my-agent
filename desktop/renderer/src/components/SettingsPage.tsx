import { Check } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { AgentBridge, Settings } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { shortPath } from "../lib/format";

interface SettingsPageProps { bridge: AgentBridge; settings: Settings; onSaved(settings: Settings): void }

const LANGUAGES = [["zh", "langZh"], ["en", "langEn"]] as const;
const APPEARANCES = [["system", "appearanceSystem"], ["light", "appearanceLight"], ["dark", "appearanceDark"]] as const;

function Segmented<T extends string>({ name, label, options, value, onChange }: {
  name: string; label: string; options: readonly (readonly [T, MessageKey])[]; value: T; onChange(value: T): void;
}) {
  const { t } = useI18n();
  return (
    <div className="field" role="radiogroup" aria-label={label}>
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

export function SettingsPage({ bridge, settings, onSaved }: SettingsPageProps) {
  const { t } = useI18n();
  const [baseURL, setBaseURL] = useState(settings.baseURL);
  const [model, setModel] = useState(settings.model);
  const [saved, setSaved] = useState(false);
  const dirty = baseURL.trim() !== settings.baseURL || model.trim() !== settings.model;
  const badUrl = !/^https?:\/\/\S+$/.test(baseURL.trim());
  const save = (patch: Parameters<AgentBridge["saveSettings"]>[0]) => bridge.saveSettings(patch).then((next) => {
    onSaved(next);
    if (patch.baseURL) { setBaseURL(next.baseURL); setModel(next.model); }
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (badUrl || !model.trim()) return;
    void save({ baseURL: baseURL.trim(), model: model.trim() }).then(() => setSaved(true), () => {});
  };

  return (
    <main className="main main--page">
      <div className="main__scroll">
        <div className="page">
          <div className="page__head">
            <h1 className="page__title">{t("settingsTitle")}</h1>
            <p className="page__sub">{t("settingsLead")}</p>
          </div>
          <form className="form" onSubmit={submit}>
            <div className="field">
              <label className="field__label" htmlFor="base-url">{t("settingsBaseUrl")}</label>
              <input id="base-url" className="field__input mono" value={baseURL} aria-invalid={badUrl} onChange={(event) => { setBaseURL(event.target.value); setSaved(false); }} />
              {badUrl && <p className="field__error" role="alert">{t("settingsUrlInvalid")}</p>}
            </div>
            <div className="field">
              <label className="field__label" htmlFor="model">{t("settingsModel")}</label>
              <input id="model" className="field__input mono" value={model} onChange={(event) => { setModel(event.target.value); setSaved(false); }} />
            </div>
            <div className="form__actions">
              <button type="submit" className="btn btn--primary" disabled={!dirty || badUrl || !model.trim()}>{t("settingsSave")}</button>
              <span className="form__status" role="status">{dirty ? t("settingsUnsaved") : saved ? t("settingsSaved") : ""}</span>
            </div>
          </form>
          <div className="form form--next">
            <KeyField bridge={bridge} key={String(settings.hasApiKey)} saved={settings.hasApiKey} fromEnv={settings.keyFromEnv} onSaved={() => { void bridge.getSettings().then(onSaved); }} />
          </div>
          <div className="form form--next">
            {settings.dataDir && bridge.changeDataDir && (
              <div className="field">
                <span className="field__label">{t("settingsDataDir")}</span>
                <div className="field__row">
                  <span className="field__status mono">{shortPath(settings.dataDir)}</span>
                  <button type="button" className="btn" onClick={() => { void bridge.changeDataDir?.(); }}>{t("settingsDataDirChange")}</button>
                </div>
                <p className="field__hint">{t("settingsDataDirHint")}</p>
              </div>
            )}
            <Segmented name="language" label={t("settingsLanguage")} options={LANGUAGES} value={settings.language} onChange={(language) => { void save({ language }); }} />
            <Segmented name="appearance" label={t("settingsAppearance")} options={APPEARANCES} value={settings.appearance} onChange={(appearance) => { void save({ appearance }); }} />
          </div>
        </div>
      </div>
    </main>
  );
}
