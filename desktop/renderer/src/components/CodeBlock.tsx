import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { useRunCode } from "./RunCode";
import { SafeText } from "./Text";

export function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = () => {
    navigator.clipboard.writeText(text).then(() => setState("copied"), () => setState("failed"));
  };

  return (
    <button type="button" className="btn btn--ghost btn--sm" onClick={copy}>
      {state === "copied" ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
      <span aria-live="polite">{t(state === "copied" ? "copied" : state === "failed" ? "copyFailed" : "copy")}</span>
    </button>
  );
}

export function CodeBlock({ lang, text }: { lang: string; text: string }) {
  const { actions, result } = useRunCode(lang, text);
  return (
    <div className="codeblock">
      <div className="codeblock__bar">
        <span className="codeblock__lang">{lang}</span>
        {actions}
        <CopyButton text={text} />
      </div>
      <pre className="codeblock__pre"><code><SafeText text={text} /></code></pre>
      {result}
    </div>
  );
}
