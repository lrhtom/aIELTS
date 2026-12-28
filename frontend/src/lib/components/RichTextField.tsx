import * as View from '../react/view';

/**
 * RichTextField edits one note field inside the sandboxed editing frame.
 *
 * The field's HTML never enters the parent DOM: the frame receives it with `load`, the toolbar in
 * this component sends `command`, and the frame posts the new HTML back with `change`. That is
 * the same isolation as the card frame — the field may contain markup a note author wrote, and
 * only the sandbox may render it.
 *
 * The toolbar acts on the frame's own selection. Commands therefore carry only their argument; the
 * frame keeps the last caret it saw, so a click that moves focus into the toolbar does not lose
 * the insertion point.
 */
import { appVersion } from '../version';
import { t } from '../i18n';
import { pickerErrorKeyFor, uploadErrorKeyFor } from '../media-upload';
import type { MediaItem } from '../api';
import { toast } from './ui/toast';
import Dialog from './ui/Dialog';
import MediaPicker from './MediaPicker';
import Button from './ui/Button';
import Checkbox from './ui/Checkbox';
import type { MediaReference } from '../../editframe/runtime';
import {
  TextAlignCenter as AlignCenter,
  TextAlignJustify as AlignJustify,
  TextAlignEnd as AlignRight,
  TextAlignStart as AlignLeft,
  Bold,
  ChevronDown,
  ChevronUp,
  CodeXml,
  Highlighter,
  ImagePlus,
  Images,
  Italic,
  Languages,
  List,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  Music,
  Palette,
  RemoveFormatting,
  Sigma,
  Speech,
  SquareSigma,
  Subscript,
  Superscript,
  Underline,
  WrapText,
} from 'lucide-react';

/** The per-field presentation options a note type's field entry can carry. */
export interface RichFieldOptions {
  /** Keep the value when the host starts a new note. */
  sticky?: boolean;
  /** Start folded; the writer unfolds the field to edit it. */
  collapsed?: boolean;
  /** The field holds plain text: a textarea instead of rich content, and no formatting toolbar. */
  plainText?: boolean;
  /** Right-to-left writing direction. */
  rtl?: boolean;
  /** CSS font family applied to the editing surface. */
  font?: string;
  /** Font size in px; 0 or absent means the default. */
  size?: number;
  /** Shown in the field while it is empty. */
  description?: string;
}

interface Props {
  value: string;
  /** The field's visible name, used to name each action for assistive technology. */
  label: string;
  testId: string;
  onvalue: (value: string) => void;
  /** Presentation options of this field; absent means the defaults (rich, expanded, left to right). */
  options?: RichFieldOptions;
  /** Uploads one file and returns its URL, deck media name and detected mime type. */
  upload?: (file: File) => Promise<MediaReference>;
  /**
   * Registers the deck-scoped name of an item chosen from the media library and returns the media reference to insert.
   * Without it the toolbar has no "insert from library" button.
   */
  pickMedia?: (item: MediaItem) => Promise<MediaReference>;
  /** Public id of the deck being edited, used to scope the library picker's deck filter. */
  mediaDeckId?: string;
  /**
   * The deck's frame media base (`/fm/<token>/`). A field refers to media by deck-scoped name and the sandboxed frame has
   * no session cookie, so without the base the frame shows every stored image as broken.
   */
  mediaBase?: string;
}

