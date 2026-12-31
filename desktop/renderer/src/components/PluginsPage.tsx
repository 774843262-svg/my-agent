import { Check, FolderInput, LoaderCircle, PencilLine, Plug, Plus, Trash2 } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { AgentBridge, Origin, Plugins, SkillInfo } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { FEATURES, lookOf, ORIGINS, serverOrigin, SERVERS, skillText } from "../lib/plugins";
import { Notice } from "./Notice";
import { SafeText } from "./Text";

const TABS = [["skills", "pluginsSkills"], ["servers", "pluginsServers"], ["features", "pluginsFeatures"]] as const satisfies [string, MessageKey][];
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) {
  return <label className="switch"><input type="checkbox" role="switch" aria-label={label} checked={on} onChange={(event) => onChange(event.target.checked)} /><i /></label>;
}

function Card({ icon, tone, title, tag, text, control, children }: { icon: ReactNode; tone: string; title: string; tag?: ReactNode; text: ReactNode; control?: ReactNode; children?: ReactNode }) {
  return (
    <li className="plugin">
      <span className={`tile tile--${tone}`}>{icon}</span>
      <div className="plugin__head"><strong><SafeText text={title} /></strong>{tag}</div>
      {control}
      <p className="plugin__text">{text}</p>
      {children && <div className="plugin__foot">{children}</div>}
    </li>
  );
}

/** 从哪来：自制、官方、开源或我的。 */
function OriginTag({ origin, by, title }: { origin: Origin; by?: string; title?: string }) {
  const { t } = useI18n();
  return <span className={`plugin__tag plugin__tag--${origin}`} title={title}>{t(ORIGINS[origin])}{by && ` · ${by}`}</span>;
}
const ORDER: Origin[] = ["mine", "own", "official", "open"];

