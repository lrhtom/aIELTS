import * as View from '../react/view';
import { onMount } from '../react/view';
import { t, localeStore } from '../i18n';
import { formatNumber } from '../format';
import { apiClient } from '../api';
import type { DeckPreviewCard, DeckPreviewNoteTypeSection, DeckPreviewSort } from '../api';
import { routeStore } from '../router';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import Select from '../components/ui/Select';
import Skeleton from '../components/ui/Skeleton';
import EmptyState from '../components/ui/EmptyState';
import { toast } from '../components/ui/toast';
import { cn } from '../components/ui/utils';
import CardFrame, { type CardFrameKey } from '../components/CardFrame';
import { REVIEW_BACK_CSS, REVIEW_FRONT_CSS, faceStyle } from '../card-frame';
import { ChevronLeft, ChevronRight, Layers, SkipBack, SkipForward } from 'lucide-react';
type ViewProps = {};
const DeckPreviewView = View.component<ViewProps>(function DeckPreviewView(__input) {
  /**
   * Deck content preview: every card of one deck with both rendered faces, front above back, and a
   * cursor that moves card by card or note by note. The faces are the review renderer's, so the page
   * shows the same answer controls, audio, TTS and image-occlusion behaviour as the review page;
   * nothing here is graded.
   *
   * The cursor is a position in the whole deck, and one request fetches the page that contains it.
   * Moving inside a fetched page is local; crossing a page boundary fetches the next one. The order
   * can switch between creation order and note type grouping, which resets the cursor because the
   * card at position N changes. The header carries two jumps: the card number, and the note type
   * selector that the note type order adds, whose options are the server's grouping of the deck.
   * A note step skips the remaining cards of a multi-card note; the server resolves where it lands
   * because the boundary can cross a page.
   */
  const deckId = View.computed(() => routeStore.value.params.id || '');

  /** Cards per request; the server caps the value at its own maximum. */
  const perPage = 20;

  const sort = View.state<DeckPreviewSort>('created');

  // Zero-based position across the whole deck, not inside the fetched page.
  const position = View.state(0);

  // Pages already fetched, keyed by their 1-based page number, so moving back inside the loaded
  // window never refetches.
  const pages = View.state<Record<number, DeckPreviewCard[]>>({});
  const total = View.state(0);
  const loading = View.state(true);
  const failed = View.state(false);

  // Discards a response that belongs to an older sort or page after the cursor already moved on.
  let requestToken = 0;

  // The note type grouping of the deck; only the note type order sends it.
  const noteTypes = View.state<DeckPreviewNoteTypeSection[]>([]);

  // What the reader typed into the card number field; null mirrors the current position.
  const jumpDraft = View.state<string | null>(null);

  // True while a note step is being resolved, so a second click cannot start another step.
  const noteStepping = View.state(false);

  // A note step that found no other note in one direction disables that direction until the cursor
  // moves again.
  const noPreviousNote = View.state(false);
  const noNextNote = View.state(false);

  const pageOf = (index: number) => Math.floor(index / perPage) + 1;
  const card = View.computed(() => pages.value[pageOf(position.value)]?.[position.value % perPage] ?? null);
  const atStart = View.computed(() => position.value <= 0);
  const atEnd = View.computed(() => total.value === 0 || position.value >= total.value - 1);

  // The card number field shows the draft while the reader types and the cursor otherwise.
  const jumpValue = View.computed(() => jumpDraft.value ?? String(position.value + 1));
  const typeOptions = View.computed(() =>
    noteTypes.value.map((section) => ({
      value: section.name,
      label: t.value('deck.preview.type.option', {
        name: section.name,
        cards: formatNumber(section.count, localeStore.value),
      }),
    })),
  );
  const backNoteBlocked = View.computed(() => atStart.value || noPreviousNote.value || noteStepping.value);
  const forwardNoteBlocked = View.computed(() => atEnd.value || noNextNote.value || noteStepping.value);

  // The bar outlives the faces while a page of cards loads; it needs only the deck total.
  const showNav = View.computed(() => total.value > 0 && !failed.value);

  async function load(page: number): Promise<void> {
    const token = ++requestToken;
    loading.value = true;
    failed.value = false;
    try {
      const response = await apiClient.deckPreviewCards(
        deckId.value,
        { page, perPage, sort: sort.value },
        { frame: true },
      );
      if (token !== requestToken) return;
      pages.value = { ...pages.value, [page]: response.cards };
      total.value = response.total;
      noteTypes.value = response.note_types ?? [];
    } catch {
      if (token === requestToken) failed.value = true;
    } finally {
      if (token === requestToken) loading.value = false;
    }
  }

  onMount(() => {
    if (deckId.value) void load(1);
  });

  function changeSort(value: string): void {
    const next: DeckPreviewSort = value === 'note_type' ? 'note_type' : 'created';
    if (next === sort.value) return;
    sort.value = next;
    position.value = 0;
    pages.value = {};
    total.value = 0;
    noteTypes.value = [];
    jumpDraft.value = null;
    noPreviousNote.value = false;
    noNextNote.value = false;
    void load(1);
  }

  /** Moves the cursor to a zero-based position, fetching its page when that page is not cached. */
  async function goTo(next: number): Promise<void> {
    position.value = next;
    jumpDraft.value = null;
    noPreviousNote.value = false;
    noNextNote.value = false;
    const page = pageOf(next);
    if (!pages.value[page]) await load(page);
  }

  async function move(delta: number): Promise<void> {
    const next = position.value + delta;
    if (next < 0 || next >= total.value) return;
    await goTo(next);
  }

  /**
   * Jumps to the card number the reader typed. An out-of-range number clamps to the deck, junk
   * restores the cursor, and a value that equals the cursor keeps it. Both Enter and leaving the
   * field commit, so typing a number and clicking elsewhere still lands on that card.
   */
  function commitJump(): void {
    const draft = jumpDraft.value;
    if (draft === null) return;
    jumpDraft.value = null;
    const typed = Number.parseInt(draft, 10);
    if (!Number.isFinite(typed)) return;
    const target = Math.min(Math.max(typed, 1), total.value) - 1;
    if (target !== position.value) void goTo(target);
  }

  function onJumpKeydown(event: React.KeyboardEvent): void {
    if (event.key === 'Escape') {
      jumpDraft.value = null;
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    commitJump();
  }

  /** Jumps to the first card of one note type's block. */
  function jumpToType(name: string): void {
    const section = noteTypes.value.find((entry) => entry.name === name);
    if (!section) return;
    void goTo(section.first_position - 1);
  }

  /**
   * Steps to the first card of the adjacent note. The server answers where that card is because the
   * boundary can cross a page; a null answer means the deck has no other note in that direction.
   */
  async function stepNote(forward: boolean): Promise<void> {
    if (noteStepping.value || total.value === 0 || !card.value) return;
    const from = position.value + 1;
    const requestSort = sort.value;
    noteStepping.value = true;
    try {
      const response = await apiClient.deckPreviewNoteStep(deckId.value, {
        from,
        direction: forward ? 'next' : 'prev',
        sort: requestSort,
      });
      // The cursor or the order changed while the request was in flight, so this answer no longer
      // applies: a position means something else in another order.
      if (sort.value !== requestSort || position.value + 1 !== from) return;
      if (response.position === null) {
        if (forward) noNextNote.value = true;
        else noPreviousNote.value = true;
        return;
      }
      await goTo(response.position - 1);
    } catch {
      toast.error(t.value('deck.preview.step_failed'));
    } finally {
      noteStepping.value = false;
    }
  }

  function onFrameKey(message: CardFrameKey): void {
    if (message.key === 'ArrowLeft') {
      if (message.shift) void stepNote(false);
      else void move(-1);
    }
    if (message.key === 'ArrowRight') {
      if (message.shift) void stepNote(true);
      else void move(1);
    }
  }

  function onWindowKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (event.shiftKey) void stepNote(false);
      else void move(-1);
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (event.shiftKey) void stepNote(true);
      else void move(1);
    }
  }

  const sortOptions = View.computed(() => [
    { value: 'created', label: t.value('deck.preview.sort.created') },
    { value: 'note_type', label: t.value('deck.preview.sort.note_type') },
  ]);
  return () => (
    <>
      <View.Listener target="window" event="keydown" handler={onWindowKey} />{' '}
      <Page
        class={cn('flex min-h-[calc(100dvh-var(--app-header-h,0px))] flex-col', showNav.value && 'pb-0')}
        children={() => (
          <>
            <PageHeader
              title={t.value('deck.preview.title')}
              back={{
                href: `/decks/${encodeURIComponent(deckId.value)}`,
                label: t.value('deck.preview.back'),
                testId: 'preview-back-to-deck',
              }}
              testId="preview-title"
              meta={() => (
                <>
                  {total.value > 0 ? (
                    <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                      <label htmlFor="preview-jump" className="cursor-text">
                        {t.value('deck.preview.jump.label')}
                      </label>
                      <input
                        id="preview-jump"
                        data-testid="preview-jump"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        enterKeyHint="go"
                        value={jumpValue.value}
                        onInput={(event) => (jumpDraft.value = event.currentTarget.value)}
                        onKeyDown={onJumpKeydown}
                        onBlur={commitJump}
                        className="field-input h-9 w-20 text-center text-[13px] tabular-nums"
                      />
                      <span data-testid="preview-position" className="tabular-nums">
                        {t.value('deck.preview.total', { total: formatNumber(total.value, localeStore.value) })}
                      </span>
                    </div>
                  ) : null}
                </>
              )}
              actions={() => (
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <span>{t.value('deck.preview.sort')}</span>
                  <Select
                    testId="preview-sort"
                    value={sort.value}
                    options={sortOptions.value}
                    ariaLabel={t.value('deck.preview.sort')}
                    allowDeselect={false}
                    onValueChange={changeSort}
                    class="w-44"
                  />
                  {sort.value === 'note_type' && noteTypes.value.length > 0 ? (
                    <>
                      <span className="ms-2">{t.value('deck.preview.type.label')}</span>
                      <Select
                        testId="preview-type"
                        value={card.value?.note_type ?? ''}
                        options={typeOptions.value}
                        placeholder={t.value('deck.preview.type.label')}
                        ariaLabel={t.value('deck.preview.type.aria')}
                        allowDeselect={false}
                        onValueChange={jumpToType}
                        class="w-52"
                      />
                    </>
                  ) : null}
                </div>
              )}
            />
            <div className="flex-1">
              {failed.value ? (
                <div data-testid="preview-failed" className="rounded-lg border border-border p-6 text-center">
                  <p className="text-sm text-muted-foreground">{t.value('deck.preview.failed')}</p>
                  <Button
                    variant="outline"
                    onclick={() => void load(pageOf(position.value))}
                    testId="preview-retry"
                    class="mt-3"
                    children={() => <>{t.value('deck.preview.retry')}</>}
                  />
                </div>
              ) : (
                <>
                  {loading.value && !card.value ? (
                    <Skeleton
                      testId="preview-loading"
                      label={t.value('deck.preview.title')}
                      variant="lines"
                      lines={6}
                    />
                  ) : (
                    <>
                      {total.value === 0 ? (
                        <EmptyState testId="preview-empty" icon={Layers} text={t.value('deck.preview.empty')} />
                      ) : (
                        <>
                          {card.value ? (
                            <div data-testid="preview-card" className="space-y-4">
                              <p data-testid="preview-meta" className="text-[13px] text-muted-foreground">
                                {t.value('deck.preview.meta', {
                                  note_type: card.value.note_type,
                                  template: card.value.template,
                                })}
                              </p>
                              <section aria-label={t.value('deck.preview.side.front')} className="space-y-2">
                                <h2 className="text-sm font-medium text-muted-foreground">
                                  {t.value('deck.preview.side.front')}
                                </h2>
                                <CardFrame
                                  html={card.value.front.html}
                                  css={faceStyle(REVIEW_FRONT_CSS, card.value.front.css)}
                                  bodyClass={card.value.front.body_class}
                                  side="question"
                                  mediaBase={card.value.front.media_base}
                                  autoplay={card.value.front.autoplay ?? false}
                                  avTags={card.value.front.av_tags ?? []}
                                  ordinal={card.value.ordinal}
                                  title={t.value('deck.preview.side.front')}
                                  focusAnswer={false}
                                  onkey={onFrameKey}
                                />
                              </section>
                              <section aria-label={t.value('deck.preview.side.back')} className="space-y-2">
                                <h2 className="text-sm font-medium text-muted-foreground">
                                  {t.value('deck.preview.side.back')}
                                </h2>
                                <CardFrame
                                  html={card.value.back.html}
                                  css={faceStyle(REVIEW_BACK_CSS, card.value.back.css)}
                                  bodyClass={card.value.back.body_class}
                                  side="answer"
                                  mediaBase={card.value.back.media_base}
                                  autoplay={card.value.back.autoplay ?? false}
                                  avTags={card.value.back.av_tags ?? []}
                                  ordinal={card.value.ordinal}
                                  title={t.value('deck.preview.side.back')}
                                  focusAnswer={false}
                                  onkey={onFrameKey}
                                />
                              </section>
                            </div>
                          ) : null}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
            {showNav.value ? (
              <>
                {' '}
                <div
                  data-testid="preview-nav"
                  className="sticky bottom-0 z-10 -mx-4 mt-6 flex items-center justify-center gap-1.5 border-t border-border bg-background/90 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-8 sm:gap-2 sm:px-8"
                >
                  <Button
                    variant="ghost"
                    size="lg"
                    disabled={backNoteBlocked.value}
                    onclick={() => void stepNote(false)}
                    testId="preview-note-prev"
                    label={t.value('deck.preview.note.previous')}
                    title={t.value('deck.preview.note.previous.title')}
                    class="px-2.5 sm:px-4"
                    children={() => (
                      <>
                        <SkipBack aria-hidden="true" className="size-4" />
                        <span className="hidden sm:inline">{t.value('deck.preview.note.previous')}</span>
                      </>
                    )}
                  />
                  <Button
                    variant="outline"
                    size="lg"
                    disabled={atStart.value}
                    onclick={() => void move(-1)}
                    testId="preview-prev"
                    label={t.value('deck.preview.previous')}
                    title={t.value('deck.preview.previous.title')}
                    class="px-2.5 sm:px-4"
                    children={() => (
                      <>
                        <ChevronLeft aria-hidden="true" className="size-4" />
                        <span className="hidden sm:inline">{t.value('deck.preview.previous')}</span>
                      </>
                    )}
                  />
                  <span
                    data-testid="preview-nav-position"
                    className="min-w-16 px-1 text-center text-sm text-muted-foreground tabular-nums sm:min-w-20"
                  >
                    {t.value('deck.preview.position', {
                      current: formatNumber(position.value + 1, localeStore.value),
                      total: formatNumber(total.value, localeStore.value),
                    })}
                  </span>
                  <Button
                    variant="outline"
                    size="lg"
                    disabled={atEnd.value}
                    onclick={() => void move(1)}
                    testId="preview-next"
                    label={t.value('deck.preview.next')}
                    title={t.value('deck.preview.next.title')}
                    class="px-2.5 sm:px-4"
                    children={() => (
                      <>
                        <span className="hidden sm:inline">{t.value('deck.preview.next')}</span>
                        <ChevronRight aria-hidden="true" className="size-4" />
                      </>
                    )}
                  />
                  <Button
                    variant="ghost"
                    size="lg"
                    disabled={forwardNoteBlocked.value}
                    onclick={() => void stepNote(true)}
                    testId="preview-note-next"
                    label={t.value('deck.preview.note.next')}
                    title={t.value('deck.preview.note.next.title')}
                    class="px-2.5 sm:px-4"
                    children={() => (
                      <>
                        <span className="hidden sm:inline">{t.value('deck.preview.note.next')}</span>
                        <SkipForward aria-hidden="true" className="size-4" />
                      </>
                    )}
                  />
                </div>
              </>
            ) : null}
          </>
        )}
      />
    </>
  );
});
export default DeckPreviewView;
