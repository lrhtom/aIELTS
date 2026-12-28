import * as View from '../react/view';
import { onMount } from '../react/view';
import { t, localeStore } from '../i18n';
import { apiClient, ApiClientError } from '../api';
import type { Deck, MediaClass, MediaItem, MediaListParams, MediaState } from '../api';
import Button from '../components/ui/Button';
import Select from '../components/ui/Select';
import Badge from '../components/ui/Badge';
import Skeleton from '../components/ui/Skeleton';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import EmptyState from '../components/ui/EmptyState';
import type { SelectOption } from '../components/ui/options';
import { formatBytes, formatDate } from '../format';
import { timeZoneStore } from '../auth';
import { FileText, Image as ImageIcon, Music, RefreshCw, Search, SearchX } from 'lucide-react';
type ViewProps = {};
const MediaView = View.component<ViewProps>(function MediaView(__input) {
  /**
   * Global media browser: every medium the signed-in user may read across all their decks, on one page.
   *
   * The page owns only presentation and filter state. The readable set, the reference state and cleanup_at are the
   * server's decisions (the listing endpoint computes them from the same definition the media collector reclaims by),
   * so this view never infers a state from the labels it happens to receive.
   */
  const pageSize = 24;
  const stateValues: MediaState[] = ['referenced', 'pending', 'restorable', 'unreferenced'];
  const classValues: MediaClass[] = ['image', 'audio', 'video', 'font', 'script', 'style', 'other'];

  const loading = View.state(true);
  const error = View.state<ApiClientError | Error | null>(null);
  const items = View.state<MediaItem[]>([]);
  const nextCursor = View.state('');
  const loadingMore = View.state(false);
  const moreFailed = View.state(false);

  // Deck candidates for the deck filter: the same visible deck list the rest of the app uses.
  const decks = View.state<Deck[]>([]);

  // Filter state. queryInput runs ahead of appliedQuery while the search debounce is pending, so a request never
  // reflects a half-typed next filter; the select filters apply immediately.
  const deckFilter = View.state('');
  const classFilter = View.state('');
  const stateFilter = View.state('');
  const queryInput = View.state('');
  const appliedQuery = View.state('');
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  // Every list load gets a generation: filter changes and paging can overlap, and a response that lands after a newer
  // load started must not overwrite the newer list.
  let generation = 0;

  const deckOptions = View.computed<SelectOption[]>(() => [
    { value: '', label: t.value('media.browser.filter.all_decks') },
    ...decks.value.map((deck) => ({ value: deck.id, label: deck.name })),
  ]);
  const classOptions = View.computed<SelectOption[]>(() => [
    { value: '', label: t.value('media.browser.filter.all_classes') },
    ...classValues.map((value) => ({ value, label: t.value(`media.browser.class.${value}`) })),
  ]);
  const stateOptions = View.computed<SelectOption[]>(() => [
    { value: '', label: t.value('media.browser.filter.all_states') },
    ...stateValues.map((value) => ({ value, label: t.value(`media.browser.state.${value}`) })),
  ]);
  const hasFilter = View.computed(
    () =>
      deckFilter.value !== '' ||
      classFilter.value !== '' ||
      stateFilter.value !== '' ||
      appliedQuery.value.trim() !== '',
  );

  /** The request parameters for the filters on screen. */
  function currentParams(): MediaListParams {
    const params: MediaListParams = { limit: pageSize };
    if (deckFilter.value) params.deck = deckFilter.value;
    if (classFilter.value) params.class = classFilter.value as MediaClass;
    if (stateFilter.value) params.state = stateFilter.value as MediaState;
    if (appliedQuery.value.trim()) params.q = appliedQuery.value.trim();
    return params;
  }

  /** Load the first page for the filters on screen, replacing the current list. */
  async function load(): Promise<void> {
    generation += 1;
    const current = generation;
    loading.value = true;
    error.value = null;
    moreFailed.value = false;
    try {
      const page = await apiClient.listMedia(currentParams());
      if (current !== generation) return;
      items.value = page.items;
      nextCursor.value = page.next_cursor;
    } catch (err) {
      if (current !== generation) return;
      error.value = err instanceof Error ? err : new Error(String(err));
      items.value = [];
      nextCursor.value = '';
    } finally {
      if (current === generation) loading.value = false;
    }
  }

  /** Append the next page; a failure keeps the current list and can be retried with the same button. */
  async function loadMore(): Promise<void> {
    if (!nextCursor.value || loading.value || loadingMore.value) return;
    const current = generation;
    loadingMore.value = true;
    moreFailed.value = false;
    try {
      const page = await apiClient.listMedia({ ...currentParams(), cursor: nextCursor.value });
      if (current !== generation) return;
      items.value = [...items.value, ...page.items];
      nextCursor.value = page.next_cursor;
    } catch {
      if (current !== generation) return;
      moreFailed.value = true;
    } finally {
      if (current === generation) loadingMore.value = false;
    }
  }

  /** The deck list only feeds the filter select; failing to load it must not turn the page into an error page. */
  async function loadDecks(): Promise<void> {
    try {
      decks.value = (await apiClient.getDecks()).decks;
    } catch {
      decks.value = [];
    }
  }

  /** Search input: refetch after the debounce, so not every keystroke hits the API. */
  function scheduleSearch(): void {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      appliedQuery.value = queryInput.value;
      void load();
    }, 300);
  }

  /** Select filter changed: apply immediately. */
  function applyFilters(): void {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    appliedQuery.value = queryInput.value;
    void load();
  }

  function resetFilters(): void {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    deckFilter.value = '';
    classFilter.value = '';
    stateFilter.value = '';
    queryInput.value = '';
    appliedQuery.value = '';
    void load();
  }

  const stateBadgeVariant: Record<MediaState, 'success' | 'warning' | 'info' | 'neutral'> = {
    referenced: 'success',
    pending: 'warning',
    restorable: 'info',
    unreferenced: 'neutral',
  };

  function isImage(mime: string): boolean {
    return mime.startsWith('image/');
  }

  function isAudio(mime: string): boolean {
    return mime.startsWith('audio/');
  }

  function isVideo(mime: string): boolean {
    return mime.startsWith('video/');
  }

  /** All deck-scoped names of an item, or the explicit "no visible name" copy. */
  function namesText(item: MediaItem): string {
    return item.names.length > 0 ? item.names.join(', ') : t.value('media.browser.no_names');
  }

  /** The visible decks the medium belongs to, or the explicit "no visible deck" copy. */
  function decksText(item: MediaItem): string {
    return item.decks.length > 0 ? item.decks.map((deck) => deck.name).join(', ') : t.value('media.browser.no_decks');
  }

  /**
   * The cleanup line. Only a pending medium has a cleanup time; an elapsed grace is still pending until a sweep runs,
   * and the page says so instead of pretending the bytes are gone.
   */
  function cleanupText(item: MediaItem): string {
    if (!item.cleanup_at) return t.value('media.browser.cleanup.none');
    const at = new Date(item.cleanup_at);
    if (Number.isNaN(at.getTime())) return item.cleanup_at;
    if (at.getTime() <= Date.now()) return t.value('media.browser.cleanup.overdue');
    return t.value('media.browser.cleanup.pending', { date: formatDate(at, localeStore.value, timeZoneStore.value) });
  }

  onMount(() => {
    void loadDecks();
    void load();
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      generation += 1;
    };
  });
  return () => (
    <Page
      testId="media-page"
      children={() => (
        <>
          <PageHeader
            title={t.value('media.browser.title')}
            description={t.value('media.browser.description')}
            testId="media-title"
          />
          <form
            onSubmit={(event) => event.preventDefault()}
            data-testid="media-filters"
            className="mb-4 flex flex-wrap items-end gap-2"
          >
            <label className="relative flex w-full items-center sm:w-64">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
              />
              <input
                type="search"
                data-testid="media-search"
                aria-label={t.value('media.browser.search_label')}
                placeholder={t.value('media.browser.search_placeholder')}
                onInput={(__event) => {
                  queryInput.value = View.inputValue(__event.currentTarget, queryInput.value);
                  scheduleSearch?.();
                }}
                className="field-input w-full pl-8 text-sm"
                value={queryInput.value ?? ''}
              />
            </label>
            <div className="w-full sm:w-44">
              <Select
                testId="media-filter-deck"
                ariaLabel={t.value('media.browser.filter.deck')}
                options={deckOptions.value}
                onValueChange={applyFilters}
                allowDeselect={false}
                value={deckFilter.value}
                bind_value={(__next) => {
                  deckFilter.value = __next;
                }}
              />
            </div>
            <div className="w-full sm:w-40">
              <Select
                testId="media-filter-class"
                ariaLabel={t.value('media.browser.filter.class')}
                options={classOptions.value}
                onValueChange={applyFilters}
                allowDeselect={false}
                value={classFilter.value}
                bind_value={(__next) => {
                  classFilter.value = __next;
                }}
              />
            </div>
            <div className="w-full sm:w-44">
              <Select
                testId="media-filter-state"
                ariaLabel={t.value('media.browser.filter.state')}
                options={stateOptions.value}
                onValueChange={applyFilters}
                allowDeselect={false}
                value={stateFilter.value}
                bind_value={(__next) => {
                  stateFilter.value = __next;
                }}
              />
            </div>
            {hasFilter.value ? (
              <Button
                variant="ghost"
                size="lg"
                testId="media-filter-reset"
                onclick={resetFilters}
                children={() => <>{t.value('media.browser.filter.reset')}</>}
              />
            ) : null}
          </form>
          {loading.value ? (
            <Skeleton
              testId="media-loading"
              label={t.value('media.browser.loading')}
              variant="cards"
              count={6}
              columns={3}
            />
          ) : (
            <>
              {error.value ? (
                <div data-testid="media-failed" className="space-y-3 py-16 text-center">
                  <p className="text-sm font-medium text-foreground">{t.value('media.browser.failed')}</p>
                  <Button
                    testId="media-retry"
                    variant="outline"
                    size="lg"
                    onclick={() => void load()}
                    children={() => (
                      <>
                        <RefreshCw aria-hidden="true" className="size-4" />
                        <span>{t.value('media.browser.retry')}</span>
                      </>
                    )}
                  />
                </div>
              ) : (
                <>
                  {items.value.length === 0 ? (
                    <EmptyState
                      testId="media-empty"
                      icon={hasFilter.value ? SearchX : ImageIcon}
                      text={hasFilter.value ? t.value('media.browser.empty_filter') : t.value('media.browser.empty')}
                    />
                  ) : (
                    <>
                      <ul data-testid="media-grid" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {View.items(items.value).map((item, __index) => (
                          <View.Fragment key={View.keyFor(item.sha256)}>
                            {
                              <li
                                data-testid="media-item"
                                data-sha={item.sha256}
                                className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card"
                              >
                                <div className="flex h-36 items-center justify-center bg-muted/40">
                                  {isImage(item.mime) ? (
                                    <>
                                      {' '}
                                      <img
                                        src={item.url}
                                        alt=""
                                        loading="lazy"
                                        data-testid="media-thumbnail"
                                        className="h-full w-full object-contain"
                                      />
                                    </>
                                  ) : (
                                    <>
                                      {isAudio(item.mime) ? (
                                        <>
                                          {' '}
                                          <div className="flex w-full flex-col items-center gap-1.5 px-3">
                                            <Music aria-hidden="true" className="size-6 text-muted-foreground/50" />
                                            <audio
                                              controls={true}
                                              preload="metadata"
                                              src={item.url}
                                              aria-label={t.value('media.browser.preview.audio')}
                                              data-testid="media-audio"
                                              className="w-full"
                                            />
                                          </div>
                                        </>
                                      ) : (
                                        <>
                                          {isVideo(item.mime) ? (
                                            <>
                                              {' '}
                                              <video
                                                controls={true}
                                                preload="metadata"
                                                playsInline={true}
                                                src={item.url}
                                                aria-label={t.value('media.browser.preview.video')}
                                                data-testid="media-video"
                                                className="h-full w-full object-contain"
                                              />
                                            </>
                                          ) : (
                                            <div className="flex flex-col items-center gap-2 px-4 text-center">
                                              <FileText
                                                aria-hidden="true"
                                                className="size-8 text-muted-foreground/50"
                                              />
                                              <a
                                                href={item.url}
                                                download={true}
                                                data-testid="media-download"
                                                className="text-xs font-medium text-foreground underline underline-offset-2"
                                              >
                                                {t.value('media.browser.download')}
                                              </a>
                                            </div>
                                          )}
                                        </>
                                      )}
                                    </>
                                  )}
                                </div>
                                <div className="flex flex-1 flex-col gap-1.5 p-4">
                                  <div className="flex items-start justify-between gap-2">
                                    <p
                                      data-testid="media-names"
                                      className="min-w-0 break-all text-sm font-medium text-foreground"
                                    >
                                      {namesText(item)}
                                    </p>
                                    <Badge
                                      variant={stateBadgeVariant[item.state]}
                                      testId="media-state"
                                      children={() => t.value(`media.browser.state.${item.state}`)}
                                    />
                                  </div>
                                  <p data-testid="media-meta" className="text-xs text-muted-foreground">
                                    {item.mime}
                                    {' · '}
                                    {formatBytes(item.bytes, localeStore.value)}
                                  </p>
                                  <p data-testid="media-created" className="text-xs text-muted-foreground">
                                    {t.value('media.browser.created', {
                                      date: formatDate(item.created_at, localeStore.value, timeZoneStore.value),
                                    })}
                                  </p>
                                  <p data-testid="media-decks" className="text-xs text-muted-foreground">
                                    {t.value('media.browser.decks')}
                                    {': '}
                                    {decksText(item)}
                                  </p>
                                  <p data-testid="media-cleanup" className="text-xs text-muted-foreground">
                                    {cleanupText(item)}
                                  </p>
                                </div>
                              </li>
                            }
                          </View.Fragment>
                        ))}
                      </ul>
                      {nextCursor.value ? (
                        <div className="mt-6 flex flex-col items-center gap-2">
                          <Button
                            testId="media-load-more"
                            variant="outline"
                            size="lg"
                            loading={loadingMore.value}
                            onclick={() => void loadMore()}
                            children={() => <>{t.value('media.browser.load_more')}</>}
                          />
                          {moreFailed.value ? (
                            <p data-testid="media-load-more-failed" className="text-xs text-destructive-foreground">
                              {t.value('media.browser.load_more_failed')}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    />
  );
});
export default MediaView;
