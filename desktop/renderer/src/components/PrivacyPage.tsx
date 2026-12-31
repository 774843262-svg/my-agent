import { Ban, Check, ChevronRight, EyeOff, LockKeyholeOpen, X, Zap, type LucideIcon } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import type { AgentBridge, Guard, HookPoint, RedactionType, Settings, StoredEvent } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { formatClock } from "../lib/format";
import { buildPrivacyRecords, summarizePrivacy, type Disposition } from "../lib/privacy";
import { reason } from "../lib/reason";
import { Notice } from "./Notice";
import { TYPE_NAMES } from "./Redact";
import { SafeText } from "./Text";
import { Toggle } from "./Toggle";

const TYPES = Object.entries(TYPE_NAMES).map(([type, label]) => ({ type: type as RedactionType, label }));
/** 规则能认出来的，姓名归人名识别管。 */
const SCOPE = TYPES.filter(({ type }) => type !== "name");

const STEPS: Record<HookPoint, MessageKey> = {
  user_input: "hookUserInput",
  model_request: "hookModelRequest",
  tool_args: "hookToolArgs",
  tool_call: "hookToolCall",
  tool_result: "hookToolResult",
  model_reply: "hookModelReply",
  tool_spec: "hookToolSpec",
};

const HANDLING: Record<Disposition, { label: MessageKey; icon: LucideIcon }> = {
  masked: { label: "dispMasked", icon: EyeOff },
  restored: { label: "dispRestored", icon: LockKeyholeOpen },
  intercepted: { label: "dispIntercepted", icon: Ban },
  allowed: { label: "dispAllowed", icon: Check },
  auto: { label: "dispAuto", icon: Zap },
  denied: { label: "dispDenied", icon: X },
};
const STATS = ["masked", "allowed", "auto", "intercepted", "denied"] as const;
const FILTERS = ["all", "masked", "restored", "intercepted", "allowed", "auto", "denied"] as const;

/** 点开才显示的一行。 */
function Fold({ title, note, children }: { title: string; note?: string | undefined; children: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section className="fold">
      <button type="button" className="field field--row fold__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="field__label">{title}</span><span className="fold__more">{note}{t(open ? "foldClose" : "foldOpen")}<ChevronRight size={15} aria-hidden /></span>
      </button>
      {open && <div className="fold__body">{children}</div>}
    </section>
  );
}

interface PrivacyPageProps { bridge: AgentBridge; settings: Settings; onSettings(settings: Settings): void; events: StoredEvent[] | null }

/** 敏感信息保护：开关、遮哪些、遮过什么。 */
export function PrivacyPage({ bridge, settings, onSettings, events }: PrivacyPageProps) {
  const { t } = useI18n();
  const { guard } = settings;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const set = (patch: Partial<Guard>) => {
    setBusy(true);
    bridge.saveSettings({ guard: { ...guard, ...patch } }).then((next) => { onSettings(next); setFailed(undefined); }, (error: unknown) => setFailed(reason(error))).finally(() => setBusy(false));
  };
  const masked = SCOPE.length - guard.skip.length;
  return (
    <main className="main main--page">
      <div className="main__scroll">
        <div className="page page--guard">
          <label className="guard">
            <span><h1 className="page__title">{t("guardTitle")}</h1><span className="page__sub">{t(guard.on ? "guardLead" : "guardOff")}</span></span>
            <span className="switch"><input type="checkbox" role="switch" aria-label={t("guardTitle")} checked={guard.on} disabled={busy} onChange={(event) => set({ on: event.target.checked })} /><i /></span>
          </label>
          {failed !== undefined && <Notice bad title={t("guardFailed")} detail={failed} />}
          <div className={guard.on ? "guard__rows" : "guard__rows guard__rows--off"}>
            <Toggle label={t("guardRules")} hint={t("guardRulesHint")} on={guard.rules} disabled={busy || !guard.on} onChange={(rules) => set({ rules })} />
            <Toggle label={t("guardNames")} hint={t("guardNamesHint")} on={guard.names} disabled={busy || !guard.on} onChange={(names) => set({ names })} />
            <Fold title={t("guardScope")} note={t("guardScopeCount", masked, SCOPE.length)}>
              <ul className="scope">
                {SCOPE.map(({ type, label }) => <li key={type}><Toggle label={t(label)} on={!guard.skip.includes(type)} disabled={busy || !guard.on || !guard.rules} onChange={(on) => set({ skip: on ? guard.skip.filter((item) => item !== type) : [...guard.skip, type] })} /></li>)}
              </ul>
            </Fold>
            <Fold title={t("guardHistory")}>{events ? <History events={events} /> : <p className="records__empty">{t("privacyNoSession")}</p>}</Fold>
          </div>
        </div>
      </div>
    </main>
  );
}