/** 弹出的小表单：新建技能、添加连接。 */
function FormDialog({ opener, title, fields, onOpen, onSubmit }: {
  opener: ReactNode; title: string;
  fields: { name: string; label: string; hint?: string; pattern?: string; long?: boolean; type?: string; value?: string }[];
  /** 打开前先准备内容，例如读出要改的技能。 */
  onOpen?(): Promise<void>;
  onSubmit(values: Record<string, string>): Promise<unknown>;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string>();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value).trim()]));
    onSubmit(values).then(() => { dialog.current?.close(); form.reset(); setError(undefined); }, (reason: unknown) => setError(message(reason)));
  };
  return (
    <>
      <button type="button" className={onOpen ? "btn btn--ghost btn--sm" : "btn btn--sm"} onClick={() => { void Promise.resolve(onOpen?.()).then(() => dialog.current?.showModal(), (reason: unknown) => setError(message(reason))); }}>{opener}</button>
      <dialog ref={dialog} className="settings formdialog" aria-label={title} onMouseDown={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <form className="form" onSubmit={submit}>
          <h2>{title}</h2>
          {fields.map(({ name, label, hint, pattern, long, type = "text", value }) => (
            <label key={name} className="field">
              <span className="field__label">{label}</span>
              {long
                ? <textarea key={value} name={name} required rows={long && value ? 14 : 9} defaultValue={value} className="field__input field__input--long" />
                : <input key={value} name={name} required defaultValue={value} type={type} pattern={pattern} className="field__input" autoComplete="off" spellCheck={false} />}
              {hint && <span className="field__hint">{hint}</span>}
            </label>
          ))}
          {error !== undefined && <p className="field__error" role="alert">{error}</p>}
          <div className="form__actions">
            <button type="submit" className="btn btn--primary">{t("pluginsSave")}</button>
            <button type="button" className="btn btn--ghost" onClick={() => dialog.current?.close()}>{t("pluginsCancel")}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

/** 看和改自己的技能。 */
function EditSkill({ bridge, skill, onChange }: { bridge: AgentBridge; skill: SkillInfo; onChange(): Promise<void> }) {
  const { t } = useI18n();
  const [saved, setSaved] = useState<{ description: string; body: string; files: string[] }>();
  return (
    <FormDialog
      opener={<><PencilLine size={13} aria-hidden />{t("skillEdit")}</>} title={`${t("skillEdit")} /${skill.name}`}
      onOpen={async () => { const next = await bridge.readSkill(skill.name); flushSync(() => setSaved(next)); }}
      fields={[
        { name: "description", label: t("skillDescription"), hint: t("skillDescriptionHint"), value: saved?.description },
        { name: "body", label: t("skillBody"), hint: saved?.files.length ? t("skillFiles", saved.files.join("、")) : t("skillBodyHint"), long: true, value: saved?.body },
      ]}
      onSubmit={({ description = "", body = "" }) => bridge.saveSkill({ name: skill.name, description, body }, true).then(onChange)}
    />
  );
}

/** 连一次看看能不能用，并列出工具。 */
function TestButton({ bridge, name }: { bridge: AgentBridge; name: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ busy?: boolean; tools?: string[]; error?: string }>({});
  const test = () => {
    setState({ busy: true });
    bridge.testServer(name).then((tools) => setState({ tools }), (error: unknown) => setState({ error: message(error) }));
  };
  return (
    <>
      <button type="button" className="btn btn--ghost btn--sm" disabled={state.busy} onClick={test}>
        {state.busy ? <LoaderCircle size={13} className="spin" aria-hidden /> : <Plug size={13} aria-hidden />}{t(state.busy ? "pluginsTesting" : "pluginsTest")}
      </button>
      {state.tools && <span className="plugin__ok" title={state.tools.join("\n")}><Check size={13} aria-hidden />{t("pluginsTestOk", state.tools.length)}</span>}
      {state.error !== undefined && <span className="field__error" role="alert">{state.error}</span>}
    </>
  );
}

interface PluginsPageProps { bridge: AgentBridge; plugins: Plugins | undefined; /** 整页都没读出来的原因。 */ failed: string | undefined; onChange(): Promise<void>; onUse(skill: SkillInfo): void }

export function PluginsPage({ bridge, plugins, failed, onChange, onUse }: PluginsPageProps) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("skills");
  const [error, setError] = useState<string>();
  const run = (task: Promise<unknown>) => { task.then(onChange).then(() => setError(undefined), (reason: unknown) => setError(message(reason))); };
  const remove = (label: string, action: () => Promise<void>) => (
    <button type="button" className="btn btn--ghost btn--sm" aria-label={`${t("notebookRemove")} ${label}`} title={t("notebookRemove")} onClick={() => run(action())}><Trash2 size={13} aria-hidden /></button>
  );
  const skillCard = (skill: SkillInfo) => {
    const [Icon, tone] = lookOf(skill);
    const { title, description } = skillText(skill, lang);
    return (
      <Card
        key={skill.name} icon={<Icon size={18} aria-hidden />} tone={tone} title={title} tag={<OriginTag origin={skill.origin} by={skill.source?.by} title={skill.source && `${skill.source.license}\n${skill.source.url}`} />} text={<SafeText text={description} />}
        control={<Switch label={title} on={skill.on} onChange={(on) => run(bridge.setPlugin("skill", skill.name, on))} />}
      >
        <code>/{skill.name}</code>
        {!skill.builtin && <EditSkill bridge={bridge} skill={skill} onChange={onChange} />}
        {!skill.builtin && remove(title, () => bridge.removeSkill(skill.name))}
        <button type="button" className="btn btn--ghost btn--sm plugin__use" disabled={!skill.on} aria-label={`${t("pluginsUse")} ${title}`} onClick={() => onUse(skill)}>{t("pluginsUse")}</button>
      </Card>
    );
  };
  const about = (name: string) => SERVERS[name]?.[lang === "zh" ? 0 : 1];

  return (
    <main className="main main--page">
      <div className="main__scroll">
        <div className="page page--wide">
          <div className="page__head">
            <h1 className="page__title">{t("pluginsTitle")}</h1>
            <p className="page__sub">{t("pluginsLead")}</p>
          </div>
          <div className="segmented segmented--page" role="radiogroup" aria-label={t("pluginsTitle")}>
            {TABS.map(([id, label]) => (
              <label key={id} className="segmented__option"><input type="radio" name="plugins" checked={tab === id} onChange={() => setTab(id)} /><span>{t(label)}</span></label>
            ))}
          </div>
          {error !== undefined && <Notice bad title={t("pluginsFailed")} detail={error} />}
          {!plugins && failed !== undefined && <Notice bad title={t("pluginsLoadFailed")} detail={failed}><button type="button" className="btn btn--sm" onClick={() => { onChange().catch(() => {}); }}>{t("noticeRetry")}</button></Notice>}
          {!plugins && failed === undefined && <div className="loading" role="status"><span className="loading__text">{t("pluginsLoading")}</span>{["62%", "88%", "74%"].map((width) => <div key={width} className="loading__line" style={{ width }} />)}</div>}
          {plugins && tab === "skills" && (
            <>
              {[true, false].map((workflow) => (
                <section key={String(workflow)} className="section">
                  <div className="section__head">
                    <h2 className="section__title">{t(workflow ? "pluginsWorkflows" : "pluginsSkillsOnly")}</h2>
                    {workflow && (
                      <div className="field__row">
                        <button type="button" className="btn btn--sm" onClick={() => run(bridge.importSkill())}><FolderInput size={13} aria-hidden />{t("skillImport")}</button>
                        <FormDialog
                          opener={<><Plus size={13} aria-hidden />{t("skillNew")}</>} title={t("skillNew")}
                          fields={[
                            { name: "name", label: t("skillName"), hint: t("skillNameHint"), pattern: "[a-z0-9]+(-[a-z0-9]+)*" },
                            { name: "description", label: t("skillDescription"), hint: t("skillDescriptionHint") },
                            { name: "body", label: t("skillBody"), hint: t("skillBodyHint"), long: true },
                          ]}
                          onSubmit={({ name = "", description = "", body = "" }) => bridge.saveSkill({ name, description, body }).then(onChange)}
                        />
                      </div>
                    )}
                  </div>
                  <ul className="plugins">{plugins.skills.filter((skill) => skill.workflow === workflow).toSorted((a, b) => ORDER.indexOf(a.origin) - ORDER.indexOf(b.origin)).map(skillCard)}</ul>
                </section>
              ))}
            </>
          )}
          {plugins && tab === "servers" && (
            <>
              <section className="section">
                <div className="section__head">
                  <h2 className="section__title">{t("serversAdded")}</h2>
                  <FormDialog
                    opener={<><Plus size={13} aria-hidden />{t("serverNew")}</>} title={t("serverNew")}
                    fields={[
                      { name: "name", label: t("skillName"), hint: t("skillNameHint"), pattern: "[a-z0-9\\-]{1,20}" },
                      { name: "url", label: t("serverUrl"), hint: t("serverUrlHint"), type: "url" },
                    ]}
                    onSubmit={({ name = "", url = "" }) => bridge.addServer(name, url).then(onChange)}
                  />
                </div>
                {plugins.servers.length === 0 && <p className="records__empty">{t("serversEmpty")}</p>}
                <ul className="plugins">
                  {plugins.servers.map(({ name, on, url, command, known }) => (
                    <Card
                      key={name} icon={<Plug size={18} aria-hidden />} tone={url ? "blue" : "green"} title={name} tag={<>{known && <OriginTag origin={serverOrigin(name)} />}<span className="plugin__tag">{t(url ? "serverRemote" : "serverLocal")}</span></>} text={about(name) ?? <SafeText text={url ?? command ?? ""} />}
                      control={<Switch label={name} on={on} onChange={(next) => run(bridge.setPlugin("server", name, next))} />}
                    >
                      <TestButton bridge={bridge} name={name} />{remove(name, () => bridge.removeServer(name))}
                    </Card>
                  ))}
                </ul>
              </section>
              {plugins.catalog.length > 0 && (
                <section className="section">
                  <h2 className="section__title">{t("serversCatalog")}</h2>
                  <ul className="plugins">
                    {plugins.catalog.map(({ name, url }) => (
                      <Card
                        key={name} icon={<Plug size={18} aria-hidden />} tone="grey" title={name} tag={<OriginTag origin={serverOrigin(name)} />} text={about(name) ?? url}
                        control={<button type="button" className="btn btn--sm" aria-label={`${t("pluginsAdd")} ${name}`} onClick={() => run(bridge.addServer(name, url))}><Plus size={13} aria-hidden />{t("pluginsAdd")}</button>}
                      />
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
          {plugins && tab === "features" && (
            <ul className="plugins plugins--one">
              {plugins.features.map(({ id, on, ready }) => {
                const { icon: Icon, tone, title, hint, missing } = FEATURES[id];
                return (
                  <Card key={id} icon={<Icon size={18} aria-hidden />} tone={tone} title={t(title)} text={t(hint)} control={<Switch label={t(title)} on={on} onChange={(next) => run(bridge.setPlugin("feature", id, next))} />}>
                    {!ready && missing && <span className="plugin__missing">{t(missing)}</span>}
                    {!ready && id === "computer" && <button type="button" className="btn btn--sm" onClick={() => run(bridge.allowComputer())}>{t("featureComputerAllow")}</button>}
                  </Card>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </main>
  );
}
