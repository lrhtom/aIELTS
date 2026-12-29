import { useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import mermaidURL from 'mermaid/dist/mermaid.min.js?url';
import runnerURL from './diagram-frame.js?url&no-inline';

type VisualProps = { kind: 'html' | 'mermaid'; source: string; streaming: boolean; zh: boolean };
const layout =
  'body{margin:0;padding:14px;font:15px/1.65 system-ui;color:#253247;background:white;overflow-wrap:anywhere} svg{max-width:100%;height:auto}summary{cursor:pointer;color:#1d4ed8}table{border-collapse:collapse}td,th{padding:6px;border:1px solid #dce3ef}';
const restrictions = "default-src 'none';base-uri 'none';form-action 'none';style-src 'unsafe-inline';";
const elements =
  'style main section article header footer div span h1 h2 h3 h4 h5 h6 p strong b i em u s del mark small br hr sub sup blockquote ol ul li dl dt dd table thead tbody tr th td caption details summary progress meter figure figcaption time ruby rt'.split(
    ' ',
  );

export function visualDocument(kind: VisualProps['kind'], source: string, zh: boolean): string | null {
  if (typeof window === 'undefined' || !source.trim() || source.length > 12000) return null;
  const header = (policy: string) =>
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><meta name="referrer" content="no-referrer"><style>' +
    layout +
    '</style>';
  if (kind === 'html') {
    // Only declarative interactions (details, summary and CSS). No script, URLs,
    // embedded frames, forms or permissions are needed for an exercise.
    const attributes = [
      'class',
      'style',
      'open',
      'lang',
      'dir',
      'title',
      'colspan',
      'rowspan',
      'value',
      'max',
      'min',
      'role',
    ];
    const filtered = DOMPurify.sanitize('<main>' + source + '</main>', {
      ALLOWED_TAGS: elements,
      ALLOWED_ATTR: attributes,
      ALLOW_DATA_ATTR: false,
      FORBID_TAGS: ['script', 'iframe', 'object', 'base', 'meta', 'link', 'form', 'svg', 'math'],
    });
    // Check the serialized allowlist independently in an inert template. DOM
    // implementations differ in how they handle nested templates and foreign content.
    const template = document.createElement('template');
    template.innerHTML = filtered;
    for (const node of template.content.querySelectorAll('*')) {
      if (!elements.includes(node.localName)) {
        node.remove();
        continue;
      }
      for (const name of node.getAttributeNames()) if (!attributes.includes(name)) node.removeAttribute(name);
    }
    const safe = template.innerHTML;
    if (!safe.replace(/<style\b[^>]*>[\s\S]*?<\/style>|<[^>]+>/gi, '').trim()) return null;
    return header(restrictions) + safe;
  }
  // Only allow diagram grammars. Directives, frontmatter, external assets and
  // callbacks are excluded. The generated source is data, never part of a script.
  const diagram = source.trim();
  if (
    !/^(flowchart|graph|sequenceDiagram|stateDiagram-v2|mindmap|timeline|pie|classDiagram|erDiagram|gantt|journey|quadrantChart|xychart-beta)\b/.test(
      diagram,
    ) ||
    /%%\s*\{|^---|^\s*(?:click|link|callback)\b|(?:javascript|data|https?):|<\s*\/?\s*[a-z]/im.test(diagram)
  )
    return null;
  const src = (path: string) => new URL(path, window.location.origin).href;
  const library = src(mermaidURL);
  const runner = src(runnerURL);
  const policy = restrictions + 'script-src ' + library + ' ' + runner + ';';
  const message = zh ? '图表无法显示，请尝试重新生成。' : 'Unable to display this diagram.';
  return (
    header(policy) +
    '<main data-diagram="' +
    encodeURIComponent(diagram) +
    '"></main><p hidden>' +
    message +
    '</p><script src="' +
    library +
    '"></script><script src="' +
    runner +
    '"></script>'
  );
}

export default function TutorVisual({ kind, source, streaming, zh }: VisualProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(300);
  const [large, expand] = useState(false);
  const doc = useMemo(() => (streaming ? null : visualDocument(kind, source, zh)), [kind, source, streaming, zh]);
  useEffect(() => {
    if (kind !== 'mermaid' || !doc) return;
    function resize(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow || event.origin !== 'null') return;
      if (event.data?.type === 'tutor-size' && Number.isFinite(event.data.height)) {
        setHeight(Math.min(580, Math.max(110, Math.ceil(event.data.height) + 36)));
      }
    }
    window.addEventListener('message', resize);
    return () => window.removeEventListener('message', resize);
  }, [kind, doc]);
  const title = kind === 'mermaid' ? (zh ? '学习图表' : 'Diagram') : zh ? '可视化演示' : 'Demonstration';
  if (streaming) return <p role="status">{zh ? '正在准备图示…' : 'Preparing visual…'}</p>;
  if (!doc)
    return <p role="status">{zh ? '暂时无法显示图示，请尝试重新生成。' : 'This visual could not be displayed.'}</p>;
  return (
    <figure className="tutor-visual">
      <figcaption>
        {title}
        <button type="button" aria-expanded={large} onClick={() => expand(!large)}>
          {large ? (zh ? '收起' : 'Collapse') : zh ? '展开' : 'Expand'}
        </button>
      </figcaption>
      <iframe
        title={title}
        sandbox={kind === 'mermaid' ? 'allow-scripts' : ''}
        ref={frame}
        referrerPolicy="no-referrer"
        srcDoc={doc}
        style={{ height: large ? '68vh' : height }}
      />
    </figure>
  );
}
