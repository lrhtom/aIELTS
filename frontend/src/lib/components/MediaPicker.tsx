import * as View from '../react/view';

/**
 * MediaPicker is the editor's "insert from library" dialog: it pages the readable media set and hands one item back to
 * the caller, which registers its deck-scoped name and inserts the markup at the field's saved caret.
 *
 * The list and its filters are the media library endpoint's own contract (the same one the global browser uses): the
 * picker only builds the query, pages by cursor and renders thumbnails. Every request goes through the session cookie,
 * so a thumbnail is loaded from the same-origin `/media/<sha256>` route; nothing here renders stored HTML.
 *
 * The dialog is the site's shared Dialog (Radix UI): focus trapping, Escape/overlay closing and the dialog ARIA wiring are
 * the library's job. Opening it moves focus out of the editing frame, which is exactly what the frame's saved caret is
 * for: the frame keeps the last selection, so the insert command still lands where the author was writing.
 */
import { untrack } from '../react/view';
import { t, localeStore } from '../i18n';
import { apiClient } from '../api';
import type { MediaItem, MediaPickerClass, MediaPickerFilters } from '../api';
import { formatBytes } from '../format';
import Dialog from './ui/Dialog';
import Button from './ui/Button';
import Select from './ui/Select';
import Skeleton from './ui/Skeleton';
import EmptyState from './ui/EmptyState';
import { FileText, Image, Images, Music, Video } from 'lucide-react';

interface Props {
  open?: boolean;
  /**
   * Public id of the deck being edited. It scopes the "this deck" filter and is never required: without it the picker
   * shows the whole readable set.
   */
  deckId?: string;
  /** Called with the chosen item; the caller registers the name and inserts the markup. Rejecting keeps the dialog open. */
  onchoose: (item: MediaItem) => Promise<void>;
  testId?: string;
}

/** The class filter; `all` sends no class at all. */
type ClassFilter = 'all' | MediaPickerClass;

