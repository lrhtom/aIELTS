import * as View from '../react/view';

/**
 * The rendered cards of one worked example on the note type help page.
 *
 * The example is sent to the server as an unsaved note type with a sample note, so the faces come from the same renderer
 * and card generation a real note goes through: a conditional template that stays empty produces no card, and a cloze
 * produces one card per number. The faces only enter the sandboxed card frame. The request waits until the example is
 * near the viewport, because the page holds many examples and each shown card mounts two frames.
 */
import { onMount } from '../react/view';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { t } from '../i18n';
import { ApiClientError, type ApiClient, type NotePreviewCard, type NoteTypeConfig } from '../api';
import { NOTE_PREVIEW_CSS, faceStyle } from '../card-frame';
import CardFrame from './CardFrame';
import Skeleton from './ui/Skeleton';
import Button from './ui/Button';

interface Props {
  client: ApiClient;
  deckId: string;
  config: NoteTypeConfig;
  /** The sample note, keyed by field name. */
  fields: Record<string, string>;
  tags?: string[];
  testId?: string;
}

type Status = 'idle' | 'loading' | 'ready' | 'unavailable' | 'failed';
type ViewProps = Props;
const NoteTypeExamplePreview = View.component<ViewProps>(function NoteTypeExamplePreview(__input) {
  const client = View.prop(__input, 'client');
  const deckId = View.prop(__input, 'deckId');
  const config = View.prop(__input, 'config');
  const fields = View.prop(__input, 'fields');
  const tags = View.prop(__input, 'tags', () => []);
  const testId = View.prop(__input, 'testId');
  const status = View.state<Status>('idle');
  const cards = View.state<NotePreviewCard[]>([]);
  const index = View.state(0);
  const root = View.state<HTMLElement | null>(null);

  const count = View.computed(() => cards.value.length);
  const shown = View.computed(() => cards.value[Math.min(index.value, Math.max(count.value - 1, 0))] ?? null);

  async function load(): Promise<void> {
    status.value = 'loading';
    try {
      const response = await client.value.previewNoteDraft(deckId.value, config.value, fields.value, tags.value, {
        frame: true,
      });
      cards.value = response.cards;
      index.value = 0;
      status.value = 'ready';
    } catch (cause) {
      // The preview endpoint belongs to the deck's editors; a reader is told why there is no preview instead of being
      // offered a retry that cannot succeed.
      status.value = cause instanceof ApiClientError && cause.isForbidden ? 'unavailable' : 'failed';
    }
  }

  function cardName(card: NotePreviewCard): string {
    return card.cloze_ordinal > 0
      ? t.value('note_preview.cloze_name', { template: card.template, ordinal: card.cloze_ordinal })
      : card.template;
  }

  /** Steps by one card; the buttons are disabled at both ends, so the index never wraps. */
  function step(delta: number): void {
    index.value = Math.min(Math.max(index.value + delta, 0), Math.max(count.value - 1, 0));
  }

  onMount(() => {
    const Observer = typeof IntersectionObserver === 'function' ? IntersectionObserver : null;
    if (!Observer || !root.value) {
      void load();
      return;
    }
    const observer = new Observer(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void load();
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(root.value);
    return () => observer.disconnect();
  });

  const pagerButton =
    'inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent';
  return () => (
    <div
      data-testid={testId.value}
      data-status={status.value}
      className="space-y-2"
      ref={View.refFor(__input, 'root', (__node) => {
        root.value = __node;
      })}
    >
      <div className="flex min-h-7 items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{t.value('notetype_help.label.preview')}</span>{' '}
        {shown.value && count.value > 1 ? (
          <div data-testid="note-type-help-preview-pager" className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              aria-label={t.value('note_preview.prev')}
              title={t.value('note_preview.prev')}
              disabled={index.value === 0}
              onClick={() => step(-1)}
              data-testid="note-type-help-preview-prev"
              className={pagerButton}
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
            <p aria-live="polite" className="min-w-0 truncate text-xs">
              <span className="font-medium text-foreground tabular-nums">
                {t.value('note_preview.position', { current: index.value + 1, total: count.value })}
              </span>
              <span aria-hidden="true" className="text-muted-foreground">
                {' · '}
              </span>
              <span data-testid="note-type-help-preview-card-name" className="text-muted-foreground">
                {cardName(shown.value)}
              </span>
            </p>
            <button
              type="button"
              aria-label={t.value('note_preview.next')}
              title={t.value('note_preview.next')}
              disabled={index.value >= count.value - 1}
              onClick={() => step(1)}
              data-testid="note-type-help-preview-next"
              className={pagerButton}
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </div>
        ) : null}
      </div>
      {status.value === 'idle' || status.value === 'loading' ? (
        <Skeleton testId="note-type-help-preview-loading" label={t.value('note_preview.loading')} lines={2} />
      ) : (
        <>
          {status.value === 'unavailable' ? (
            <p data-testid="note-type-help-preview-unavailable" className="text-xs text-muted-foreground">
              {t.value('notetype_help.preview.unavailable')}
            </p>
          ) : (
            <>
              {status.value === 'failed' ? (
                <div
                  data-testid="note-type-help-preview-failed"
                  className="flex items-center gap-3 text-xs text-muted-foreground"
                >
                  <span>{t.value('note_preview.failed')}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onclick={() => void load()}
                    children={() => (
                      <>
                        <RefreshCw aria-hidden="true" className="size-3.5" />
                        <span>{t.value('common.retry')}</span>
                      </>
                    )}
                  />
                </div>
              ) : (
                <>
                  {shown.value
                    ? (() => {
                        const card = shown.value;
                        return (
                          <div className="grid gap-2 sm:grid-cols-2">
                            <div
                              data-testid="note-type-help-preview-front"
                              className="min-w-0 space-y-1.5 rounded-md border border-border bg-background p-3"
                            >
                              <div className="text-xs text-muted-foreground">{t.value('note_preview.front')}</div>
                              <CardFrame
                                html={card.front.html}
                                css={faceStyle(NOTE_PREVIEW_CSS, card.front.css)}
                                bodyClass={card.front.body_class}
                                side="question"
                                mediaBase={card.front.media_base}
                                avTags={card.front.av_tags ?? []}
                                title={t.value('note_preview.front')}
                                focusAnswer={false}
                              />
                            </div>
                            <div
                              data-testid="note-type-help-preview-back"
                              className="min-w-0 space-y-1.5 rounded-md border border-border bg-background p-3"
                            >
                              <div className="text-xs text-muted-foreground">{t.value('note_preview.back')}</div>
                              <CardFrame
                                html={card.back.html}
                                css={faceStyle(NOTE_PREVIEW_CSS, card.back.css)}
                                bodyClass={card.back.body_class}
                                side="answer"
                                mediaBase={card.back.media_base}
                                avTags={card.back.av_tags ?? []}
                                title={t.value('note_preview.back')}
                              />
                            </div>
                          </div>
                        );
                      })()
                    : null}
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
});
export default NoteTypeExamplePreview;
