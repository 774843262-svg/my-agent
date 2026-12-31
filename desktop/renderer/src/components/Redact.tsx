import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import type { RedactionType } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";

const LABEL: Record<RedactionType, MessageKey> = {
  phone: "redactPhone",
  id_card: "redactIdCard",
  bank_card: "redactBankCard",
  email: "redactEmail",
  api_key: "redactApiKey",
  landline: "redactLandline",
  passport: "redactPassport",
  travel_permit: "redactTravelPermit",
  company_id: "redactCompanyId",
  fund_account: "redactFundAccount",
  card_auth: "redactCardAuth",
  otp: "redactOtp",
};

interface RedactProps {
  type: RedactionType;
  index: number;
  token?: string | undefined;
  /** 放在按钮里时不能再单独聚焦，只显示遮盖条。 */
  plain?: boolean;
}

export function Redact({ type, index, token, plain }: RedactProps) {
  const { t } = useI18n();
  const id = useId();
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const label = t(LABEL[type], index);

  useEffect(() => {
    if (!at) return;
    const hide = () => setAt(null);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    window.addEventListener("scroll", hide, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [at]);

  if (plain) return <span className="redact" data-token={token}>{label}</span>;

  const show = (target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    const center = rect.left + rect.width / 2;
    setAt({ left: Math.min(Math.max(center, 152), window.innerWidth - 152), top: rect.top });
  };

  return (
    <>
      <span
        className="redact"
        data-token={token}
        tabIndex={0}
        aria-describedby={at ? id : undefined}
        onMouseEnter={(event) => show(event.currentTarget)}
        onMouseLeave={() => setAt(null)}
        onFocus={(event) => show(event.currentTarget)}
        onBlur={() => setAt(null)}
      >
        {label}
      </span>
      {at && createPortal(
        <span id={id} role="tooltip" className="tooltip" style={at}>{t("redactTip")}</span>,
        document.body,
      )}
    </>
  );
}