/** The deck filter: the whole readable set, or the deck being edited. */
type DeckScope = 'all' | 'deck';
type ViewProps = Props;
const MediaPicker = View.component<ViewProps>(function MediaPicker(__input) {
  const open = View.prop(__input, 'open', () => false);
  const deckId = View.prop(__input, 'deckId', () => '' as const);
  const onchoose = View.prop(__input, 'onchoose');
  const testId = View.prop(__input, 'testId', () => 'media-picker' as const);

  /** Search debounce: a request per keystroke would make paging jump under the author's hands. */
  const SEARCH_DEBOUNCE_MS = 300;

  const classOptions: Array<{ value: ClassFilter; label: string }> = [
    { value: 'all', label: 'media.picker.class.all' },
    { value: 'image', label: 'media.picker.class.image' },
    { value: 'audio', label: 'media.picker.class.audio' },
    { value: 'video', label: 'media.picker.class.video' },
    { value: 'font', label: 'media.picker.class.font' },
    { value: 'script', label: 'media.picker.class.script' },
    { value: 'style', label: 'media.picker.class.style' },
    { value: 'other', label: 'media.picker.class.other' },
  ];

  const deckOptions: Array<{ value: DeckScope; label: string }> = [
    { value: 'all', label: 'media.picker.scope.all' },
    { value: 'deck', label: 'media.picker.scope.deck' },
  ];

  const items = View.state<MediaItem[]>([]);
  const nextCursor = View.state('');
  const search = View.state('');
  const classFilter = View.state<ClassFilter>('all');
  const deckScope = View.state<DeckScope>('all');

  /** First page is in flight: the list area shows the loading state instead of stale items. */
  const loading = View.state(false);

  /** A later page is in flight: the list stays and only the "load more" button spins. */
  const loadingMore = View.state(false);

  /** The first page failed; the list area offers a retry. */
  const failed = View.state(false);

  /** A later page failed; the existing items stay and the footer offers a retry. */
  const moreFailed = View.state(false);

  /** The sha of the item being registered, so a slow request blocks a second click without freezing the list. */
  const choosingSha = View.state('');

  /** Only the latest query's response may land; every new query bumps this. */
  let generation = 0;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  /** The request filters for the current controls; absent values are omitted so the server applies its default. */
  function currentFilters(): MediaPickerFilters {
    const filters: MediaPickerFilters = {};
    if (deckScope.value === 'deck' && deckId.value) filters.deck = deckId.value;
    if (classFilter.value !== 'all') filters.class = classFilter.value;
    const q = search.value.trim();
    if (q) filters.q = q;
    return filters;
  }

  /** Replaces the list with the first page for the current filters. */
  async function loadFirstPage(): Promise<void> {
    const request = ++generation;
    loading.value = true;
    failed.value = false;
    moreFailed.value = false;
    try {
      const page = await apiClient.listMediaForPicker('', currentFilters());
      if (request !== generation) return;
      items.value = page.items;
      nextCursor.value = page.next_cursor;
    } catch {
      if (request !== generation) return;
      items.value = [];
      nextCursor.value = '';
      failed.value = true;
    } finally {
      if (request === generation) loading.value = false;
    }
  }

  /** Appends the next page; a failure leaves the current items in place and offers a retry. */
  async function loadMore(): Promise<void> {
    if (!nextCursor.value || loading.value || loadingMore.value) return;
    const request = generation;
    loadingMore.value = true;
    moreFailed.value = false;
    try {
      const page = await apiClient.listMediaForPicker(nextCursor.value, currentFilters());
      if (request !== generation) return;
      items.value = [...items.value, ...page.items];
      nextCursor.value = page.next_cursor;
    } catch {
      if (request === generation) moreFailed.value = true;
    } finally {
      if (request === generation) loadingMore.value = false;
    }
  }

  function onSearchInput(event: React.SyntheticEvent): void {
    search.value = (event.currentTarget as HTMLInputElement).value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      void loadFirstPage();
    }, SEARCH_DEBOUNCE_MS);
  }

  function onClassChange(value: string): void {
    classFilter.value = value as ClassFilter;
    void loadFirstPage();
  }

  function onDeckScopeChange(value: string): void {
    deckScope.value = value as DeckScope;
    void loadFirstPage();
  }

  /** Hands the item to the caller; a rejection keeps the dialog open so the author can choose again. */
  async function choose(item: MediaItem): Promise<void> {
    if (choosingSha.value !== '') return;
    choosingSha.value = item.sha256;
    try {
      await onchoose.value(item);
    } catch {
      // The caller shows the failure; the dialog stays open so another item can be chosen.
    } finally {
      choosingSha.value = '';
    }
  }

  /** A thumbnail is only fetched from the same-origin media route the API builds; anything else shows a class icon. */
  function thumbnailURL(item: MediaItem): string {
    return /^\/media\/[0-9a-f]{64}$/.test(item.url) ? item.url : '';
  }

  function isImage(item: MediaItem): boolean {
    return item.mime.startsWith('image/');
  }

  function isAudio(item: MediaItem): boolean {
    return item.mime.startsWith('audio/');
  }

  function isVideo(item: MediaItem): boolean {
    return item.mime.startsWith('video/');
  }

  const hasFilter = View.computed(
    () =>
      search.value.trim() !== '' || classFilter.value !== 'all' || (deckScope.value === 'deck' && deckId.value !== ''),
  );

  // Opening resets the controls and loads the first page; closing abandons any in-flight query.
  View.watch(() => {
    if (!open.value) {
      generation += 1;
      return;
    }
    untrack(() => {
      search.value = '';
      classFilter.value = 'all';
      deckScope.value = 'all';
      items.value = [];
      nextCursor.value = '';
      void loadFirstPage();
    });
    return () => {
      if (searchTimer) {
        clearTimeout(searchTimer);
        searchTimer = null;
      }
    };
  });
  return () => (
    <Dialog
      title={t.value('media.heading')}
      testId={testId.value}
      size="lg"
      class="max-w-2xl"
      open={open.value}
      bind_open={(__next) => {
        open.value = __next;
      }}
      children={() => (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="search"
              data-testid={[testId.value, '-search'].join('')}
              aria-label={t.value('media.picker.search')}
              placeholder={t.value('media.picker.search')}
              spellCheck="false"
              value={search.value}
              onInput={onSearchInput}
              className="field-input block w-full text-sm sm:flex-1"
            />
            <div className="flex gap-2">
              <Select
                size="sm"
                testId={[testId.value, '-class'].join('')}
                ariaLabel={t.value('media.picker.class.label')}
                value={classFilter.value}
                onValueChange={onClassChange}
                options={classOptions.map((option) => ({ value: option.value, label: t.value(option.label) }))}
                class="w-36"
              />
              {deckId.value ? (
                <Select
                  size="sm"
                  testId={[testId.value, '-deck-scope'].join('')}
                  ariaLabel={t.value('media.picker.scope.label')}
                  value={deckScope.value}
                  onValueChange={onDeckScopeChange}
                  options={deckOptions.map((option) => ({ value: option.value, label: t.value(option.label) }))}
                  class="w-36"
                />
              ) : null}
            </div>
          </div>
          {loading.value ? (
            <Skeleton
              testId={[testId.value, '-loading'].join('')}
              label={t.value('media.loading')}
              variant="cards"
              count={6}
              columns={3}
            />
          ) : (
            <>
              {failed.value ? (
                <div
                  data-testid={[testId.value, '-error'].join('')}
                  className="rounded-lg border border-dashed border-border py-12 text-center"
                >
                  <p className="text-sm text-muted-foreground">{t.value('media.failed')}</p>
                  <div className="mt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      testId={[testId.value, '-retry'].join('')}
                      onclick={() => void loadFirstPage()}
                      children={() => <>{t.value('media.retry')}</>}
                    />
                  </div>
                </div>
              ) : (
                <>
                  {items.value.length === 0 ? (
                    <EmptyState
                      icon={Images}
                      testId={[testId.value, '-empty'].join('')}
                      text={hasFilter.value ? t.value('media.picker.no_results') : t.value('media.empty')}
                    />
                  ) : (
                    <>
                      <ul
                        data-testid={[testId.value, '-items'].join('')}
                        className="grid max-h-[55vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3 md:grid-cols-4"
                      >
                        {View.items(items.value).map((item, __index) => (
                          <View.Fragment key={View.keyFor(item.sha256)}>
                            {(() => {
                              const thumb = thumbnailURL(item);
                              return (
                                <li>
                                  <button
                                    type="button"
                                    data-testid={[testId.value, '-item-', item.sha256].join('')}
                                    aria-label={t.value('media.picker.insert', { name: item.sha256 })}
                                    disabled={choosingSha.value !== ''}
                                    onClick={() => void choose(item)}
                                    className="group w-full cursor-pointer overflow-hidden rounded-lg border border-border bg-card text-left transition-colors hover:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
                                  >
                                    <span className="flex h-20 items-center justify-center overflow-hidden bg-muted">
                                      {isImage(item) && thumb ? (
                                        <img
                                          src={thumb}
                                          alt=""
                                          loading="lazy"
                                          data-testid={[testId.value, '-thumb-', item.sha256].join('')}
                                          className="size-full object-cover"
                                        />
                                      ) : (
                                        <>
                                          {isAudio(item) ? (
                                            <Music aria-hidden="true" className="size-7 text-muted-foreground" />
                                          ) : (
                                            <>
                                              {isVideo(item) ? (
                                                <Video aria-hidden="true" className="size-7 text-muted-foreground" />
                                              ) : (
                                                <>
                                                  {isImage(item) ? (
                                                    <Image
                                                      aria-hidden="true"
                                                      className="size-7 text-muted-foreground"
                                                    />
                                                  ) : (
                                                    <FileText
                                                      aria-hidden="true"
                                                      className="size-7 text-muted-foreground"
                                                    />
                                                  )}
                                                </>
                                              )}
                                            </>
                                          )}
                                        </>
                                      )}
                                    </span>
                                    <span className="block px-2 py-1.5">
                                      <span className="block truncate text-xs font-medium text-foreground">
                                        {item.mime}
                                      </span>
                                      <span className="block text-xs text-muted-foreground">
                                        {formatBytes(item.bytes, localeStore.value)}
                                      </span>
                                    </span>
                                  </button>
                                </li>
                              );
                            })()}
                          </View.Fragment>
                        ))}
                      </ul>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          {moreFailed.value ? (
                            <p
                              role="alert"
                              data-testid={[testId.value, '-more-error'].join('')}
                              className="text-sm text-destructive-foreground"
                            >
                              {t.value('media.picker.more_failed')}
                            </p>
                          ) : null}
                        </div>
                        {nextCursor.value ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            testId={[testId.value, '-next'].join('')}
                            loading={loadingMore.value}
                            onclick={() => void loadMore()}
                            children={() => <>{t.value('media.next')}</>}
                          />
                        ) : null}
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              testId={[testId.value, '-close'].join('')}
              onclick={() => (open.value = false)}
              children={() => <>{t.value('media.picker.close')}</>}
            />
          </div>
        </div>
      )}
    />
  );
});
export default MediaPicker;