/** 当前会话遮过什么、放行过什么。 */
function History({ events }: { events: StoredEvent[] }) {
  const { t, lang } = useI18n();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const records = useMemo(() => buildPrivacyRecords(events), [events]);
  const summary = useMemo(() => summarizePrivacy(records), [records]);
  const shown = filter === "all" ? records : records.filter((record) => record.disposition === filter);
  const typeName = (type: RedactionType) => t(TYPES.find((item) => item.type === type)?.label ?? "privacyNone");

  return (
    <div className="page">
      <p>{summary.total > 0 ? t("privacySummary", summary.total, summary.kinds) : t("privacySummaryNone")}</p>
              <section className="section">
                <dl className="stats">
                  {STATS.map((key) => {
                    const { label, icon: Icon } = HANDLING[key];
                    return (
                      <div key={key} className={`stat stat--${key}`}>
                        <dt><Icon size={15} aria-hidden />{t(label)}</dt>
                        <dd>{key === "masked" ? summary.total : summary[key]}<small>{t(key === "masked" ? "unitPlaces" : "unitCalls")}</small></dd>
                      </div>
                    );
                  })}
                </dl>
              </section>
              <section className="section">
                <h2 className="section__title">{t("privacyTypesTitle")}</h2>
                <div className="mix" aria-hidden>
                  {TYPES.map(({ type }) => summary.byType[type] > 0 && <span key={type} className={`mix__part mix--${type}`} style={{ flexGrow: summary.byType[type] }} />)}
                </div>
                <ul className="mix__legend">
                  {TYPES.map(({ type, label }) => (
                    <li key={type} className={summary.byType[type] ? `mix--${type}` : "mix--none"}><i aria-hidden />{t(label)}<b>{summary.byType[type]}</b></li>
                  ))}
                </ul>
              </section>
              <section className="section">
                <div className="section__head">
                  <h2 className="section__title">{t("privacyRecordsTitle")}</h2>
                  <div className="filters">
                    {FILTERS.map((item) => (
                      <button key={item} type="button" className="filter" aria-pressed={filter === item} onClick={() => setFilter(item)}>
                        {t(item === "all" ? "privacyFilterAll" : HANDLING[item].label)}
                      </button>
                    ))}
                  </div>
                </div>
                {shown.length === 0 ? <p className="records__empty">{t("privacyEmpty")}</p> : (
                  <table className="records">
                    <thead>
                      <tr>
                        <th scope="col">{t("privacyColTime")}</th>
                        <th scope="col">{t("privacyColStep")}</th>
                        <th scope="col">{t("privacyColType")}</th>
                        <th scope="col" className="records__count">{t("privacyColCount")}</th>
                        <th scope="col">{t("privacyColHandling")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((record) => {
                        const { label, icon: Icon } = HANDLING[record.disposition];
                        const count = record.items.reduce((sum, item) => sum + item.count, 0);
                        return (
                          <tr key={record.key}>
                            <td className="records__time">{formatClock(record.ts, lang)}</td>
                            <td>
                              {t(STEPS[record.at])}
                              {record.target && <code className="records__target"><SafeText text={record.target} /></code>}
                            </td>
                            <td>{record.items.map((item) => typeName(item.type)).join(lang === "zh" ? "、" : ", ") || t("privacyDash")}</td>
                            <td className="records__count">{count || t("privacyDash")}</td>
                            <td><span className={`handling handling--${record.disposition}`}><Icon size={13} aria-hidden />{t(label)}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </section>
    </div>
  );
}
