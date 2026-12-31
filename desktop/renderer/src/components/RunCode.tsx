import { CornerUpLeft, LoaderCircle, Play, Square, SquareTerminal } from "lucide-react";
import { createContext, useContext, useState } from "react";
import type { AgentBridge } from "../bridge/types";
import { useI18n } from "../i18n/I18nContext";
import { formatDuration } from "../lib/format";
import { reason } from "../lib/reason";
import { SafeText } from "./Text";

type Language = Parameters<AgentBridge["runCode"]>[1];
const LANGUAGES: Record<string, Language> = { python: "python", py: "python", python3: "python", javascript: "javascript", js: "javascript", node: "javascript", mjs: "javascript", bash: "bash", sh: "bash", zsh: "bash", shell: "bash", console: "bash" };

export interface Runner {
  run(language: Language, code: string): Promise<{ output: string; ok: boolean; ms: number }>;
  stop(): void;
  /** 放进终端，由用户自己按回车。 */
  terminal(code: string): void;
  /** 把结果挂到输入框，交给 agent 看。 */
  quote(text: string): void;
}
export const CodeRunner = createContext<Runner | undefined>(undefined);

/** 代码块上的“运行”，结果显示在下面。只有认得的语言才有。 */
export function useRunCode(lang: string, text: string) {
  const { t } = useI18n();
  const runner = useContext(CodeRunner);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ output: string; ok: boolean; ms?: number }>();
  const language = LANGUAGES[lang.toLowerCase()];
  if (!runner || !language || !text.trim()) return {};
  // 从终端抄来的提示符不是命令。
  const code = language === "bash" ? text.replace(/^\$ /gm, "") : text;
  const start = () => {
    setRunning(true);
    setResult(undefined);
    runner.run(language, code).then(setResult, (error: unknown) => setResult({ output: reason(error), ok: false })).finally(() => setRunning(false));
  };
  return {
    actions: (
      <>
        {language === "bash" && <button type="button" className="btn btn--ghost btn--sm" title={t("runTerminalHint")} onClick={() => runner.terminal(code)}><SquareTerminal size={13} aria-hidden />{t("runTerminal")}</button>}
        {running ? <button type="button" className="btn btn--ghost btn--sm" onClick={runner.stop}><Square size={10} fill="currentColor" aria-hidden />{t("runStop")}</button>
          : <button type="button" className="btn btn--ghost btn--sm" title={t("runHint")} onClick={start}><Play size={12} fill="currentColor" aria-hidden />{t("runCode")}</button>}
      </>
    ),
    result: (running || result) && (
      <div className={result && !result.ok ? "runresult runresult--bad" : "runresult"} role="status">
        <div className="runresult__head">
          {running ? <><LoaderCircle size={13} className="spin" aria-hidden />{t("runRunning")}</> : <span>{t(result!.ok ? "runDone" : "runFailed")}{result!.ms !== undefined && ` · ${formatDuration(result!.ms)}`}</span>}
          {result?.output && <button type="button" className="btn btn--ghost btn--sm" onClick={() => runner.quote(result.output.slice(-4000))}><CornerUpLeft size={13} aria-hidden />{t("runQuote")}</button>}
        </div>
        {result && <pre>{result.output ? <SafeText text={result.output} /> : t("runEmpty")}</pre>}
      </div>
    ),
  };
}
