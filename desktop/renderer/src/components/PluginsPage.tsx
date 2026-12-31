import { Check, FolderInput, Info, X, LoaderCircle, PencilLine, Plug, Plus, Trash2 } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { AgentBridge, Origin, Plugins, SkillInfo, ToolInfo } from "../bridge/types";
import { CloseCorner } from "./Close";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { FEATURE_NOTES, FEATURES, lookOf, ORIGINS, serverOrigin, SERVERS, skillText } from "../lib/plugins";
import { Markdown } from "./Markdown";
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

/** 每张卡片上的“详情”。打开时才去读内容。 */
function Details({ icon, tone, title, tag, onOpen, children, footer }: { icon: ReactNode; tone: string; title: string; tag?: ReactNode; onOpen?(): Promise<unknown>; children: ReactNode; footer?: ReactNode }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string>();
  const [ready, setReady] = useState(!onOpen);
  const open = () => {
    dialog.current?.showModal();
    setError(undefined);
    onOpen?.().then(() => setReady(true), (reason: unknown) => setError(message(reason)));
  };
  return (
    <>
      <button type="button" className="btn btn--ghost btn--sm" aria-label={`${t("pluginsDetails")} ${title}`} onClick={open}><Info size={13} aria-hidden />{t("pluginsDetails")}</button>
      <dialog ref={dialog} className="settings formdialog details" aria-label={title} onMouseDown={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div className="details__head">
          <span className={`tile tile--${tone}`}>{icon}</span><h2><SafeText text={title} /></h2>{tag}
          <button type="button" className="iconbtn" aria-label={t("pluginsClose")} title={t("pluginsClose")} onClick={() => dialog.current?.close()}><X size={16} aria-hidden /></button>
        </div>
        <div className="details__body">
          {error !== undefined ? <p className="field__error" role="alert">{error}</p> : ready ? children : <div className="loading__line" />}
        </div>
        {footer && <div className="details__foot" onClick={(event) => { if ((event.target as HTMLElement).closest("[data-close]")) dialog.current?.close(); }}>{footer}</div>}
      </dialog>
    </>
  );
}
function Part({ title, children }: { title: string; children: ReactNode }) {
  return <section className="details__part"><h3>{title}</h3>{children}</section>;
}
function ToolList({ tools }: { tools: readonly ToolInfo[] }) {
  return <ul className="details__tools">{tools.map(({ name, description }) => <li key={name}><code><SafeText text={name} /></code>{description && <span><SafeText text={description} /></span>}</li>)}</ul>;
}

function SkillDetails({ bridge, skill, onUse }: { bridge: AgentBridge; skill: SkillInfo; onUse(): void }) {
  const { t, lang } = useI18n();
  const [Icon, tone] = lookOf(skill);
  const { title, description } = skillText(skill, lang);
  const [read, setRead] = useState<{ body: string; files: string[] }>();
  return (
    <Details
      icon={<Icon size={18} aria-hidden />} tone={tone} title={title} tag={<OriginTag origin={skill.origin} by={skill.source?.by} />} onOpen={() => bridge.readSkill(skill.name).then(setRead)}
      footer={<><code>/{skill.name}</code><button type="button" className="btn btn--primary" data-close disabled={!skill.on} onClick={onUse}>{t("pluginsUse")}</button></>}
    >
      <Part title={t("skillDescription")}><p><SafeText text={description} /></p></Part>
      {/* 标题和上面的名字一样，不再写一遍。 */}
      <Part title={t("skillBody")}><div className="details__text"><Markdown source={(read?.body ?? "").replace(/^\s*#\s.*\n/, "")} /></div></Part>
      {!!read?.files.length && <Part title={t("detailsFiles")}><ul className="details__tools">{read.files.map((file) => <li key={file}><code><SafeText text={file} /></code></li>)}</ul></Part>}
      {skill.source && <Part title={t("detailsSource")}><p>{skill.source.by} · {skill.source.license}<br /><span className="details__url">{skill.source.url}</span></p></Part>}
    </Details>
  );
}

function ServerDetails({ bridge, name, about, url, command, tools, onFound, tag, tone, added }: { bridge: AgentBridge; name: string; about?: string | undefined; url?: string | undefined; command?: string | undefined; tools?: ToolInfo[] | undefined; onFound?(tools: ToolInfo[]): void; tag: ReactNode; tone: string; added: boolean }) {
  const { t } = useI18n();
  return (
    <Details icon={<Plug size={18} aria-hidden />} tone={tone} title={name} tag={tag} footer={added ? <TestButton bridge={bridge} name={name} {...(onFound && { onFound })} /> : undefined}>
      {about && <Part title={t("detailsAbout")}><p>{about}</p></Part>}
      <Part title={t(url ? "serverUrl" : "detailsCommand")}><p className="details__url"><SafeText text={url ?? command ?? ""} /></p></Part>
      <Part title={t("detailsData")}><p>{t(url ? "detailsRemote" : "detailsLocal")}</p></Part>
      <Part title={tools ? t("detailsToolCount", tools.length) : t("detailsTools")}>{tools ? <ToolList tools={tools} /> : <p>{t(added ? "detailsTest" : "detailsAdd")}</p>}</Part>
    </Details>
  );
}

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
      {/* 放在后面，打开时光标才会先落在输入框里。 */}
        <CloseCorner onClick={() => dialog.current?.close()} />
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
function TestButton({ bridge, name, onFound }: { bridge: AgentBridge; name: string; onFound?(tools: ToolInfo[]): void }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ busy?: boolean; tools?: ToolInfo[]; error?: string }>({});
  const test = () => {
    setState({ busy: true });
    bridge.testServer(name).then((tools) => { setState({ tools }); onFound?.(tools); }, (error: unknown) => setState({ error: message(error) }));
  };
  return (
    <>
      <button type="button" className="btn btn--ghost btn--sm" disabled={state.busy} onClick={test}>
        {state.busy ? <LoaderCircle size={13} className="spin" aria-hidden /> : <Plug size={13} aria-hidden />}{t(state.busy ? "pluginsTesting" : "pluginsTest")}
      </button>
      {state.tools && <span className="plugin__ok" title={state.tools.map((tool) => tool.name).join("\n")}><Check size={13} aria-hidden />{t("pluginsTestOk", state.tools.length)}</span>}
      {state.error !== undefined && <span className="field__error" role="alert">{state.error}</span>}
    </>
  );
}

interface PluginsPageProps { bridge: AgentBridge; plugins: Plugins | undefined; /** 整页都没读出来的原因。 */ failed: string | undefined; onChange(): Promise<void>; onUse(skill: SkillInfo): void }

export function PluginsPage({ bridge, plugins, failed, onChange, onUse }: PluginsPageProps) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("skills");
  const [error, setError] = useState<string>();
  /** 这次测试连接时列出来的工具。 */
  const [found, setFound] = useState<Record<string, ToolInfo[]>>({});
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
        <SkillDetails bridge={bridge} skill={skill} onUse={() => onUse(skill)} />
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
                  {plugins.servers.map(({ name, on, url, command, known, tools }) => (
                    <Card
                      key={name} icon={<Plug size={18} aria-hidden />} tone={url ? "blue" : "green"} title={name} tag={<>{known && <OriginTag origin={serverOrigin(name)} />}<span className="plugin__tag">{t(url ? "serverRemote" : "serverLocal")}</span></>} text={about(name) ?? <SafeText text={url ?? command ?? ""} />}
                      control={<Switch label={name} on={on} onChange={(next) => run(bridge.setPlugin("server", name, next))} />}
                    >
                      <ServerDetails bridge={bridge} name={name} about={about(name)} url={url} command={command} tools={found[name] ?? tools} onFound={(list) => setFound((old) => ({ ...old, [name]: list }))} tone={url ? "blue" : "green"} tag={<span className="plugin__tag">{t(url ? "serverRemote" : "serverLocal")}</span>} added />
                      <TestButton bridge={bridge} name={name} onFound={(list) => setFound((old) => ({ ...old, [name]: list }))} />{remove(name, () => bridge.removeServer(name))}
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
                      ><ServerDetails bridge={bridge} name={name} about={about(name)} url={url} tone="grey" tag={<OriginTag origin={serverOrigin(name)} />} added={false} /></Card>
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
                    <Details icon={<Icon size={18} aria-hidden />} tone={tone} title={t(title)}>
                      <Part title={t("detailsAbout")}><p>{t(hint)}</p></Part>
                      <Part title={t("detailsAsks")}><p>{FEATURE_NOTES[id].asks[lang === "zh" ? 0 : 1]}</p></Part>
                      <Part title={t("detailsToolCount", FEATURE_NOTES[id].tools.length)}><ToolList tools={FEATURE_NOTES[id].tools.map(([name, zh, en]) => ({ name, description: lang === "zh" ? zh : en }))} /></Part>
                    </Details>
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
