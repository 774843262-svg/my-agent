import { useMemo } from "react";
import { useI18n } from "../i18n/I18nContext";
import { diffLines } from "../lib/diff";
import { SafeText } from "./Text";

// 历史记录里没有存行号，那时只显示内容。
interface DiffViewProps { oldText: string; newText: string; startLine?: number }

export function DiffView({ oldText, newText, startLine }: DiffViewProps) {
  const { t } = useI18n();
  const lines = useMemo(() => diffLines(oldText, newText, startLine ?? 1), [oldText, newText, startLine]);
  return (
    <div className={startLine === undefined ? "diff diff--plain" : "diff"}>
      {lines.map((line, index) => (
        <div key={index} className={`diff__row diff__row--${line.kind}`}>
          <span className="diff__no">{line.oldNo}</span>
          <span className="diff__no">{line.newNo}</span>
          <span className="diff__mark">
            {line.kind !== "ctx" && <span className="sr-only">{t(line.kind === "add" ? "diffAdded" : "diffRemoved")}</span>}
            <span aria-hidden>{line.kind === "add" ? "+" : line.kind === "del" ? "-" : ""}</span>
          </span>
          <span className="diff__text"><SafeText text={line.text} /></span>
        </div>
      ))}
    </div>
  );
}
