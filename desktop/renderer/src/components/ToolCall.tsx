import { AppWindow, Archive, Ban, ClipboardList, ListChecks, Palette, BellPlus, Globe, CalendarClock, Check, ChevronRight, CircleHelp, Code2, FileCheck2, FileText, FolderTree, LoaderCircle, NotebookPen, PencilLine, Plug, Presentation, Search, Sheet, Sparkles, SquareTerminal, Wrench, X, type LucideIcon } from "lucide-react";
import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { formatDuration } from "../lib/format";
import { targetOf, type ToolCall } from "../lib/timeline";
import { summarize } from "../lib/toolSummary";
import { DiffView } from "./DiffView";
import { SafeText, Template } from "./Text";

const ICONS: Record<string, LucideIcon> = {
  read_file: FileText,
  search: Search,
  edit_file: PencilLine,
  shell: SquareTerminal,
  list_files: FolderTree,
  ask_user: CircleHelp,
  set_reminder: BellPlus,
  schedule_task: CalendarClock,
  remember: NotebookPen,
  read_document: FileText,
  create_document: FileCheck2,
  create_spreadsheet: FileCheck2,
  create_slides: FileCheck2,
  run_code: Code2,
  draw: Palette,
  propose_spec: ClipboardList,
  update_spec: ListChecks,
  finish_spec: Archive,
  use_skill: Sparkles,
  list_apps: AppWindow,
  browser_open: Globe,
  browser_read: Globe,
  browser_action: Globe,
  computer_read: AppWindow,
  computer_action: AppWindow,
};

/** 打开 agent 生成的文件。 */
export const FileOpener = createContext<((path: string, reveal: boolean) => void) | undefined>(undefined);

// 一行摘要，点开看完整内容。没有可看的内容时这一行不能点。
function Row({ icon, running, summary, meta, error, children }: {
  icon: LucideIcon; running?: boolean; summary: ReactNode; meta: ReactNode; error?: boolean; children?: ReactNode;
}) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const Icon = running ? LoaderCircle : icon;
  return (
    <div className={error ? "tool tool--error" : "tool"}>
      <button
        type="button"
        className="tool__head"
        disabled={!children}
        aria-expanded={children ? open : undefined}
        aria-controls={children ? id : undefined}
        title={children ? t(open ? "collapseOutput" : "expandOutput") : undefined}
        onClick={() => setOpen(!open)}
      >
        <span className={running ? "tool__icon tool__icon--live" : "tool__icon"}><Icon size={14} className={running ? "spin" : undefined} aria-hidden /></span>
        <span className="tool__summary">{summary}</span>
        <span className="tool__meta">{meta}</span>
        {children ? <ChevronRight size={14} className={open ? "tool__chevron is-open" : "tool__chevron"} aria-hidden /> : <span />}
      </button>
      {children && (
        <div id={id} className={open ? "tool__panel is-open" : "tool__panel"} inert={!open}>
          <div className="tool__panel-inner">{children}</div>
        </div>
      )}
    </div>
  );
}

function ToolRow({ call }: { call: ToolCall }) {
  const { t } = useI18n();
  const { key, args, code, clause } = summarize(call);
  const { finished, approval } = call;
  const waiting = Boolean(approval && !call.decision);
  const { old_string: oldText, new_string: newText, code: program } = call.args;
  const values = clause ? [...args, t(clause.key, ...clause.args)] : args;
  // 不到一秒的用时没人关心。
  const meta = finished ? (finished.ms >= 1000 ? formatDuration(finished.ms) : null)
    : call.cancelled ? t("toolCancelled")
    : waiting ? <span className="tool__waiting">{t("toolAwaitingApproval")}</span>
    : call.name === "ask_user" ? <span className="tool__waiting">{t("toolAwaitingAnswer")}</span>
    : t("toolRunning");

  return (
    <Row
      icon={ICONS[call.name] ?? (call.name.startsWith("mcp__") ? Plug : Wrench)}
      running={!finished && !call.cancelled && !waiting && call.name !== "ask_user"}
      summary={<Template name={key} args={values} code={code} />}
      meta={call.decision?.decision === "user_approved" ? <>{meta}<span className="tool__ok" title={t("dispAllowed")}><Check size={13} aria-hidden /><span className="sr-only">{t("dispAllowed")}</span></span></> : meta}
      error={finished?.isError}
    >
      {finished && (
        <div className="tool__detail">
          {call.name === "edit_file" && typeof oldText === "string" && typeof newText === "string" && <DiffView oldText={oldText} newText={newText} />}
          {typeof program === "string" && <pre className="tool__output" aria-label={t("toolProgram")}><SafeText text={program} /></pre>}
          <pre className="tool__output" aria-label={t("toolOutput")}><SafeText text={finished.content} /></pre>
        </div>
      )}
    </Row>
  );
}

