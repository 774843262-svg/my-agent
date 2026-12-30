import { Ban, Check, EyeOff, LockKeyholeOpen, X, Zap, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import type { HookPoint, RedactionType, StoredEvent } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { formatClock } from "../lib/format";
import { buildPrivacyRecords, summarizePrivacy, type Disposition } from "../lib/privacy";
import { SafeText } from "./Text";

const TYPES: readonly { type: RedactionType; label: MessageKey }[] = [
  { type: "phone", label: "typePhone" },
  { type: "id_card", label: "typeIdCard" },
  { type: "bank_card", label: "typeBankCard" },
  { type: "email", label: "typeEmail" },
  { type: "api_key", label: "typeApiKey" },
  { type: "landline", label: "typeLandline" },
  { type: "passport", label: "typePassport" },
  { type: "travel_permit", label: "typeTravelPermit" },
  { type: "company_id", label: "typeCompanyId" },
  { type: "fund_account", label: "typeFundAccount" },
  { type: "card_auth", label: "typeCardAuth" },
  { type: "otp", label: "typeOtp" },
];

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

export function PrivacyPage({ events }: { events: StoredEvent[] | null }) {
  const { t, lang } = useI18n();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const records = useMemo(() => buildPrivacyRecords(events ?? []), [events]);
  const summary = useMemo(() => summarizePrivacy(records), [records]);
  const shown = filter === "all" ? records : records.filter((record) => record.disposition === filter);
  const typeName = (type: RedactionType) => t(TYPES.find((item) => item.type === type)?.label ?? "privacyNone");

  return (
    <main className="main main--page">
      <div className="main__scroll">
        <div className="page">
          <div className="page__head">
            <h1 className="page__title">{t("privacyTitle")}</h1>
            {!events ? <p className="page__sub">{t("privacyNoSession")}</p> : (
              <div className="summary">
                <p>{summary.total > 0 ? t("privacySummary", summary.total, summary.kinds) : t("privacySummaryNone")}</p>
              </div>
            )}
          </div>
          {events && (
            <>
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
            </>
          )}
        </div>
      </div>
    </main>
  );
}
