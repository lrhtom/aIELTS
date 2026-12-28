import * as View from '../react/view';
import type { FrameAnswerValue } from '../../cardframe/reviewer';
import type { AVTag } from '../api/types';

/**
 * One key press reported by the frame. The frame suppresses keys typed into an input, a textarea or a contenteditable
 * element, so every message is a shortcut the card face itself did not consume.
 */
export interface CardFrameKey {
  key: string;
  code: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

/**
 * CardFrame shows one card face inside the sandboxed frame document.
 *
 * The face never enters the parent DOM: the frame receives it with `show` and renders it in its own document, so card
 * content (including a card author's scripts and styles) cannot reach the parent page. The parent only sizes the iframe
 * from the height the frame reports, forwards the key presses it receives, sends the theme, and opens links in a new tab.
 *
 * Every incoming message is accepted only from this component's own iframe and every field is validated, because the
 * frame may report anything a card's script asks it to.
 */
import { tick } from '../react/view';
import { t } from '../i18n';
import { SHORTCODE_LABEL_KEYS } from '../shortcodes';
import { appVersion } from '../version';

interface Props {
  /**
   * Card-face HTML handed to the frame exactly as the server rendered it. Empty means the caller has no rich content and
   * shows plain text instead of a frame.
   */
  html: string;
  /** Card-face CSS; the frame document already carries the app stylesheet, so this holds the face typography only. */
  css: string;
  /** Class list written on the frame's `<body>`. */
  bodyClass: string;
  /** `question` or `answer`; on the answer side the frame reports where `#answer` sits (see `onshown`). */
  side: string;
  /** `<base href>` prefix that relative media names resolve against, `/fm/<token>/`. */
  mediaBase: string;
  autoplay?: boolean;
  /** The audio and TTS tags the face's play markers address (Go: CardFace.av_tags). */
  avTags?: AVTag[];
  /** The card's zero-based template ordinal; the frame writes `card` + ordinal + 1 on its body, as Anki does. */
  ordinal?: number;
  /**
   * Whether the frame should load MathJax before a face that needs it arrives. The parent knows the card's faces before
   * the reveal, so a deck with formulas pays the 1.3 MB script while the learner is reading the question instead of while
   * the answer is being revealed. A false positive only costs the load; the frame never typesets anything without math.
   */
  prewarm?: boolean;
  /** Receives every key press the frame reports; the view maps it onto its own shortcuts. */
  onkey?: (message: CardFrameKey) => void;
  /** Receives the answer value a control posted (`answer {value}`). */
  onanswer?: (value: FrameAnswerValue) => void;
  /** Accessible name of the iframe. */
  title?: string;
  /**
   * Whether a question face puts the caret in its answer input, as review does. A preview passes false, because the
   * author is working in the parent page and the frame must not take the focus from it.
   */
  focusAnswer?: boolean;
  /**
   * Whether the frame has finished showing the current props: true once it reports `shown` for the latest show, false from
   * every new show until then. A caller binds it to cover the face with a loading placeholder while it renders.
   */
  shown?: boolean;
  /**
   * Called once the frame has finished showing the latest face and the iframe carries that face's height. `answerTop` is
   * the distance from the frame's top edge to the face's `#answer` element, or null when the face has none or is a
   * question. The frame never scrolls itself, so a caller that wants Anki's jump to the answer scrolls its own page.
   */
  onshown?: (report: { frame: HTMLIFrameElement; answerTop: number | null }) => void;
}
type ViewProps = Props;
const CardFrame = View.component<ViewProps>(function CardFrame(__input) {
  const html = View.prop(__input, 'html');
  const css = View.prop(__input, 'css');
  const bodyClass = View.prop(__input, 'bodyClass');
  const side = View.prop(__input, 'side');
  const mediaBase = View.prop(__input, 'mediaBase');
  const autoplay = View.prop(__input, 'autoplay', () => false);
  const avTags = View.prop(__input, 'avTags', () => []);
  const ordinal = View.prop(__input, 'ordinal', () => 0);
  const prewarm = View.prop(__input, 'prewarm', () => false);
  const onkey = View.prop(__input, 'onkey');
  const onanswer = View.prop(__input, 'onanswer');
  const title = View.prop(__input, 'title', () => '' as const);
  const focusAnswer = View.prop(__input, 'focusAnswer', () => true);
  const shown = View.prop(__input, 'shown', () => false);
  const onshown = View.prop(__input, 'onshown');

  // The version segment only busts the iframe cache; a build without an injected version uses a fixed placeholder.
  const src = View.computed(() => `/card-frame/${encodeURIComponent(appVersion() || 'dev')}`);

  const iframe = View.state<HTMLIFrameElement | null>(null);
  const ready = View.state(false);
  const height = View.state(0);

  // The number of the latest show sent. Not state: only the `shown` report compares against it.
  let showSeq = 0;

  /** Sends the whole face again: `show` replaces the document's content, so a single changed prop is a new show. */
  function sendShow(): void {
    const win = iframe.value?.contentWindow;
    if (!win || !ready.value) return;
    showSeq += 1;
    shown.value = false;
    // The tag list usually comes from React state, which is a proxy, and postMessage cannot clone a proxy
    // (DataCloneError): the show would never arrive. A snapshot is the plain value of the same list.
    const labels: Record<string, string> = {};
    for (const key of SHORTCODE_LABEL_KEYS) labels[key] = t.value(key);
    win.postMessage(
      {
        type: 'show',
        html: html.value,
        css: css.value,
        bodyClass: bodyClass.value,
        side: side.value,
        mediaBase: mediaBase.value,
        autoplay: autoplay.value,
        avTags: View.snapshot(avTags.value),
        labels,
        ordinal: ordinal.value,
        seq: showSeq,
        focus: focusAnswer.value,
      },
      '*',
    );
  }

  /** Asks the frame to load MathJax now, so a later face with math typesets without a download on the reveal path. */
  function sendPrewarm(): void {
    const win = iframe.value?.contentWindow;
    if (!win || !ready.value || !prewarm.value) return;
    win.postMessage({ type: 'prewarm' }, '*');
  }

  /** Sends the current theme; the frame owns its own `<html>` element, so it cannot inherit the parent's class. */
  function sendTheme(): void {
    const win = iframe.value?.contentWindow;
    if (!win || !ready.value) return;
    win.postMessage({ type: 'theme', dark: document.documentElement.classList.contains('dark') }, '*');
  }

  // One show per face: the first after `ready`, and one after every prop change. The effect reads every prop that `show`
  // carries, so a change to any of them resends the face instead of leaving the frame with a stale one.
  View.watch(() => {
    void [
      html.value,
      css.value,
      bodyClass.value,
      side.value,
      mediaBase.value,
      autoplay.value,
      avTags.value,
      ordinal.value,
      focusAnswer.value,
      ready.value,
      iframe.value,
    ];
    sendShow();
  });

  // The warm-up is independent of the face: it depends only on the parent's decision and on the frame being ready.
  View.watch(() => {
    void [ready.value, prewarm.value, iframe.value];
    sendPrewarm();
  });

  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
  }

  function parseKey(data: Record<string, unknown>): CardFrameKey | null {
    const { key, code, ctrl, alt, shift, meta } = data;
    if (
      typeof key !== 'string' ||
      typeof code !== 'string' ||
      typeof ctrl !== 'boolean' ||
      typeof alt !== 'boolean' ||
      typeof shift !== 'boolean' ||
      typeof meta !== 'boolean'
    ) {
      return null;
    }
    return { key, code, ctrl, alt, shift, meta };
  }

  function parseAnswer(value: unknown): FrameAnswerValue | null {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) {
      if (value.every((item) => typeof item === 'number')) return value as number[];
      if (value.every((item) => typeof item === 'string')) return value as string[];
      return null;
    }
    return null;
  }

