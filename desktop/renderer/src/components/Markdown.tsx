import { Fragment, useContext, useMemo, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";
import { parseMarkdown, type Block, type Inline } from "../lib/markdown";
import { isOpenable } from "../lib/files";
import { CodeBlock } from "./CodeBlock";
import { Redact } from "./Redact";
import { SafeText } from "./Text";
import { FileOpener } from "./ToolCall";

// 链接不跳转：点一下只显示完整网址，由用户自己判断。
function Link({ inlines, url }: { inlines: Inline[]; url: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="md__link" title={t("linkTitle")} aria-expanded={open} onClick={() => setOpen(!open)}>
        {renderInlines(inlines, true)}
      </button>
      {open && <span className="md__url"><SafeText text={url} /></span>}
    </>
  );
}

function FileCode({ path }: { path: string }) {
  const { t } = useI18n();
  const openFile = useContext(FileOpener);
  return <button type="button" className="md__code md__file" title={t("fileOpen")} onClick={() => openFile(path, false)}><SafeText text={path} plain /></button>;
}

function renderInlines(inlines: Inline[], plain = false): ReactNode {
  return inlines.map((item, index) => {
    switch (item.kind) {
      case "text": return <Fragment key={index}>{item.text}</Fragment>;
      case "code": return !plain && isOpenable(item.text) ? <FileCode key={index} path={item.text} /> : <code key={index} className="md__code"><SafeText text={item.text} plain={plain} /></code>;
      case "strong": return <strong key={index}>{renderInlines(item.inlines, plain)}</strong>;
      case "em": return <em key={index}>{renderInlines(item.inlines, plain)}</em>;
      case "link": return <Link key={index} inlines={item.inlines} url={item.url} />;
      case "redact": return <Redact key={index} type={item.type} index={item.index} plain={plain} />;
    }
  });
}

function renderBlock(block: Block, key: number): ReactNode {
  switch (block.kind) {
    case "heading": {
      const Tag = `h${block.level}` as const;
      return <Tag key={key}>{renderInlines(block.inlines)}</Tag>;
    }
    case "paragraph": return <p key={key}>{renderInlines(block.inlines)}</p>;
    case "list": {
      const items = block.items.map((item, index) => <li key={index}>{renderInlines(item)}</li>);
      return block.ordered ? <ol key={key} start={block.start}>{items}</ol> : <ul key={key}>{items}</ul>;
    }
    case "code": return <CodeBlock key={key} lang={block.lang} text={block.text} />;
    case "table":
      return (
        <div key={key} className="md__table-wrap">
          <table>
            <thead><tr>{block.head.map((cell, index) => <th key={index} scope="col">{renderInlines(cell)}</th>)}</tr></thead>
            <tbody>
              {block.rows.map((row, at) => (
                <tr key={at}>{row.map((cell, index) => <td key={index}>{renderInlines(cell)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "rule": return <hr key={key} />;
  }
}

export function Markdown({ source }: { source: string }) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  return <div className="md">{blocks.map(renderBlock)}</div>;
}
