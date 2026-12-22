import { ArrowUpRight, FolderOpen } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { shortPath } from "../lib/format";

const EXAMPLES: readonly MessageKey[] = ["emptyExample1", "emptyExample2"];

interface EmptyStateProps { workspace: string | null; onPick(): void; onExample(text: string): void }

export function EmptyState({ workspace, onPick, onExample }: EmptyStateProps) {
  const { t } = useI18n();
  return (
    <div className="empty">
      <div>
        <h1 className="empty__title">{t("emptyTitle")}</h1>
        <p className="empty__lead">{t("emptyLead")}</p>
      </div>
      <div className="empty__ws">
        <button type="button" className="btn" onClick={onPick}><FolderOpen size={14} aria-hidden />{t("emptyPickWorkspace")}</button>
        {workspace && <span className="empty__path" title={workspace}>{shortPath(workspace)}</span>}
      </div>
      <div>
        <h2 className="examples__title">{t("emptyExamplesTitle")}</h2>
        {EXAMPLES.map((key) => (
          <button key={key} type="button" className="example" onClick={() => onExample(t(key))}>
            <span>{t(key)}</span>
            <ArrowUpRight size={14} aria-hidden />
          </button>
        ))}
      </div>
    </div>
  );
}