const KINDS: Record<string, { tone: string; icon: LucideIcon }> = {
  docx: { tone: "blue", icon: FileText }, pdf: { tone: "rose", icon: FileText },
  xlsx: { tone: "green", icon: Sheet }, pptx: { tone: "amber", icon: Presentation },
};

/** agent 做好的文件，一直露在外面，不跟着步骤收起。 */
export function FileCard({ call }: { call: ToolCall }) {
  const { t } = useI18n();
  const openFile = useContext(FileOpener);
  const { path } = call.args;
  if (!call.name.startsWith("create_") || !call.finished || call.finished.isError || typeof path !== "string") return null;
  const kind = path.split(".").at(-1)?.toLowerCase() ?? "";
  const { tone, icon: Icon } = KINDS[kind] ?? { tone: "grey", icon: FileText };
  return (
    <div className="filecard">
      <span className={`tile tile--${tone}`}><Icon size={20} aria-hidden /></span>
      <span className="filecard__name"><SafeText text={path.split("/").at(-1) ?? path} /><small>{kind.toUpperCase()}</small></span>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => openFile?.(path, true)}>{t("fileReveal")}</button>
      <button type="button" className="btn btn--sm" onClick={() => openFile?.(path, false)}>{t("fileOpen")}</button>
    </div>
  );
}

/** 被拦下或拒绝的调用，单独一行说明，不收起。 */
export const refused = (call: ToolCall) => call.decision?.decision === "deny" || call.decision?.decision === "user_denied";

function DecisionLine({ call }: { call: ToolCall }) {
  const edit = call.name === "edit_file";
  const decision = call.decision?.decision;
  const reason = call.decision?.reason;
  let name: MessageKey;
  let Icon = X;
  if (decision === "deny") {
    name = "decisionBlocked";
    Icon = Ban;
  } else if (decision === "user_denied") {
    name = edit ? (reason ? "decisionDeniedEdit" : "decisionDeniedEditPlain") : (reason ? "decisionDenied" : "decisionDeniedPlain");
  } else {
    name = edit ? "decisionCancelledEdit" : "decisionCancelled";
  }
  return (
    <div className={decision === "deny" ? "decision decision--bad" : "decision"}>
      <Icon size={14} aria-hidden />
      <span><Template name={name} args={[targetOf(call.name, call.args), reason ?? ""]} code={[0]} /></span>
    </div>
  );
}

export function ToolCallView({ call }: { call: ToolCall }) {
  const decision = call.decision?.decision;
  const decided = refused(call) || Boolean(call.approval && call.cancelled && !decision);
  return (
    <>
      {decided && <DecisionLine call={call} />}
      {!refused(call) && !(call.cancelled && !decision && call.approval) && <ToolRow call={call} />}
    </>
  );
}

const GROUP_AT = 5;

// 连续的读取和搜索。超过几条就收成一行，运行时只多露出正在进行的那一条。
export function ReadGroup({ calls }: { calls: ToolCall[] }) {
  const { t } = useI18n();
  if (calls.length < GROUP_AT) {
    return calls.map((call) => <ToolCallView key={call.callId} call={call} />);
  }
  const searches = calls.filter((call) => call.name === "search").length;
  const reads = calls.length - searches;
  const summary = !searches ? t("toolGroupReads", reads)
    : !reads ? t("toolGroupSearches", searches)
    : t("toolGroupBoth", reads, searches);
  const total = calls.reduce((sum, call) => sum + (call.finished?.ms ?? 0), 0);
  const current = calls.find((call) => !call.finished && !call.cancelled && call.decision?.decision !== "deny");
  return (
    <>
      <Row icon={FileText} summary={summary} meta={total >= 1000 ? formatDuration(total) : null}>
        <div className="tool__nested">{calls.map((call) => <ToolCallView key={call.callId} call={call} />)}</div>
      </Row>
      {current && <ToolRow call={current} />}
    </>
  );
}