/** One toolbar action: the command name the frame understands and its accessible label key. */
interface Action {
  id: string;
  name: string;
  Icon: typeof Bold;
  label: string;
  shortcut?: string;
  extra?: Record<string, unknown>;
}
type ViewProps = Props;
const RichTextField = View.component<ViewProps>(function RichTextField(__input) {
  const value = View.prop(__input, 'value');
  const label = View.prop(__input, 'label');
  const testId = View.prop(__input, 'testId');
  const onvalue = View.prop(__input, 'onvalue');
  const options = View.prop(__input, 'options', () => ({}));
  const upload = View.prop(__input, 'upload');
  const pickMedia = View.prop(__input, 'pickMedia');
  const mediaDeckId = View.prop(__input, 'mediaDeckId', () => '' as const);
  const mediaBase = View.prop(__input, 'mediaBase', () => '' as const);

  // The version segment only busts the iframe cache; a build without an injected version uses a fixed placeholder.
  const src = View.computed(() => `/edit-frame/${encodeURIComponent(appVersion() || 'dev')}`);

  const iframe = View.state<HTMLIFrameElement | null>(null);
  const ready = View.state(false);

  // The frame that confirmed the page theme. Until the current frame has, it stays hidden: its document
  // starts with a light color-scheme, and a frame whose color-scheme differs from the page's is painted
  // with an opaque canvas, so a dark page would show a white box until the theme arrives. Keying it on
  // the element means a frame created again by expanding the field starts hidden too.
  const themedFrame = View.state<HTMLIFrameElement | null>(null);
  const frameShown = View.computed(() => iframe.value !== null && themedFrame.value === iframe.value);
  const height = View.state(0);
  const sourceOpen = View.state(false);

  /** Line wrapping of the editing surface; applies to the rich surface and both textareas. */
  const wrapped = View.state(true);

  const expanded = View.state(!(options.value.collapsed ?? false));
  const fileInput = View.state<HTMLInputElement | null>(null);
  const pickerOpen = View.state(false);
  const audioInput = View.state<HTMLInputElement | null>(null);
  const audioOpen = View.state(false);
  const audioFile = View.state<File | null>(null);
  const audioStart = View.state('');
  const audioEnd = View.state('');
  const audioRate = View.state('');
  const audioLoop = View.state(false);
  const audioBusy = View.state(false);

  // The ruby and speech dialogs. The text inputs start from the frame's selection, which the frame reports on request.
  const rubyOpen = View.state(false);
  const rubyBase = View.state('');
  const rubyReading = View.state('');
  const ttsOpen = View.state(false);
  const ttsText = View.state('');
  const ttsLang = View.state('');
  const ttsSpeed = View.state('');
  const ttsVisible = View.state(true);

  /** The dialog waiting for the frame's `selection` reply. */
  let awaitingSelection: 'ruby' | 'tts' | null = null;
  let disposed = false;

  // The value the frame last reported. A `value` prop equal to it came from this field, so echoing it
  // back with `load` would reset the caret on every keystroke. `null` means the frame has not reported
  // anything yet, so the first load always happens even for an empty field.
  let lastEcho: string | null = null;
  let loadedSignature = '';

  /** The media base the frame last received; a different one forces a reload. */
  let loadedMediaBase = '';

  const plainText = View.computed(() => options.value.plainText ?? false);
  const rtl = View.computed(() => options.value.rtl ?? false);
  const font = View.computed(() => options.value.font ?? '');
  const size = View.computed(() => options.value.size ?? 0);
  const description = View.computed(() => options.value.description ?? '');

  const toolbarButton =
    'inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40';

  // Groups read as groups through the extra leading space of their first control. A separator
  // element cannot stay inside a wrapping row: it ends a row as a stranded vertical bar.
  const groupStart = 'ms-1 @max-sm:ms-0';

  const inlineActions: Action[] = [
    { id: 'bold', name: 'bold', Icon: Bold, label: 'editor.bold', shortcut: 'Control+B Meta+B' },
    { id: 'italic', name: 'italic', Icon: Italic, label: 'editor.italic', shortcut: 'Control+I Meta+I' },
    { id: 'underline', name: 'underline', Icon: Underline, label: 'editor.underline', shortcut: 'Control+U Meta+U' },
    { id: 'superscript', name: 'superscript', Icon: Superscript, label: 'editor.superscript' },
    { id: 'subscript', name: 'subscript', Icon: Subscript, label: 'editor.subscript' },
    { id: 'clear', name: 'clearFormatting', Icon: RemoveFormatting, label: 'editor.clear_formatting' },
  ];

  const listActions: Action[] = [
    { id: 'bullet', name: 'unorderedList', Icon: List, label: 'editor.bullet_list' },
    { id: 'ordered', name: 'orderedList', Icon: ListOrdered, label: 'editor.ordered_list' },
  ];

  const alignActions: Action[] = [
    { id: 'align_left', name: 'align', Icon: AlignLeft, label: 'editor.align_left', extra: { value: 'left' } },
    { id: 'align_center', name: 'align', Icon: AlignCenter, label: 'editor.align_center', extra: { value: 'center' } },
    { id: 'align_right', name: 'align', Icon: AlignRight, label: 'editor.align_right', extra: { value: 'right' } },
    {
      id: 'align_justify',
      name: 'align',
      Icon: AlignJustify,
      label: 'editor.align_justify',
      extra: { value: 'justify' },
    },
  ];

  const indentActions: Action[] = [
    { id: 'indent', name: 'indent', Icon: ListIndentIncrease, label: 'editor.indent', extra: { delta: 1 } },
    { id: 'outdent', name: 'indent', Icon: ListIndentDecrease, label: 'editor.outdent', extra: { delta: -1 } },
  ];

  const insertActions: Action[] = [
    { id: 'mathjax_inline', name: 'mathjaxInline', Icon: Sigma, label: 'editor.mathjax_inline' },
    { id: 'mathjax_block', name: 'mathjaxBlock', Icon: SquareSigma, label: 'editor.mathjax_block' },
    { id: 'latex', name: 'latex', Icon: CodeXml, label: 'editor.latex' },
    {
      id: 'cloze',
      name: 'cloze',
      Icon: ChevronUp,
      label: 'editor.cloze_next',
      shortcut: 'Control+Shift+C Meta+Shift+C',
    },
    {
      id: 'cloze_same',
      name: 'clozeSame',
      Icon: ChevronDown,
      label: 'editor.cloze_same',
      shortcut: 'Control+Alt+Shift+C Meta+Alt+Shift+C',
    },
  ];

  function send(message: Record<string, unknown>): void {
    iframe.value?.contentWindow?.postMessage(message, '*');
  }

  function sendTheme(): void {
    if (!ready.value) return;
    send({ type: 'theme', dark: document.documentElement.classList.contains('dark') });
  }

  function sendLoad(html: string): void {
    send({
      type: 'load',
      html,
      plainText: plainText.value,
      rtl: rtl.value,
      font: font.value,
      size: size.value,
      description: description.value,
      dark: document.documentElement.classList.contains('dark'),
      source: sourceOpen.value,
      mediaBase: mediaBase.value,
    });
    loadedSignature = signature(html);
    loadedMediaBase = mediaBase.value;
  }

  function signature(html: string): string {
    return JSON.stringify({
      html,
      plainText: plainText.value,
      rtl: rtl.value,
      font: font.value,
      size: size.value,
      description: description.value,
    });
  }

  function command(name: string, extra: Record<string, unknown> = {}): void {
    if (!ready.value) return;
    send({ type: 'command', name, ...extra });
  }

  function toggleSource(): void {
    if (plainText.value) return;
    sourceOpen.value = !sourceOpen.value;
    if (ready.value) send({ type: 'source', open: sourceOpen.value });
    if (!ready.value) sendLoad(value.value);
  }

  function sendWrap(): void {
    if (!ready.value) return;
    send({ type: 'wrap', wrapped: wrapped.value });
  }

  /** Wrapping is a display choice rather than a formatting command, so it also works in source mode. */
  function toggleWrap(): void {
    wrapped.value = !wrapped.value;
    sendWrap();
  }

  function applyColor(property: 'textColor' | 'highlight', event: React.SyntheticEvent): void {
    const input = event.currentTarget as HTMLInputElement;
    command(property, { color: input.value });
  }

  async function uploadFile(file: File): Promise<void> {
    const uploader = upload.value;
    if (!uploader) return;
    try {
      const media = await uploader(file);
      if (disposed) return;
      command('insertMedia', { media });
    } catch (err) {
      if (disposed) return;
      toast.error(t.value(uploadErrorKeyFor(err)));
    }
  }

  /**
   * Inserts one item chosen from the media library. The caller registers the deck-scoped name first, and the frame's saved
   * caret is untouched by the dialog, so the insert lands where the author was writing; a rejected registration reports
   * the failure and leaves the picker open.
   */
  async function chooseFromLibrary(item: MediaItem): Promise<void> {
    const picker = pickMedia.value;
    if (!picker) return;
    try {
      const media = await picker(item);
      if (disposed) return;
      command('insertMedia', { media });
      pickerOpen.value = false;
    } catch (err) {
      if (disposed) return;
      toast.error(t.value(pickerErrorKeyFor(err)));
      throw err;
    }
  }

  function pickFile(): void {
    fileInput.value?.click();
  }

  function onFileChosen(event: React.SyntheticEvent): void {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void uploadFile(file);
  }

  /** A non-negative decimal, or empty for "not set". */
  function segmentNumber(raw: string): boolean {
    const value = raw.trim();
    return value === '' || /^\d+(\.\d+)?$/.test(value);
  }

  const audioNumberInvalid = View.computed(
    () => !segmentNumber(audioStart.value) || !segmentNumber(audioEnd.value) || !segmentNumber(audioRate.value),
  );
  const audioRangeInvalid = View.computed(
    () =>
      audioStart.value.trim() !== '' &&
      audioEnd.value.trim() !== '' &&
      Number(audioEnd.value) <= Number(audioStart.value),
  );
  const audioCanInsert = View.computed(
    () => audioFile.value !== null && !audioBusy.value && !audioNumberInvalid.value && !audioRangeInvalid.value,
  );

  function openAudio(): void {
    audioFile.value = null;
    audioStart.value = '';
    audioEnd.value = '';
    audioRate.value = '';
    audioLoop.value = false;
    audioOpen.value = true;
  }

  function pickAudio(): void {
    audioInput.value?.click();
  }

  function onAudioChosen(event: React.SyntheticEvent): void {
    const input = event.currentTarget as HTMLInputElement;
    audioFile.value = input.files?.[0] ?? null;
    input.value = '';
  }

  // The language a speech insert used last, offered again for the next one: a deck is usually in one language.
  const TTS_LANG_STORAGE_KEY = 'engram-editor-tts-lang';
  const TTS_LANGS = ['zh_CN', 'zh_TW', 'ja_JP', 'ko_KR', 'en_US', 'en_GB', 'fr_FR', 'de_DE', 'es_ES', 'it_IT', 'ru_RU'];

  const ttsLangInvalid = View.computed(
    () => ttsLang.value.trim() !== '' && !/^[A-Za-z]{2,3}(?:[_-][A-Za-z0-9]{2,8})*$/.test(ttsLang.value.trim()),
  );
  const ttsSpeedInvalid = View.computed(
    () => !segmentNumber(ttsSpeed.value) || (ttsSpeed.value.trim() !== '' && Number(ttsSpeed.value) <= 0),
  );
  const ttsCanInsert = View.computed(
    () => ttsText.value.trim() !== '' && ttsLang.value.trim() !== '' && !ttsLangInvalid.value && !ttsSpeedInvalid.value,
  );
  const rubyCanInsert = View.computed(() => rubyBase.value.trim() !== '' && rubyReading.value.trim() !== '');

  /**
   * Opens the ruby or speech dialog once the frame has said what is selected, so the text input starts from the
   * selection the insert will replace. Without a ready frame there is no selection to ask about.
   */
  function openWithSelection(dialog: 'ruby' | 'tts'): void {
    if (!ready.value) {
      showDialog(dialog, '');
      return;
    }
    awaitingSelection = dialog;
    send({ type: 'selection' });
  }

  function showDialog(dialog: 'ruby' | 'tts', selected: string): void {
    const text = selected.trim();
    if (dialog === 'ruby') {
      rubyBase.value = text;
      rubyReading.value = '';
      rubyOpen.value = true;
      return;
    }
    ttsText.value = text;
    ttsSpeed.value = '';
    ttsVisible.value = true;
    try {
      ttsLang.value = window.localStorage.getItem(TTS_LANG_STORAGE_KEY) ?? '';
    } catch {
      ttsLang.value = '';
    }
    ttsOpen.value = true;
  }

  function insertRuby(): void {
    if (!rubyCanInsert.value) return;
    command('insertRuby', { base: rubyBase.value.trim(), reading: rubyReading.value.trim() });
    rubyOpen.value = false;
  }

  function insertTts(): void {
    if (!ttsCanInsert.value) return;
    const lang = ttsLang.value.trim().replaceAll('-', '_');
    command('insertTts', { text: ttsText.value.trim(), lang, speed: ttsSpeed.value.trim(), visible: ttsVisible.value });
    try {
      window.localStorage.setItem(TTS_LANG_STORAGE_KEY, lang);
    } catch {
      // Storage unavailable: the next dialog starts empty.
    }
    ttsOpen.value = false;
  }

  /**
   * Uploads the chosen sound and inserts Anki's [sound:] tag with the segment attributes the dialog collected.
   * The upload has to finish inside the frame's saved caret, so the command carries the finished media reference.
   */
  async function insertAudio(): Promise<void> {
    const file = audioFile.value;
    const uploader = upload.value;
    if (!file || !uploader || !audioCanInsert.value) return;
    audioBusy.value = true;
    try {
      const media = await uploader(file);
      if (disposed) return;
      command('insertAudio', {
        media,
        start: audioStart.value.trim(),
        end: audioEnd.value.trim(),
        rate: audioRate.value.trim(),
        loop: audioLoop.value,
      });
      audioOpen.value = false;
    } catch (err) {
      if (disposed) return;
      toast.error(t.value(uploadErrorKeyFor(err)));
    } finally {
      audioBusy.value = false;
    }
  }

  /**
   * The frame's height; a fixed floor keeps an empty field usable, and the iframe never grows
   * unbounded because the frame reports its own content height.
   */
  const frameHeight = View.computed(() => Math.max(height.value, 80));

  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
  }

  async function handleUpload(id: string, file: File): Promise<void> {
    if (!upload.value) {
      send({ type: 'uploadError', id, code: 'no_uploader' });
      return;
    }
    try {
      const media = await upload.value(file);
      if (disposed) return;
      send({ type: 'uploaded', id, ...media });
    } catch (err) {
      if (disposed) return;
      send({ type: 'uploadError', id, code: err instanceof Error ? err.name : '' });
      toast.error(t.value(uploadErrorKeyFor(err)));
    }
  }

  function onMessage(event: MessageEvent): void {
    const frame = iframe.value;
    if (!frame || event.source !== frame.contentWindow) return;
    const data: unknown = event.data;
    if (!isRecord(data) || typeof data.type !== 'string') return;

    switch (data.type) {
      case 'ready':
        ready.value = true;
        loadedSignature = '';
        // The frame reloaded (or announced itself for the first time): send the current value even when
        // it is empty, because the presentation options still have to reach the new document.
        lastEcho = null;
        sendTheme();
        sendWrap();
        return;
      case 'change':
        if (typeof data.html !== 'string') return;
        lastEcho = data.html;
        onvalue.value(data.html);
        return;
      case 'themed':
        themedFrame.value = frame;
        return;
      case 'height':
        if (typeof data.px === 'number' && Number.isFinite(data.px) && data.px >= 0 && data.px <= 100000) {
          height.value = Math.round(data.px);
        }
        return;
      case 'selection': {
        const dialog = awaitingSelection;
        awaitingSelection = null;
        if (dialog) showDialog(dialog, typeof data.text === 'string' ? data.text : '');
        return;
      }
      case 'upload': {
        if (typeof data.id !== 'string' || !(data.file instanceof File) || typeof data.kind !== 'string') return;
        void handleUpload(data.id, data.file);
        return;
      }
      default:
        return;
    }
  }

  /** Clears the field for a new note; a sticky field keeps what it held. */
  function reset(): void {
    if (options.value.sticky) return;
    sourceOpen.value = false;
    lastEcho = null;
    onvalue.value('');
    if (ready.value) sendLoad('');
    else loadedSignature = '';
  }

  /** Replaces the field's value through the frame, e.g. when the host loads another note. */
  function load(html: string): void {
    lastEcho = html;
    if (ready.value) sendLoad(html);
  }

  // One load per value/presentation change. The echo of a `change` the frame itself reported is
  // skipped, so typing never reloads the document and never moves the caret.
  View.watch(() => {
    void [
      value.value,
      plainText.value,
      rtl.value,
      font.value,
      size.value,
      description.value,
      ready.value,
      mediaBase.value,
    ];
    if (!ready.value) return;
    // The base usually arrives after the first load. The frame resolves names only while it parses the field, so a new
    // base always reloads, even when the value is the frame's own echo.
    if (mediaBase.value !== loadedMediaBase) {
      sendLoad(value.value);
      return;
    }
    if (lastEcho !== null && value.value === lastEcho) {
      loadedSignature = signature(value.value);
      return;
    }
    if (signature(value.value) === loadedSignature) return;
    sendLoad(value.value);
  });

  View.watch(() => {
    void document.documentElement.classList.contains('dark');
    sendTheme();
    const observer = new MutationObserver(() => sendTheme());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  });

  View.watch(() => {
    window.addEventListener('message', onMessage);
    return () => {
      disposed = true;
      window.removeEventListener('message', onMessage);
    };
  });
  View.expose({ reset, load });
  return () =>
    (() => {
      const wrapButton = () => (
        <button
          type="button"
          data-testid={[testId.value, '-wrap-toggle'].join('')}
          aria-label={t.value('editor.wrap.label', { field: label.value })}
          title={t.value('editor.wrap.label', { field: label.value })}
          aria-pressed={wrapped.value}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggleWrap}
          className={toolbarButton}
        >
          <WrapText aria-hidden="true" className="size-4" />
        </button>
      );
      return (
        <>
          <div data-testid={[testId.value, '-frame'].join('')} className="field-frame @container">
            {!plainText.value ? (
              <>
                <div
                  role="group"
                  aria-label={t.value('editor.toolbar', { field: label.value })}
                  data-testid={[testId.value, '-toolbar'].join('')}
                  className="field-frame-header flex flex-wrap items-center gap-x-0.5 gap-y-1 px-1.5 py-1 @max-sm:gap-x-1"
                >
                  {View.items(inlineActions).map((action, __index) => (
                    <View.Fragment key={View.keyFor(action.id)}>
                      {
                        <button
                          type="button"
                          data-testid={[testId.value, '-format-', action.id].join('')}
                          aria-label={t.value(action.label, { field: label.value })}
                          title={t.value(action.label, { field: label.value })}
                          aria-keyshortcuts={action.shortcut}
                          disabled={sourceOpen.value}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => command(action.name, action.extra)}
                          className={toolbarButton}
                        >
                          <action.Icon aria-hidden="true" className="size-4" />
                        </button>
                      }
                    </View.Fragment>
                  ))}
                  <label
                    title={t.value('editor.text_color', { field: label.value })}
                    className={[
                      toolbarButton,
                      ' relative ',
                      sourceOpen.value ? 'pointer-events-none opacity-40' : '',
                    ].join('')}
                  >
                    <Palette aria-hidden="true" className="size-4" />
                    <input
                      type="color"
                      data-testid={[testId.value, '-text-color'].join('')}
                      aria-label={t.value('editor.text_color', { field: label.value })}
                      disabled={sourceOpen.value}
                      onInput={(event) => applyColor('textColor', event)}
                      className="absolute inset-0 cursor-pointer opacity-0"
                    />
                  </label>
                  <label
                    title={t.value('editor.highlight', { field: label.value })}
                    className={[
                      toolbarButton,
                      ' relative ',
                      sourceOpen.value ? 'pointer-events-none opacity-40' : '',
                    ].join('')}
                  >
                    <Highlighter aria-hidden="true" className="size-4" />
                    <input
                      type="color"
                      data-testid={[testId.value, '-highlight'].join('')}
                      aria-label={t.value('editor.highlight', { field: label.value })}
                      value="#fff59d"
                      disabled={sourceOpen.value}
                      onInput={(event) => applyColor('highlight', event)}
                      className="absolute inset-0 cursor-pointer opacity-0"
                    />
                  </label>
                  {View.items(listActions).map((action, index) => (
                    <View.Fragment key={View.keyFor(action.id)}>
                      {
                        <button
                          type="button"
                          data-testid={[testId.value, '-format-', action.id].join('')}
                          aria-label={t.value(action.label, { field: label.value })}
                          title={t.value(action.label, { field: label.value })}
                          disabled={sourceOpen.value}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => command(action.name, action.extra)}
                          className={[toolbarButton, ' ', index === 0 ? groupStart : ''].join('')}
                        >
                          <action.Icon aria-hidden="true" className="size-4" />
                        </button>
                      }
                    </View.Fragment>
                  ))}
                  {View.items(alignActions).map((action, index) => (
                    <View.Fragment key={View.keyFor(action.id)}>
                      {
                        <button
                          type="button"
                          data-testid={[testId.value, '-format-', action.id].join('')}
                          aria-label={t.value(action.label, { field: label.value })}
                          title={t.value(action.label, { field: label.value })}
                          disabled={sourceOpen.value}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => command(action.name, action.extra)}
                          className={[toolbarButton, ' ', index === 0 ? groupStart : ''].join('')}
                        >
                          <action.Icon aria-hidden="true" className="size-4" />
                        </button>
                      }
                    </View.Fragment>
                  ))}
                  {View.items(indentActions).map((action, __index) => (
                    <View.Fragment key={View.keyFor(action.id)}>
                      {
                        <button
                          type="button"
                          data-testid={[testId.value, '-format-', action.id].join('')}
                          aria-label={t.value(action.label, { field: label.value })}
                          title={t.value(action.label, { field: label.value })}
                          disabled={sourceOpen.value}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => command(action.name, action.extra)}
                          className={toolbarButton}
                        >
                          <action.Icon aria-hidden="true" className="size-4" />
                        </button>
                      }
                    </View.Fragment>
                  ))}
                  <button
                    type="button"
                    data-testid={[testId.value, '-insert-image'].join('')}
                    aria-label={t.value('editor.insert_image', { field: label.value })}
                    title={t.value('editor.insert_image', { field: label.value })}
                    disabled={sourceOpen.value}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={pickFile}
                    className={[toolbarButton, ' ', groupStart].join('')}
                  >
                    <ImagePlus aria-hidden="true" className="size-4" />
                  </button>
                  <button
                    type="button"
                    data-testid={[testId.value, '-insert-audio'].join('')}
                    aria-label={t.value('editor.audio.open', { field: label.value })}
                    title={t.value('editor.audio.open', { field: label.value })}
                    disabled={sourceOpen.value}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={openAudio}
                    className={toolbarButton}
                  >
                    <Music aria-hidden="true" className="size-4" />
                  </button>
                  {pickMedia.value ? (
                    <button
                      type="button"
                      data-testid={[testId.value, '-insert-library'].join('')}
                      aria-label={t.value('media.open')}
                      title={t.value('media.open')}
                      disabled={sourceOpen.value}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => (pickerOpen.value = true)}
                      className={toolbarButton}
                    >
                      <Images aria-hidden="true" className="size-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    data-testid={[testId.value, '-insert-ruby'].join('')}
                    aria-label={t.value('editor.ruby.open', { field: label.value })}
                    title={t.value('editor.ruby.open', { field: label.value })}
                    disabled={sourceOpen.value}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => openWithSelection('ruby')}
                    className={toolbarButton}
                  >
                    <Languages aria-hidden="true" className="size-4" />
                  </button>
                  <button
                    type="button"
                    data-testid={[testId.value, '-insert-tts'].join('')}
                    aria-label={t.value('editor.tts.open', { field: label.value })}
                    title={t.value('editor.tts.open', { field: label.value })}
                    disabled={sourceOpen.value}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => openWithSelection('tts')}
                    className={toolbarButton}
                  >
                    <Speech aria-hidden="true" className="size-4" />
                  </button>
                  {View.items(insertActions).map((action, __index) => (
                    <View.Fragment key={View.keyFor(action.id)}>
                      {
                        <button
                          type="button"
                          data-testid={[testId.value, '-format-', action.id].join('')}
                          aria-label={t.value(action.label, { field: label.value })}
                          title={t.value(action.label, { field: label.value })}
                          aria-keyshortcuts={action.shortcut}
                          disabled={sourceOpen.value}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => command(action.name, action.extra)}
                          className={toolbarButton}
                        >
                          <action.Icon aria-hidden="true" className="size-4" />
                        </button>
                      }
                    </View.Fragment>
                  ))}
                  <button
                    type="button"
                    data-testid={[testId.value, '-source-toggle'].join('')}
                    aria-label={t.value('editor.source.toggle', { field: label.value })}
                    title={t.value('editor.source.toggle', { field: label.value })}
                    aria-pressed={sourceOpen.value}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={toggleSource}
                    className={[toolbarButton, ' ', groupStart].join('')}
                  >
                    <CodeXml aria-hidden="true" className="size-4" />
                  </button>
                  {wrapButton()}
                </div>
                {sourceOpen.value ? (
                  <p
                    data-testid={[testId.value, '-source-hint'].join('')}
                    className="px-1.5 pb-1 text-xs text-muted-foreground"
                  >
                    {t.value('editor.source.hint')}
                  </p>
                ) : null}
              </>
            ) : (
              <>
                {' '}
                <div
                  data-testid={[testId.value, '-plain-toolbar'].join('')}
                  className="field-frame-header flex items-center justify-end px-1.5 py-1"
                >
                  {wrapButton()}
                </div>
              </>
            )}
            {options.value.collapsed ? (
              <>
                {' '}
                <div className="flex items-center justify-end gap-1 px-1.5 py-0.5">
                  <button
                    type="button"
                    data-testid={[testId.value, '-collapse-toggle'].join('')}
                    aria-label={t.value(expanded.value ? 'editor.collapsed.hide' : 'editor.collapsed.show', {
                      field: label.value,
                    })}
                    title={t.value(expanded.value ? 'editor.collapsed.hide' : 'editor.collapsed.show', {
                      field: label.value,
                    })}
                    aria-expanded={expanded.value}
                    onClick={() => (expanded.value = !expanded.value)}
                    className={toolbarButton}
                  >
                    {expanded.value ? (
                      <ChevronUp aria-hidden="true" className="size-4" />
                    ) : (
                      <ChevronDown aria-hidden="true" className="size-4" />
                    )}
                  </button>
                </div>
              </>
            ) : null}
            {expanded.value ? (
              <iframe
                sandbox="allow-scripts"
                allow="autoplay"
                title={label.value}
                src={src.value}
                data-testid={testId.value}
                className={['block w-full border-0 bg-transparent ', frameShown.value ? '' : 'invisible'].join('')}
                style={{ height: `${frameHeight.value}px` }}
                ref={View.refFor(__input, 'iframe', (__node) => {
                  iframe.value = __node;
                })}
              />
            ) : null}
          </div>
          <input
            type="file"
            accept="image/*,audio/*,video/*"
            tabIndex={-1}
            aria-hidden="true"
            data-testid={[testId.value, '-file-input'].join('')}
            onChange={onFileChosen}
            className="hidden"
            ref={View.refFor(__input, 'fileInput', (__node) => {
              fileInput.value = __node;
            })}
          />
          <input
            type="file"
            accept="audio/*"
            tabIndex={-1}
            aria-hidden="true"
            data-testid={[testId.value, '-audio-input'].join('')}
            onChange={onAudioChosen}
            className="hidden"
            ref={View.refFor(__input, 'audioInput', (__node) => {
              audioInput.value = __node;
            })}
          />
          <Dialog
            title={t.value('editor.audio.open', { field: label.value })}
            description={t.value('editor.audio.hint')}
            testId={[testId.value, '-audio-dialog'].join('')}
            open={audioOpen.value}
            bind_open={(__next) => {
              audioOpen.value = __next;
            }}
            children={() => (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void insertAudio();
                }}
                className="space-y-4"
              >
                <div>
                  <span className="block text-sm font-medium text-foreground">{t.value('editor.audio.file')}</span>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      testId={[testId.value, '-audio-choose'].join('')}
                      onclick={pickAudio}
                      children={() => <>{t.value('editor.audio.choose')}</>}
                    />
                    <span
                      data-testid={[testId.value, '-audio-name'].join('')}
                      className="min-w-0 truncate text-sm text-muted-foreground"
                    >
                      {audioFile.value?.name ?? t.value('editor.audio.none')}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <label className="block text-sm font-medium text-foreground">
                    <span>{t.value('editor.audio.start')}</span>
                    <input
                      data-testid={[testId.value, '-audio-start'].join('')}
                      inputMode="decimal"
                      spellCheck="false"
                      aria-invalid={!segmentNumber(audioStart.value)}
                      className="field-input mt-1.5 block w-full text-sm"
                      value={audioStart.value ?? ''}
                      onInput={(__event) => {
                        audioStart.value = View.inputValue(__event.currentTarget, audioStart.value);
                      }}
                    />
                  </label>
                  <label className="block text-sm font-medium text-foreground">
                    <span>{t.value('editor.audio.end')}</span>
                    <input
                      data-testid={[testId.value, '-audio-end'].join('')}
                      inputMode="decimal"
                      spellCheck="false"
                      aria-invalid={!segmentNumber(audioEnd.value) || audioRangeInvalid.value}
                      className="field-input mt-1.5 block w-full text-sm"
                      value={audioEnd.value ?? ''}
                      onInput={(__event) => {
                        audioEnd.value = View.inputValue(__event.currentTarget, audioEnd.value);
                      }}
                    />
                  </label>
                  <label className="block text-sm font-medium text-foreground">
                    <span>{t.value('editor.audio.rate')}</span>
                    <input
                      data-testid={[testId.value, '-audio-rate'].join('')}
                      inputMode="decimal"
                      spellCheck="false"
                      aria-invalid={!segmentNumber(audioRate.value)}
                      className="field-input mt-1.5 block w-full text-sm"
                      value={audioRate.value ?? ''}
                      onInput={(__event) => {
                        audioRate.value = View.inputValue(__event.currentTarget, audioRate.value);
                      }}
                    />
                  </label>
                </div>
                {audioNumberInvalid.value ? (
                  <p
                    role="alert"
                    data-testid={[testId.value, '-audio-number-error'].join('')}
                    className="text-sm text-destructive-foreground"
                  >
                    {t.value('editor.audio.bad_number')}
                  </p>
                ) : (
                  <>
                    {audioRangeInvalid.value ? (
                      <p
                        role="alert"
                        data-testid={[testId.value, '-audio-range-error'].join('')}
                        className="text-sm text-destructive-foreground"
                      >
                        {t.value('editor.audio.bad_range')}
                      </p>
                    ) : null}
                  </>
                )}
                <div className="flex items-center gap-2">
                  <Checkbox
                    testId={[testId.value, '-audio-loop'].join('')}
                    checked={audioLoop.value}
                    onCheckedChange={(checked) => (audioLoop.value = checked)}
                    label={t.value('editor.audio.loop')}
                  />
                  <span className="text-sm text-foreground/80">{t.value('editor.audio.loop')}</span>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    testId={[testId.value, '-audio-cancel'].join('')}
                    onclick={() => (audioOpen.value = false)}
                    children={() => <>{t.value('editor.audio.cancel')}</>}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    testId={[testId.value, '-audio-submit'].join('')}
                    disabled={!audioCanInsert.value}
                    loading={audioBusy.value}
                    children={() => <>{t.value('editor.audio.insert')}</>}
                  />
                </div>
              </form>
            )}
          />
          <Dialog
            title={t.value('editor.ruby.open', { field: label.value })}
            description={t.value('editor.ruby.hint')}
            testId={[testId.value, '-ruby-dialog'].join('')}
            open={rubyOpen.value}
            bind_open={(__next) => {
              rubyOpen.value = __next;
            }}
            children={() => (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  insertRuby();
                }}
                className="space-y-4"
              >
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm font-medium text-foreground">
                    <span>{t.value('editor.ruby.base')}</span>
                    <input
                      data-testid={[testId.value, '-ruby-base'].join('')}
                      className="field-input mt-1.5 block w-full text-sm"
                      value={rubyBase.value ?? ''}
                      onInput={(__event) => {
                        rubyBase.value = View.inputValue(__event.currentTarget, rubyBase.value);
                      }}
                    />
                  </label>
                  <label className="block text-sm font-medium text-foreground">
                    <span>{t.value('editor.ruby.reading')}</span>{' '}
                    <input
                      data-testid={[testId.value, '-ruby-reading'].join('')}
                      spellCheck="false"
                      autoFocus={true}
                      className="field-input mt-1.5 block w-full text-sm"
                      value={rubyReading.value ?? ''}
                      onInput={(__event) => {
                        rubyReading.value = View.inputValue(__event.currentTarget, rubyReading.value);
                      }}
                    />
                  </label>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    testId={[testId.value, '-ruby-cancel'].join('')}
                    onclick={() => (rubyOpen.value = false)}
                    children={() => <>{t.value('editor.audio.cancel')}</>}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    testId={[testId.value, '-ruby-submit'].join('')}
                    disabled={!rubyCanInsert.value}
                    children={() => <>{t.value('editor.audio.insert')}</>}
                  />
                </div>
              </form>
            )}
          />
          <Dialog
            title={t.value('editor.tts.open', { field: label.value })}
            description={t.value('editor.tts.hint')}
            testId={[testId.value, '-tts-dialog'].join('')}
            open={ttsOpen.value}
            bind_open={(__next) => {
              ttsOpen.value = __next;
            }}
            children={() => (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  insertTts();
                }}
                className="space-y-4"
              >
                <label className="block text-sm font-medium text-foreground">
                  <span>{t.value('editor.tts.text')}</span>
                  <input
                    data-testid={[testId.value, '-tts-text'].join('')}
                    className="field-input mt-1.5 block w-full text-sm"
                    value={ttsText.value ?? ''}
                    onInput={(__event) => {
                      ttsText.value = View.inputValue(__event.currentTarget, ttsText.value);
                    }}
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm font-medium text-foreground">
                    <span>{t.value('editor.tts.lang')}</span>
                    <input
                      data-testid={[testId.value, '-tts-lang'].join('')}
                      list={[testId.value, '-tts-langs'].join('')}
                      placeholder="ja_JP"
                      spellCheck="false"
                      aria-invalid={ttsLangInvalid.value}
                      className="field-input mt-1.5 block w-full text-sm"
                      value={ttsLang.value ?? ''}
                      onInput={(__event) => {
                        ttsLang.value = View.inputValue(__event.currentTarget, ttsLang.value);
                      }}
                    />
                    <datalist id={[testId.value, '-tts-langs'].join('')}>
                      {View.items(TTS_LANGS).map((code, __index) => (
                        <View.Fragment key={View.keyFor(code)}>{<option value={code} />}</View.Fragment>
                      ))}
                    </datalist>
                  </label>
                  <label className="block text-sm font-medium text-foreground">
                    <span>{t.value('editor.tts.speed')}</span>
                    <input
                      data-testid={[testId.value, '-tts-speed'].join('')}
                      inputMode="decimal"
                      placeholder="1.0"
                      spellCheck="false"
                      aria-invalid={ttsSpeedInvalid.value}
                      className="field-input mt-1.5 block w-full text-sm"
                      value={ttsSpeed.value ?? ''}
                      onInput={(__event) => {
                        ttsSpeed.value = View.inputValue(__event.currentTarget, ttsSpeed.value);
                      }}
                    />
                  </label>
                </div>
                {ttsLangInvalid.value ? (
                  <p
                    role="alert"
                    data-testid={[testId.value, '-tts-lang-error'].join('')}
                    className="text-sm text-destructive-foreground"
                  >
                    {t.value('editor.tts.bad_lang')}
                  </p>
                ) : (
                  <>
                    {ttsSpeedInvalid.value ? (
                      <p
                        role="alert"
                        data-testid={[testId.value, '-tts-speed-error'].join('')}
                        className="text-sm text-destructive-foreground"
                      >
                        {t.value('editor.tts.bad_speed')}
                      </p>
                    ) : null}
                  </>
                )}
                <div className="flex items-center gap-2">
                  <Checkbox
                    testId={[testId.value, '-tts-visible'].join('')}
                    checked={ttsVisible.value}
                    onCheckedChange={(checked) => (ttsVisible.value = checked)}
                    label={t.value('editor.tts.visible')}
                  />
                  <span className="text-sm text-foreground/80">{t.value('editor.tts.visible')}</span>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    testId={[testId.value, '-tts-cancel'].join('')}
                    onclick={() => (ttsOpen.value = false)}
                    children={() => <>{t.value('editor.audio.cancel')}</>}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    testId={[testId.value, '-tts-submit'].join('')}
                    disabled={!ttsCanInsert.value}
                    children={() => <>{t.value('editor.audio.insert')}</>}
                  />
                </div>
              </form>
            )}
          />
          {pickMedia.value ? (
            <MediaPicker
              deckId={mediaDeckId.value}
              onchoose={chooseFromLibrary}
              testId={[testId.value, '-media-picker'].join('')}
              open={pickerOpen.value}
              bind_open={(__next) => {
                pickerOpen.value = __next;
              }}
            />
          ) : null}
        </>
      );
    })();
});
export default RichTextField;
