import * as View from '../../react/view';
import './SafeMarkdown.css';

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'quote'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'hr' }
  | { type: 'code'; text: string }
  | { type: 'para'; text: string };

type Span = { kind: 'text'; value: string } | { kind: 'bold'; value: string } | { kind: 'code'; value: string };
type ViewProps = { content: string };
const SafeMarkdown = View.component<ViewProps>(function SafeMarkdown(__input) {
  const content = View.prop(__input, 'content');

  function parseBlocks(src: string): Block[] {
    const lines = src.replaceAll('\r\n', '\n').split('\n');
    const blocks: Block[] = [];
    let listItems: string[] = [];
    let codeBuf: string[] | null = null;

    const flushList = () => {
      if (listItems.length) {
        blocks.push({ type: 'list', items: listItems });
        listItems = [];
      }
    };

    for (const line of lines) {
      if (line.trim().startsWith('```')) {
        flushList();
        if (codeBuf === null) {
          codeBuf = [];
        } else {
          blocks.push({ type: 'code', text: codeBuf.join('\n') });
          codeBuf = null;
        }
        continue;
      }
      if (codeBuf !== null) {
        codeBuf.push(line);
        continue;
      }
      const trimmed = line.trim();
      if (!trimmed) {
        flushList();
        continue;
      }
      if (/^---+$/.test(trimmed)) {
        flushList();
        blocks.push({ type: 'hr' });
        continue;
      }
      const h = /^(#{1,3})\s+(.*)$/.exec(trimmed);
      if (h) {
        flushList();
        blocks.push({ type: 'heading', level: h[1]!.length, text: h[2]! });
        continue;
      }
      if (trimmed.startsWith('> ')) {
        flushList();
        blocks.push({ type: 'quote', text: trimmed.slice(2) });
        continue;
      }
      if (/^[-*]\s+/.test(trimmed)) {
        listItems.push(trimmed.replace(/^[-*]\s+/, ''));
        continue;
      }
      flushList();
      blocks.push({ type: 'para', text: trimmed });
    }
    flushList();
    if (codeBuf !== null) blocks.push({ type: 'code', text: codeBuf.join('\n') });
    return blocks;
  }

  function parseInline(text: string): Span[] {
    const spans: Span[] = [];
    const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
    let lastIndex = 0;
    for (const match of text.matchAll(regex)) {
      const idx = match.index ?? 0;
      if (idx > lastIndex) spans.push({ kind: 'text', value: text.slice(lastIndex, idx) });
      const token = match[0];
      if (token.startsWith('**')) spans.push({ kind: 'bold', value: token.slice(2, -2) });
      else spans.push({ kind: 'code', value: token.slice(1, -1) });
      lastIndex = idx + token.length;
    }
    if (lastIndex < text.length) spans.push({ kind: 'text', value: text.slice(lastIndex) });
    return spans;
  }

  const blocks = View.computed(() => parseBlocks(content.value));
  return () =>
    (() => {
      const inline = (text: string) => (
        <>
          {View.items(parseInline(text)).map((span, __index) => (
            <View.Fragment key={View.keyFor(__index)}>
              {
                <>
                  {span.kind === 'bold' ? (
                    <strong className="view-safemarkdown">{span.value}</strong>
                  ) : (
                    <>
                      {span.kind === 'code' ? (
                        <code className="view-safemarkdown">{span.value}</code>
                      ) : (
                        <>{span.value}</>
                      )}
                    </>
                  )}
                </>
              }
            </View.Fragment>
          ))}
        </>
      );
      return (
        <div className={View.classes('safe-md', 'view-safemarkdown')}>
          {View.items(blocks.value).map((block, __index) => (
            <View.Fragment key={View.keyFor(__index)}>
              {
                <>
                  {block.type === 'heading' ? (
                    <>
                      {block.level === 1 ? (
                        <h1 className="view-safemarkdown">{inline(block.text)}</h1>
                      ) : (
                        <>
                          {block.level === 2 ? (
                            <h2 className="view-safemarkdown">{inline(block.text)}</h2>
                          ) : (
                            <h3 className="view-safemarkdown">{inline(block.text)}</h3>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      {block.type === 'quote' ? (
                        <blockquote className="view-safemarkdown">{inline(block.text)}</blockquote>
                      ) : (
                        <>
                          {block.type === 'list' ? (
                            <ul className="view-safemarkdown">
                              {View.items(block.items).map((item, __index) => (
                                <View.Fragment key={View.keyFor(__index)}>
                                  {<li className="view-safemarkdown">{inline(item)}</li>}
                                </View.Fragment>
                              ))}
                            </ul>
                          ) : (
                            <>
                              {block.type === 'code' ? (
                                <pre className="view-safemarkdown">
                                  <code className="view-safemarkdown">{block.text}</code>
                                </pre>
                              ) : (
                                <>
                                  {block.type === 'hr' ? (
                                    <hr className="view-safemarkdown" />
                                  ) : (
                                    <p className="view-safemarkdown">{inline(block.text)}</p>
                                  )}
                                </>
                              )}
                            </>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              }
            </View.Fragment>
          ))}
        </div>
      );
    })();
});
export default SafeMarkdown;