  function onMessage(event: MessageEvent): void {
    const frame = iframe.value;
    if (!frame || event.source !== frame.contentWindow) return;
    const data: unknown = event.data;
    if (!isRecord(data) || typeof data.type !== 'string') return;

    switch (data.type) {
      case 'ready': {
        // A second `ready` means the frame document reloaded: the effect already sent the current face for the first one,
        // so a reload has to be answered explicitly.
        const reloaded = ready.value;
        ready.value = true;
        if (reloaded) sendShow();
        sendTheme();
        return;
      }
      case 'shown': {
        // A report for an older show means a newer face is still rendering.
        if (data.seq !== showSeq) return;
        shown.value = true;
        const answerTop =
          typeof data.answerTop === 'number' &&
          Number.isFinite(data.answerTop) &&
          data.answerTop >= 0 &&
          data.answerTop <= 100000
            ? data.answerTop
            : null;
        // The frame posts its height just before `shown`; the tick lets that height reach the iframe element first, so the
        // caller measures the page with the face at its final size.
        if (onshown.value) void tick().then(() => onshown.value?.({ frame, answerTop }));
        return;
      }
      case 'height':
        if (typeof data.px === 'number' && Number.isFinite(data.px) && data.px >= 0 && data.px <= 100000) {
          height.value = Math.round(data.px);
        }
        return;
      case 'key': {
        const message = parseKey(data);
        if (message) onkey.value?.(message);
        return;
      }
      case 'answer': {
        // The answer control lives in the frame; the shape is the one internal/answer decodes.
        const value = parseAnswer(data.value);
        if (value !== null) onanswer.value?.(value);
        return;
      }
      case 'link':
        // Only http(s) targets are opened: a frame script must not be able to hand the parent a javascript: or data: URL.
        if (typeof data.href === 'string' && /^https?:\/\//i.test(data.href)) {
          window.open(data.href, '_blank', 'noopener,noreferrer');
        }
        return;
      default:
        return;
    }
  }

  View.watch(() => {
    // The listener and the observer live as long as the component. The observer watches only the `class` attribute of
    // `<html>`, which is what the theme switch writes.
    window.addEventListener('message', onMessage);
    const observer = new MutationObserver(() => sendTheme());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      window.removeEventListener('message', onMessage);
      observer.disconnect();
    };
  });
  return () => (
    <>
      {' '}
      <iframe
        sandbox="allow-scripts"
        allow="autoplay"
        title={title.value}
        src={src.value}
        data-card-frame=""
        data-side={side.value}
        className="card-frame block w-full border-0"
        style={{ height: `${height.value}px` }}
        ref={View.refFor(__input, 'iframe', (__node) => {
          iframe.value = __node;
        })}
      />
    </>
  );
});
export default CardFrame;
