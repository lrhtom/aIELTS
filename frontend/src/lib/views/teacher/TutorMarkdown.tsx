import { Fragment, createElement, useMemo, type ReactNode } from 'react';
import { marked, type MarkedToken, type Token } from 'marked';
import TutorVisual from './TutorVisual';
import './TutorMarkdown.css';

type Props = { content: string; streaming?: boolean; zh?: boolean };
const style = 'view-tutormarkdown';

function externalLink(href: string) {
  try {
    const url = new URL(href);
    if (url.username || url.password) return null;
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export default function TutorMarkdown({ content, streaming = false, zh = true }: Props) {
  const tokens = useMemo(() => {
    try {
      return marked.lexer(content, { gfm: true, breaks: true });
    } catch {
      return null;
    }
  }, [content]);
  function render(items: Token[], depth = 0): ReactNode {
    if (depth >= 32) return null;
    return items.map((token, index) => <Fragment key={index}>{block(token as MarkedToken, depth + 1)}</Fragment>);
  }
  function block(token: MarkedToken, depth: number): ReactNode {
    const children = (items: Token[]) => render(items, depth);
    switch (token.type) {
      case 'heading':
        return createElement('h' + token.depth, { className: 'heading ' + style }, children(token.tokens));
      case 'paragraph':
        return <p>{children(token.tokens)}</p>;
      case 'strong':
        return <strong className={style}>{children(token.tokens)}</strong>;
      case 'em':
        return <em>{children(token.tokens)}</em>;
      case 'del':
        return <del>{children(token.tokens)}</del>;
      case 'code': {
        const kind = token.lang?.trim().toLowerCase();
        if (kind === 'html' || kind === 'mermaid')
          return <TutorVisual kind={kind} source={token.text} streaming={streaming} zh={zh} />;
        return (
          <pre className={style}>
            <code className={style}>{token.text}</code>
          </pre>
        );
      }
      case 'codespan':
        return <code className={style}>{token.text}</code>;
      case 'blockquote':
        return <blockquote className={style}>{children(token.tokens)}</blockquote>;
      case 'list':
        return token.ordered ? (
          <ol className={style} start={Number(token.start)}>
            {children(token.items)}
          </ol>
        ) : (
          <ul className={style}>{children(token.items)}</ul>
        );
      case 'list_item':
        return <li className={style}>{children(token.tokens)}</li>;
      case 'checkbox':
        return token.checked ? '☑ ' : '☐ ';
      case 'table':
        return (
          <div className={'table-wrap ' + style}>
            <table className={style}>
              <thead>
                <tr>
                  {token.header.map((cell, i) => (
                    <th key={i} className={style} style={{ textAlign: cell.align ?? undefined }}>
                      {children(cell.tokens)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {token.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j} className={style} style={{ textAlign: cell.align ?? undefined }}>
                        {children(cell.tokens)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case 'link': {
        const href = externalLink(token.href);
        return href ? (
          <a
            className={style}
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            referrerPolicy="no-referrer"
          >
            {children(token.tokens)}
          </a>
        ) : (
          children(token.tokens)
        );
      }
      case 'text':
        return token.tokens ? children(token.tokens) : token.text;
      case 'br':
        return <br />;
      case 'hr':
        return <hr className={style} />;
      case 'space':
      case 'def':
      case 'html':
        return null;
      default:
        return 'text' in token ? token.text : null;
    }
  }
  return (
    <div aria-busy={streaming} className={'tutor-markdown ' + style}>
      {tokens ? render(tokens) : <p>{zh ? '消息暂时无法显示。' : 'Unable to display this reply.'}</p>}
    </div>
  );
}
