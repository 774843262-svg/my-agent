import { Fragment, memo, useContext, useMemo, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";
import { parseMarkdown, type Block, type Inline } from "../lib/markdown";
import { pieces } from "../lib/stream";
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
  // 不在会话里，没有文件可以打开。
  if (!openFile) return <code className="md__code"><SafeText text={path} /></code>;
  return <button type="button" className="md__code md__file" title={t("fileOpen")} onClick={() => openFile(path, false)}><SafeText text={path} plain /></button>;
}

function renderInlines(inlines: Inline[], plain = false, live = false): ReactNode {
  return inlines.map((item, index) => {
    switch (item.kind) {
      case "text": return <Fragment key={index}>{live ? pieces(item.text).map((piece, at) => <span key={at} className="fresh">{piece}</span>) : item.text}</Fragment>;
      case "code": return !plain && isOpenable(item.text) ? <FileCode key={index} path={item.text} /> : <code key={index} className="md__code"><SafeText text={item.text} plain={plain} /></code>;
      case "strong": return <strong key={index}>{renderInlines(item.inlines, plain, live)}</strong>;
      case "em": return <em key={index}>{renderInlines(item.inlines, plain, live)}</em>;
      case "link": return <Link key={index} inlines={item.inlines} url={item.url} />;
      case "redact": return <Redact key={index} type={item.type} index={item.index} plain={plain} />;
    }
  });
}

/** 正在写的时候每次只有最后一块在变，别的不用重画。 */
const BlockView = memo(function BlockView({ block, live }: { block: Block; live: boolean }): ReactNode {
  const inline = (inlines: Inline[]) => renderInlines(inlines, false, live);
  switch (block.kind) {
    case "heading": {
      const Tag = `h${block.level}` as const;
      return <Tag>{inline(block.inlines)}</Tag>;
    }
    case "paragraph": return <p>{inline(block.inlines)}</p>;
    case "list": {
      const items = block.items.map((item, index) => <li key={index}>{inline(item)}</li>);
      return block.ordered ? <ol start={block.start}>{items}</ol> : <ul>{items}</ul>;
    }
    case "code": return <CodeBlock lang={block.lang} text={block.text} />;
    case "table":
      return (
        <div className="md__table-wrap">
          <table>
            <thead><tr>{block.head.map((cell, index) => <th key={index} scope="col">{inline(cell)}</th>)}</tr></thead>
            <tbody>
              {block.rows.map((row, at) => (
                <tr key={at}>{row.map((cell, index) => <td key={index}>{inline(cell)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "rule": return <hr />;
  }
}, (a, b) => a.live === b.live && JSON.stringify(a.block) === JSON.stringify(b.block));

/** live：这段是看着写出来的，新出来的字淡入。 */
export function Markdown({ source, live = false }: { source: string; live?: boolean }) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  return <div className={live ? "md md--live" : "md"}>{blocks.map((block, index) => <BlockView key={index} block={block} live={live} />)}</div>;
}
