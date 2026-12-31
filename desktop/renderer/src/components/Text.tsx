import { Fragment, type ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { splitPlaceholders } from "../lib/redaction";
import { splitVisible } from "../lib/visibleText";
import { Redact } from "./Redact";

interface TextProps { text: string; plain?: boolean }

// 普通文字：只把占位符画成遮盖条。
export function RichText({ text, plain }: TextProps) {
  return splitPlaceholders(text).map((part, index) => (
    part.kind === "redact"
      ? <Redact key={index} type={part.type} index={part.index} token={part.token} plain={plain} />
      : <Fragment key={index}>{part.text}</Fragment>
  ));
}

// 命令、路径、对比和工具输出：另外把不可见字符标出来。
export function SafeText({ text, plain }: TextProps) {
  const { t } = useI18n();
  return splitPlaceholders(text).map((part, index) => (
    part.kind === "redact"
      ? <Redact key={index} type={part.type} index={part.index} token={part.token} plain={plain} />
      : <Fragment key={index}>
          {splitVisible(part.text).map((segment, at) => (
            segment.escaped
              ? <span key={at} className="escaped" title={t("approvalHiddenCharTip")}>{segment.text}</span>
              : <Fragment key={at}>{segment.text}</Fragment>
          ))}
        </Fragment>
  ));
}

interface TemplateProps { name: MessageKey; args: (string | number)[]; code?: number[] }

// 带参数的文案，code 里列出的参数用等宽字体显示。
export function Template({ name, args, code = [] }: TemplateProps): ReactNode {
  const { template } = useI18n();
  return template(name).split(/(\{\d+\})/).map((part, index) => {
    const slot = /^\{(\d+)\}$/.exec(part)?.[1];
    if (slot === undefined) return <Fragment key={index}>{part}</Fragment>;
    const value = <SafeText text={String(args[Number(slot)] ?? "")} plain />;
    return code.includes(Number(slot)) ? <code key={index}>{value}</code> : <Fragment key={index}>{value}</Fragment>;
  });
}
