import { GitBranch, ShieldAlert, TriangleAlert } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { ApprovalAction } from "../bridge/types";
import { CloseCorner } from "./Close";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { shortPath } from "../lib/format";
import { reason as reasonOf } from "../lib/reason";
import { countHidden } from "../lib/visibleText";
import { DiffView } from "./DiffView";
import { ConcernNote } from "./Origins";
import { SafeText } from "./Text";

const TITLES: Record<string, MessageKey> = {
  set_reminder: "approvalRemindTitle",
  cancel_reminder: "approvalCancelRemindTitle",
  schedule_task: "approvalTaskTitle",
  cancel_task: "approvalCancelTaskTitle",
  remember: "approvalRememberTitle",
  forget: "approvalForgetTitle",
  create_document: "approvalCreateTitle",
  create_spreadsheet: "approvalCreateTitle",
  create_slides: "approvalCreateTitle",
  run_code: "approvalCodeTitle",
  browser_open: "approvalBrowseTitle",
  browser_read: "approvalPageTitle",
  browser_action: "approvalPageActTitle",
  computer_read: "approvalLookTitle",
  computer_action: "approvalOperateTitle",
};

interface ApprovalPanelProps {
  /** 哪个子智能体在问。 */
  branch?: string | undefined;
  action: ApprovalAction;
  onDecide(approved: boolean, reason?: string, remember?: boolean): Promise<void>;
}

function describe(action: ApprovalAction): { heading: MessageKey; label: MessageKey; value: string; content: string } {
  switch (action.kind) {
    case "shell": return { heading: "approvalShellTitle", label: "approvalCwd", value: shortPath(action.cwd), content: action.command };
    case "edit": return { heading: "approvalEditTitle", label: "approvalFile", value: action.path, content: action.oldText + action.newText };
    case "tool": return { heading: TITLES[action.name] ?? (action.external ? "approvalExternalTitle" : "approvalToolTitle"), label: "approvalTool", value: action.name, content: action.detail };
  }
}

export function ApprovalPanel({ action, branch, onDecide }: ApprovalPanelProps) {
  const { t } = useI18n();
  const title = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const denyButton = useRef<HTMLButtonElement>(null);
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [more, setMore] = useState(false);

  // 焦点落在标题上，按下的回车不会变成“允许”。用户正在输入框里打字时不抢，不然会丢字。
  useEffect(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLTextAreaElement && active.value)) title.current?.focus({ preventScroll: true });
  }, []);

  // 从填写理由退回来时，焦点回到“拒绝”按钮。
  const returning = useRef(false);
  useLayoutEffect(() => {
    if (!denying && returning.current) denyButton.current?.focus();
    returning.current = false;
  }, [denying]);

  const measure = () => {
    const element = body.current;
    if (element) setMore(element.scrollHeight - element.scrollTop - element.clientHeight > 8);
  };
  useLayoutEffect(() => {
    if (!body.current) return;
    const observer = new ResizeObserver(measure);
    observer.observe(body.current);
    return () => observer.disconnect();
  }, []);

  const decide = (approved: boolean, remember?: boolean) => {
    if (busy) return;
    setBusy(true);
    const text = reason.trim();
    onDecide(approved, approved || !text ? undefined : text, remember).catch((error: unknown) => { setBusy(false); setFailed(reasonOf(error)); });
  };
  const confirmDeny = (event: FormEvent) => { event.preventDefault(); decide(false); };
  const back = () => { returning.current = true; setDenying(false); };

  const { heading, label, value, content } = describe(action);
  const hidden = countHidden(value + content);
  const canRemember = action.kind !== "edit" && action.canRemember;

  return (
    <section className="approval" aria-label={t("ariaApproval")}>
      <CloseCorner label={t("approvalClose")} disabled={busy} onClick={() => decide(false)} />
      <h2 ref={title} className="approval__title" tabIndex={-1}>
        <ShieldAlert size={16} aria-hidden />
        {t(heading)}
        {branch && <span className="approval__branch"><GitBranch size={12} aria-hidden /><SafeText text={branch} /></span>}
      </h2>
      <dl className="approval__meta">
        <dt>{t(label)}</dt>
        <dd className="mono"><SafeText text={value} /></dd>
      </dl>
      {action.concern && <ConcernNote concern={action.concern} />}
      <div ref={body} className="approval__body" tabIndex={0} onScroll={measure}>
        {action.kind === "edit"
          ? <DiffView oldText={action.oldText} newText={action.newText} startLine={action.startLine} />
          : <pre className="command"><SafeText text={content} /></pre>}
      </div>
      {more && <p className="approval__more">{t("approvalMore")}</p>}
      {action.kind === "shell" && action.network && <p className="approval__warn"><TriangleAlert size={14} aria-hidden />{t("approvalNetwork")}</p>}
      {action.kind === "tool" && action.sensitive && <p className="approval__warn"><TriangleAlert size={14} aria-hidden />{t("approvalSensitive")}</p>}
      {hidden > 0 && <p className="approval__warn"><TriangleAlert size={14} aria-hidden />{t("approvalHiddenChars", hidden)}</p>}
      {failed !== undefined && <p className="field__error" role="alert">{failed}</p>}
      {denying ? (
        <form className="approval__actions approval__actions--deny" onSubmit={confirmDeny}>
          <label className="approval__reason">
            {t("approvalReasonLabel")}
            <input
              autoFocus
              value={reason}
              maxLength={2000}
              placeholder={t("approvalReasonPlaceholder")}
              onChange={(event) => setReason(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === "Escape") back();
              }}
            />
          </label>
          <button type="submit" className="btn btn--danger" disabled={busy}>{t("approvalDenyConfirm")}</button>
          <button type="button" className="btn btn--ghost" disabled={busy} onClick={back}>{t("approvalBack")}</button>
        </form>
      ) : (
        <div className="approval__actions">
          <button type="button" className="btn btn--primary" disabled={busy} onClick={() => decide(true)}>{t("approvalAllow")}</button>
          {canRemember && <button type="button" className="btn" disabled={busy} onClick={() => decide(true, true)}>{t("approvalAlways")}</button>}
          {action.concern && <button type="button" className="btn" disabled={busy} onClick={() => decide(true, true)}>{t("approvalTrust")}</button>}
          <button ref={denyButton} type="button" className="btn" disabled={busy} onClick={() => setDenying(true)}>{t("approvalDeny")}</button>
          <span className="approval__hint">{t("approvalWaitHint")}</span>
        </div>
      )}
    </section>
  );
}
