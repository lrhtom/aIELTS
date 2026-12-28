import * as View from '../react/view';
import { onMount, onDestroy } from '../react/view';
import { get } from '../react/store';
import { navigate, replaceAddress, routeStore } from '../router';
import { withReturn } from '../return-to';
import { t } from '../i18n';
import { fieldText, formatIsoDay, htmlToText } from '../format';
import { timeZoneStore } from '../auth';
import { apiClient, ApiClientError } from '../api';
import type { Deck, DeckQueueCount, DeckTag, Note, BulkNotesResponse } from '../api';
import DeckSharingView from './DeckSharingView';
import DeckSettingsView from './DeckSettingsView';
import Dialog from '../components/ui/Dialog';
import Checkbox from '../components/ui/Checkbox';
import Skeleton from '../components/ui/Skeleton';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import SelectionBar from '../components/ui/SelectionBar';
import { listClasses, menuClasses, selectionBarButton } from '../components/ui/variants';
import { toast } from '../components/ui/toast';
import InlineEdit from '../components/InlineEdit';
import ColumnResizeHandle from '../components/ui/ColumnResizeHandle';
import PackageExportOptions from '../components/PackageExportOptions';
import { DropdownMenu } from '../react/primitives';
import {
  ChevronLeft,
  ChevronRight,
  CirclePause,
  CirclePlay,
  Copy,
  Download,
  Eye,
  FileText,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import EmptyState from '../components/ui/EmptyState';

interface Props {
  /** Test injection: when provided, nothing is fetched on mount (same convention as HomeView and other views). */
  initialDeck?: Deck | null;
  initialNotes?: Note[];
  initialTotal?: number;
  initialLoading?: boolean;
}

/** The list's fixed-width columns, which the header dividers resize; the content column takes the rest. */
type ResizableColumn = 'ref' | 'tags' | 'created';
type ViewProps = Props;
const DeckDetailView = View.component<ViewProps>(function DeckDetailView(__input) {
  const initialDeck = View.prop(__input, 'initialDeck', () => null);
  const initialNotes = View.prop(__input, 'initialNotes', () => []);
  const initialTotal = View.prop(__input, 'initialTotal', () => 0);
  const initialLoading = View.prop(__input, 'initialLoading', () => true);

  // State variables (React 5 runes)
  const loading = View.state(initialLoading.value);
  const error = View.state<ApiClientError | Error | null>(null);

  const deck = View.state<Deck | null>(initialDeck.value);

  const notes = View.state<Note[]>(initialNotes.value);

  const total = View.state(initialTotal.value);

  // The caller's progress through this deck; null until loaded or when the request fails, in which case the header omits it.
  const progress = View.state<DeckQueueCount | null>(null);

  // Note type id → its field ids in order, for the row summaries; empty until loaded.
  const fieldOrder = View.state<Record<string, string[]>>({});
  const columnLimits: Record<ResizableColumn, { default: number; min: number; max: number }> = {
    ref: { default: 144, min: 64, max: 480 },
    tags: { default: 144, min: 64, max: 480 },
    created: { default: 104, min: 88, max: 240 },
  };

  // One width set per browser, shared by every deck: the widths follow the reader's screen, not the deck.
  const COLUMN_STORAGE_KEY = 'engram-notes-columns';

  function defaultColumnWidths(): Record<ResizableColumn, number> {
    return { ref: columnLimits.ref.default, tags: columnLimits.tags.default, created: columnLimits.created.default };
  }

  /** The stored widths, each clamped to its limits; a missing or unreadable entry keeps the default. */
  function readColumnWidths(): Record<ResizableColumn, number> {
    const widths = defaultColumnWidths();
    try {
      const stored: unknown = JSON.parse(window.localStorage.getItem(COLUMN_STORAGE_KEY) ?? '{}');
      if (typeof stored !== 'object' || stored === null) return widths;
      for (const key of Object.keys(widths) as ResizableColumn[]) {
        const value = (stored as Record<string, unknown>)[key];
        if (typeof value === 'number' && Number.isFinite(value)) {
          widths[key] = Math.min(columnLimits[key].max, Math.max(columnLimits[key].min, Math.round(value)));
        }
      }
    } catch {
      // Storage unavailable or corrupt: the defaults apply.
    }
    return widths;
  }

  function saveColumnWidths(): void {
    try {
      window.localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(columnWidths.value));
    } catch {
      // Storage unavailable: the widths last for this page only.
    }
  }

  function resetColumnWidth(key: ResizableColumn): void {
    columnWidths.value[key] = columnLimits[key].default;
    saveColumnWidths();
  }

  const columnWidths = View.state<Record<ResizableColumn, number>>(defaultColumnWidths());

  // The external reference column appears only when a note on this page has one; most decks never set it.
  const showRefColumn = View.computed(() => notes.value.some((note) => note.external_ref));
  const page = View.state(1);
  const activeTab = View.state<'cards' | 'sharing' | 'settings'>('cards');

  // Opened tabs stay mounted and only toggle visibility: switching back and forth does not refetch, so the loading placeholder does not flash every time.
  const visitedTabs = View.state<Record<string, boolean>>({ cards: true });

  // Per-row delete state
  // The note pending delete confirmation: the confirmation lives in a dialog rather than inserting text into the row (inserting would make the row taller and squeeze the text into wrapping).
  const noteToDelete = View.state<Note | null>(null);
  const deletingNoteId = View.state<string | null>(null);
  const deleteError = View.state('');

  // Deck deletion state: the entry point is owner-only, and a successful delete leaves the page.
  const confirmDeleteOpen = View.state(false);
  const deletingDeck = View.state(false);
  const deleteDeckError = View.state(false);

  // Export dialog state
  const showExportModal = View.state(false);
  const exporting = View.state(false);
  const exportError = View.state(false);
  const includeMedia = View.state(true);
  const includeProgress = View.state(false);
  const includeReviews = View.state(false);
  const includeWeights = View.state(false);
  const includeEngramMeta = View.state(true);

  const perPage = 50;

  // Filter criteria: input takes effect immediately (there is no "apply" button), text input is debounced 300ms.
  // Deleted cards no longer offer a filter entry (the list only presents non-deleted content).
  // The filters and the page number live in the address as well (q, tag, page), so a reload, the
  // browser's back button and the card editor's return link all come back to the same list. They are read
  // once on mount; afterwards the page writes them back after every load.
  const initialQuery = get(routeStore).query;
  const initialPage = Math.max(1, Number.parseInt(initialQuery.page ?? '', 10) || 1);
  const queryInput = View.state(initialQuery.q ?? '');
  const tagInput = View.state(initialQuery.tag ?? '');

  // The filters of the list on screen. The inputs can run ahead of it while the debounce is pending, and an
  // address must describe the list the user sees, not the half-typed next one.
  const appliedFilters = View.state({ q: '', tag: '' });
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  // Every list load gets a generation. Filter typing, paging and the post-bulk reload can overlap, so a
  // response that lands after a newer load has started is dropped instead of overwriting that newer list.
  let listGeneration = 0;

  // Study by tag: tags are only selectable within this deck (a same-named tag in another deck is not the same category); multiple selections take the union.
  const tagReviewOpen = View.state(false);
  const tagReviewLoading = View.state(false);
  const tagReviewError = View.state(false);
  const deckTags = View.state<DeckTag[]>([]);
  const tagReviewChecked = View.state<string[]>([]);

  // The review page takes its queue from the deck / tag params in the address; joining in tag list order means the same set of checkboxes always produces the same address.
  const tagReviewHref = View.computed(() => {
    const params = new URLSearchParams();
    params.append('deck', deckId.value);
    for (const item of deckTags.value) {
      if (tagReviewChecked.value.includes(item.tag)) params.append('tag', item.tag);
    }
    return params.has('tag') ? `/review?${params.toString()}` : '';
  });

  // Refetched on every open: the note's tags may just have been bulk-edited on this page.
  async function openTagReview(): Promise<void> {
    tagReviewOpen.value = true;
    tagReviewLoading.value = true;
    tagReviewError.value = false;
    tagReviewChecked.value = [];
    try {
      const res = await apiClient.getDeckTags(deckId.value);
      deckTags.value = res.tags;
    } catch {
      deckTags.value = [];
      tagReviewError.value = true;
    } finally {
      tagReviewLoading.value = false;
    }
  }

  // Bulk actions
  const selectedIds = View.state<string[]>([]);
  const bulkTagInput = View.state('');

  // The in-flight bulk action: only its button spins, the other buttons are disabled along with it.
  const bulkPending = View.state<'delete' | 'add_tags' | 'remove_tags' | 'set_tags' | null>(null);
  const bulkBusy = View.computed(() => bulkPending.value !== null);
  const bulkError = View.state('');
  const confirmingBulkDelete = View.state(false);
  const bulkTagsOpen = View.state(false);

  const deckId = View.computed(() => routeStore.value.params.id || '');

  // This list's address, filters and page included: mirrored into the address bar, and handed to the card
  // editor as its return path.
  const listAddress = View.computed(() => {
    const params = new URLSearchParams();
    if (appliedFilters.value.q) params.set('q', appliedFilters.value.q);
    if (appliedFilters.value.tag) params.set('tag', appliedFilters.value.tag);
    if (page.value > 1) params.set('page', String(page.value));
    const search = params.toString();
    return `${routeStore.value.path}${search ? `?${search}` : ''}`;
  });
  const createHref = View.computed(() =>
    withReturn(`/decks/${encodeURIComponent(deckId.value)}/notes/new`, listAddress.value),
  );

  /** The editor link of one card, returning to this list as it is now. */
  function editHref(noteId: string): string {
    return withReturn(
      `/decks/${encodeURIComponent(deckId.value)}/notes/${encodeURIComponent(noteId)}/edit`,
      listAddress.value,
    );
  }
  const totalPages = View.computed(() => Math.max(1, Math.ceil(total.value / perPage)));
  const hasFilter = View.computed(() => Boolean(queryInput.value.trim() || tagInput.value.trim()));
  const allSelected = View.computed(
    () => notes.value.length > 0 && notes.value.every((n) => selectedIds.value.includes(n.id)),
  );

  // The content-editing entries are shown according to the role the server returns: a reader can view, review, pause and configure study settings,
  // but cannot create/edit/delete cards or run bulk tag actions (the server rejects those writes anyway).
  // While deck is not loaded yet (role unknown) it renders as editable first, avoiding a needless gap in the page title area.
  const canEditContent = View.computed(() => deck.value?.role !== 'reader');

  // Only the owner can change the name and description (the same criterion on the server); other members only see the text.
  const isOwner = View.computed(() => deck.value?.role === 'owner');
  const descriptionValue = View.computed(() => deck.value?.description ?? '');

  /**
   * Save of the header's in-place edit: name and description go through the same endpoint, and the unchanged one is submitted along with its current value.
   * An empty name is stopped on the frontend first; 400 means an invalid name/description, 403/404 means no permission to modify. The deck name in the sidebar is synced by the change notification from the API layer (AppShell).
   */
  async function saveDeckInfo(patch: { name?: string; description?: string }): Promise<boolean> {
    if (!deck.value) return false;
    const name = (patch.name ?? deck.value.name).trim();
    const description = (patch.description ?? deck.value.description).trim();
    if (!name) {
      toast.error(t.value('deck.settings.info_error_invalid'));
      return false;
    }
    try {
      const updated = await apiClient.updateDeck(deckId.value, { name, description });
      deck.value = {
        ...deck.value,
        name: updated.name,
        description: updated.description,
        description_text: updated.description_text,
      };
      toast.success(t.value('deck.settings.info_saved'));
      return true;
    } catch (err) {
      const key =
        err instanceof ApiClientError && err.status === 400
          ? 'deck.settings.info_error_invalid'
          : err instanceof ApiClientError && (err.isForbidden || err.isNotFound)
            ? 'deck.settings.error.forbidden'
            : 'deck.settings.info_error_failed';
      toast.error(t.value(key));
      return false;
    }
  }

  /**
   * Delete this deck after the confirmation dialog: on success the deck no longer exists, so the page cannot stay —
   * navigate to the deck list. A failure keeps the dialog open with its error line, because closing it would look like success.
   */
  async function deleteDeck(): Promise<void> {
    if (!deck.value || deletingDeck.value) return;
    deletingDeck.value = true;
    deleteDeckError.value = false;
    try {
      await apiClient.deleteDeck(deckId.value);
      confirmDeleteOpen.value = false;
      navigate('/decks');
    } catch {
      deleteDeckError.value = true;
    } finally {
      deletingDeck.value = false;
    }
  }

  /**
   * Load the deck's card data and the deck metadata
   */
  async function loadData(targetPage = 1): Promise<void> {
    if (!deckId.value) return;
    const generation = ++listGeneration;
    loading.value = true;
    error.value = null;
    page.value = targetPage;
    selectedIds.value = [];
    confirmingBulkDelete.value = false;

    const filters = { q: queryInput.value.trim(), tag: tagInput.value.trim() };

    try {
      if (!deck.value) {
        try {
          deck.value = await apiClient.getDeck(deckId.value);
        } catch {}
        if (generation !== listGeneration) return;
      }

      const res = await apiClient.getDeckNotes(deckId.value, {
        page: targetPage,
        per_page: perPage,
        q: filters.q || undefined,
        tag: filters.tag || undefined,
      });
      if (generation !== listGeneration) return;

      notes.value = res.notes;
      total.value = res.total;
      page.value = res.page;
      appliedFilters.value = filters;
      replaceAddress(listAddress.value);
    } catch (err) {
      if (generation !== listGeneration) return;
      error.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      if (generation === listGeneration) loading.value = false;
    }
  }

  /**
   * Load this deck's study progress. The counts endpoint answers for every visible deck at once, so this picks out the current one.
   * The numbers are supplementary: a failure leaves the header without them instead of failing the page.
   */
  async function loadProgress(): Promise<void> {
    if (!deckId.value) return;
    try {
      const res = await apiClient.getDeckQueueCounts();
      progress.value = res.decks.find((item) => item.deck_id === deckId.value) ?? null;
    } catch {
      progress.value = null;
    }
  }

  const pausing = View.state(false);

  /**
   * Pause or resume this deck for the caller only. Any member may do it, so the button is not limited to the owner.
   * The progress numbers do not change, so only the deck itself is updated from the response.
   */
  async function togglePaused(): Promise<void> {
    if (!deck.value || pausing.value) return;
    const current = deck.value;
    pausing.value = true;
    try {
      const res = await apiClient.setDeckPaused(current.id, !current.paused);
      deck.value = { ...current, paused: res.paused };
      toast.success(t.value(res.paused ? 'decks.pause.done' : 'decks.resume.done', { name: current.name }));
    } catch {
      toast.error(t.value('decks.pause.failed'));
    } finally {
      pausing.value = false;
    }
  }

  /** Text input: refetch after the debounce, so not every keystroke hits the API. */
  function scheduleFilterReload(): void {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => loadData(1), 300);
  }

  function handleFilterReset(): void {
    if (debounceTimer) clearTimeout(debounceTimer);
    queryInput.value = '';
    tagInput.value = '';
    loadData(1);
  }

  function handlePrevPage(): void {
    if (page.value > 1) {
      loadData(page.value - 1);
    }
  }

  function handleNextPage(): void {
    if (page.value < totalPages.value) {
      loadData(page.value + 1);
    }
  }

  function isSelected(id: string): boolean {
    return selectedIds.value.includes(id);
  }

  function toggleSelect(id: string): void {
    selectedIds.value = isSelected(id) ? selectedIds.value.filter((x) => x !== id) : [...selectedIds.value, id];
  }

  function toggleSelectAll(): void {
    selectedIds.value = allSelected.value ? [] : notes.value.map((n) => n.id);
  }

  function parseTags(raw: string): string[] {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s !== '');
  }

  function summarizeBulk(res: BulkNotesResponse): { affected: number; notFound: number; insufficientRole: number } {
    let notFound = 0;
    let insufficientRole = 0;
    for (const item of res.skipped) {
      if (item.code === 'not_found') notFound += 1;
      else if (item.code === 'insufficient_role') insufficientRole += 1;
    }
    return { affected: res.affected, notFound, insufficientRole };
  }

  async function runBulk(action: 'delete' | 'add_tags' | 'remove_tags' | 'set_tags'): Promise<void> {
    if (bulkBusy.value || selectedIds.value.length === 0) return;
    const tags = action === 'delete' ? [] : parseTags(bulkTagInput.value);
    if (action !== 'delete' && tags.length === 0) {
      bulkError.value = 'notes.bulk_failed';
      return;
    }
    bulkPending.value = action;
    bulkError.value = '';
    try {
      const res = await apiClient.bulkNotes({ action, note_ids: selectedIds.value, tags, dry_run: false });
      announceBulkResult(summarizeBulk(res));
      bulkTagInput.value = '';
      // The dialog closes only once the request completes: the confirm button spins while in flight, and on failure the error stays in the dialog.
      bulkTagsOpen.value = false;
      confirmingBulkDelete.value = false;
      if (action === 'delete') selectedIds.value = [];
      await loadData(1);
      if (action === 'delete') void loadProgress();
    } catch (err) {
      bulkError.value = err instanceof ApiClientError && err.isForbidden ? 'error.forbidden' : 'notes.bulk_failed';
    } finally {
      bulkPending.value = null;
    }
  }

  // Bulk results are reported with a toast: one line for how many were processed, one line per skip reason.
  function announceBulkResult(result: { affected: number; notFound: number; insufficientRole: number }): void {
    const details = [
      result.notFound > 0 ? t.value('notes.bulk_skipped_not_found', { count: result.notFound }) : '',
      result.insufficientRole > 0 ? t.value('notes.bulk_skipped_forbidden', { count: result.insufficientRole }) : '',
    ].filter(Boolean);
    toast.success(
      t.value('notes.bulk_result', { affected: result.affected, skipped: result.notFound + result.insufficientRole }),
      {
        description: details.join('；') || undefined,
      },
    );
  }

  // Pause only affects yourself: the toggle in the list changes the caller's own pause state for all cards under this note.
  const suspendingNoteId = View.state<string | null>(null);

  async function toggleSuspended(note: Note): Promise<void> {
    suspendingNoteId.value = note.id;
    try {
      const res = await apiClient.setNoteSuspended(note.id, !note.suspended);
      notes.value = notes.value.map((item) => (item.id === note.id ? { ...item, suspended: res.suspended } : item));
      void loadProgress();
    } catch {
      toast.error(t.value('notes.suspend_failed'));
    } finally {
      suspendingNoteId.value = null;
    }
  }

  async function deleteNote(note: Note): Promise<void> {
    deletingNoteId.value = note.id;
    deleteError.value = '';
    try {
      await apiClient.deleteNote(note.id);
      notes.value = notes.value.filter((item) => item.id !== note.id);
      selectedIds.value = selectedIds.value.filter((id) => id !== note.id);
      total.value = Math.max(0, total.value - 1);
      noteToDelete.value = null;
      void loadProgress();
      toast.success(t.value('notes.delete_success'));
    } catch (err) {
      deleteError.value =
        err instanceof ApiClientError
          ? err.code === 'insufficient_role'
            ? 'error.forbidden'
            : err.code === 'not_found'
              ? 'error.not_found'
              : 'error.unknown'
          : 'error.unknown';
    } finally {
      deletingNoteId.value = null;
    }
  }

  async function exportPackage(): Promise<void> {
    exporting.value = true;
    exportError.value = false;
    try {
      const { blob, filename } = await apiClient.downloadDeckPackage(deckId.value, {
        includeMedia: includeMedia.value,
        includeProgress: includeProgress.value,
        includeReviews: includeReviews.value,
        includeWeights: includeWeights.value,
        includeEngramMeta: includeEngramMeta.value,
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showExportModal.value = false;
    } catch {
      exportError.value = true;
    } finally {
      exporting.value = false;
    }
  }

  async function copyNoteId(note: Note): Promise<void> {
    try {
      await navigator.clipboard.writeText(note.id);
      toast.success(t.value('notes.id_copied'));
    } catch {
      toast.error(t.value('notes.copy_failed'));
    }
  }

  /**
   * The two-line summary of a list row: the first line is the note type's first non-empty field, the second the next
   * distinct one. Field values are HTML, so each is reduced to its text on one line — the full content is on the edit
   * page. Fields are taken in the note type's order; the field map itself is ordered by key, which would put "back"
   * before "front". A note whose type is not loaded falls back to the map's order.
   */
  function noteSummary(note: Note): { primary: string; secondary: string } {
    const flat = (value: unknown) => htmlToText(fieldText(value));
    const order = (note.note_type && fieldOrder.value[note.note_type]) || [];
    const keys = [
      ...order.filter((key) => key in note.fields),
      ...Object.keys(note.fields).filter((key) => !order.includes(key)),
    ];
    const filled = keys.map((key) => flat(note.fields[key])).filter((value) => value !== '');
    const primary = filled[0] ?? '';
    const secondary = filled.find((value) => value !== primary) ?? '';
    return { primary, secondary };
  }

  /**
   * Loads the field order of each of the deck's note types for the row summaries. The order only refines the summary,
   * so a failure leaves the rows on the field map's order instead of failing the page.
   */
  async function loadFieldOrder(): Promise<void> {
    if (!deckId.value) return;
    try {
      const res = await apiClient.listNoteTypes(deckId.value);
      fieldOrder.value = Object.fromEntries(
        (res.note_types ?? []).map((type) => [type.id, type.config.fields.map((field) => field.id)]),
      );
    } catch {
      // Keep the map order.
    }
  }

  onMount(() => {
    if (initialLoading.value) loadData(initialPage);
    void loadProgress();
    void loadFieldOrder();
    columnWidths.value = readColumnWidths();
  });

  onDestroy(() => {
    if (debounceTimer) clearTimeout(debounceTimer);
  });
  return () => {
    const visibleDeck = deck.value;
    return (() => {
      const columnHeader = (key: ResizableColumn, label: string) => (
        <>
          {' '}
          <span className="relative hidden h-full min-w-0 items-center md:flex">
            <ColumnResizeHandle
              width={columnWidths.value[key]}
              min={columnLimits[key].min}
              max={columnLimits[key].max}
              label={t.value('notes.resize_column', { column: label })}
              testId={`notes-resize-${key}`}
              onresize={(width) => (columnWidths.value[key] = width)}
              oncommit={saveColumnWidths}
              onreset={() => resetColumnWidth(key)}
            />
            <span className="truncate">{label}</span>
          </span>
        </>
      );
      return (
        <>
          <Page
            children={() => (
              <>
                <PageHeader
                  title={visibleDeck ? visibleDeck.name : t.value('notes.deck_title', { id: deckId.value })}
                  back={{ href: '/decks', label: t.value('decks.list_title'), testId: 'back-to-decks' }}
                  heading={() => (
                    <>
                      <h1 data-testid="deck-title" className="text-2xl font-semibold tracking-tight text-foreground">
                        {visibleDeck ? (
                          <InlineEdit
                            value={visibleDeck.name}
                            editable={isOwner.value}
                            label={t.value('deck.settings.name')}
                            maxlength={200}
                            testId="deck-name"
                            onSave={(name) => saveDeckInfo({ name })}
                          />
                        ) : (
                          <>{t.value('notes.deck_title', { id: deckId.value })}</>
                        )}
                      </h1>
                      {visibleDeck && (visibleDeck.description || isOwner.value) ? (
                        <div className="mt-1 max-w-3xl text-sm text-muted-foreground">
                          <InlineEdit
                            value={descriptionValue.value}
                            editable={isOwner.value}
                            multiline={true}
                            placeholder={t.value('deck.add_description')}
                            label={t.value('deck.settings.description')}
                            maxlength={2000}
                            testId="deck-description"
                            onSave={(description) => saveDeckInfo({ description })}
                          />
                        </div>
                      ) : null}
                      {visibleDeck?.paused ? (
                        <p
                          data-testid="deck-paused-hint"
                          className="mt-2 flex max-w-3xl items-start gap-2 text-[13px] text-muted-foreground"
                        >
                          <Badge variant="warning" class="shrink-0" children={() => t.value('decks.paused_badge')} />
                          <span>{t.value('deck.paused_hint')}</span>
                        </p>
                      ) : null}
                      {progress.value ? (
                        <p
                          data-testid="deck-progress"
                          title={t.value('decks.progress_hint')}
                          className="mt-2 text-[13px] tabular-nums text-muted-foreground"
                        >
                          {t.value('decks.progress', {
                            studied: progress.value.studied_count,
                            remaining: progress.value.remaining_count,
                          })}
                        </p>
                      ) : null}
                    </>
                  )}
                  actions={() => (
                    <>
                      <Button
                        variant="outline"
                        size="lg"
                        onclick={() => (showExportModal.value = true)}
                        testId="deck-export-open"
                        children={() => (
                          <>
                            <Download aria-hidden="true" className="size-4" />
                            <span>{t.value('package.export.short')}</span>
                          </>
                        )}
                      />
                      <Button
                        variant="outline"
                        size="lg"
                        href={`/decks/${encodeURIComponent(deckId.value)}/preview`}
                        testId="deck-preview-open"
                        label={t.value('deck.preview.open')}
                        children={() => (
                          <>
                            <Eye aria-hidden="true" className="size-4" />
                            <span>{t.value('deck.preview.open')}</span>
                          </>
                        )}
                      />
                      {canEditContent.value ? (
                        <Button
                          variant="outline"
                          size="lg"
                          href={createHref.value}
                          testId="create-note-link"
                          children={() => (
                            <>
                              <Plus aria-hidden="true" className="size-4" />
                              <span>{t.value('notes.create')}</span>
                            </>
                          )}
                        />
                      ) : null}
                      <Button
                        variant="outline"
                        size="lg"
                        onclick={() => void openTagReview()}
                        testId="deck-tag-review-open"
                        children={() => (
                          <>
                            <Tags aria-hidden="true" className="size-4" />
                            <span>{t.value('deck.tag_review.open')}</span>
                          </>
                        )}
                      />
                      {visibleDeck ? (
                        <Button
                          variant="outline"
                          size="lg"
                          onclick={() => void togglePaused()}
                          loading={pausing.value}
                          title={t.value(visibleDeck.paused ? 'decks.resume.action' : 'decks.pause.action')}
                          testId="deck-pause-toggle"
                          children={() => (
                            <>
                              {visibleDeck.paused ? (
                                <CirclePlay aria-hidden="true" className="size-4" />
                              ) : (
                                <CirclePause aria-hidden="true" className="size-4" />
                              )}
                              <span>{t.value(visibleDeck.paused ? 'deck.resume.short' : 'deck.pause.short')}</span>
                            </>
                          )}
                        />
                      ) : null}
                      <Button
                        variant="primary"
                        size="lg"
                        href={['/review?deck=', encodeURIComponent(deckId.value)].join('')}
                        testId="deck-start-review"
                        children={() => (
                          <>
                            <Play aria-hidden="true" className="size-4" />
                            <span>{t.value('home.start_review')}</span>
                          </>
                        )}
                      />
                      {isOwner.value ? (
                        <Button
                          variant="ghost"
                          size="lg"
                          label={t.value('decks.delete.action')}
                          title={t.value('decks.delete.action')}
                          testId="deck-delete-open"
                          onclick={() => {
                            deleteDeckError.value = false;
                            confirmDeleteOpen.value = true;
                          }}
                          children={() => <Trash2 aria-hidden="true" className="size-4" />}
                        />
                      ) : null}
                    </>
                  )}
                />{' '}
                <div
                  role="tablist"
                  aria-label={visibleDeck?.name ?? ''}
                  className="mb-6 flex gap-6 overflow-x-auto overflow-y-hidden border-b border-border"
                >
                  {View.items([
                    { id: 'cards', label: t.value('deck.tab.notes', { count: total.value }), testId: 'deck-notes-tab' },
                    { id: 'sharing', label: t.value('deck.sharing.title'), testId: 'deck-sharing-link' },
                    { id: 'settings', label: t.value('deck.settings.entry'), testId: 'deck-settings-link' },
                  ]).map((tab, __index) => (
                    <View.Fragment key={View.keyFor(tab.id)}>
                      {
                        <button
                          type="button"
                          role="tab"
                          aria-selected={activeTab.value === tab.id}
                          data-testid={tab.testId}
                          onClick={() => {
                            activeTab.value = tab.id as typeof activeTab.value;
                            visitedTabs.value[tab.id] = true;
                          }}
                          className={[
                            '-mb-px whitespace-nowrap border-b-2 py-2.5 text-sm transition-colors cursor-pointer ',
                            activeTab.value === tab.id
                              ? 'border-foreground font-medium text-foreground'
                              : 'border-transparent text-muted-foreground hover:text-foreground',
                          ].join('')}
                        >
                          {tab.label}
                        </button>
                      }
                    </View.Fragment>
                  ))}
                </div>
                {visitedTabs.value.sharing ? (
                  <div hidden={activeTab.value !== 'sharing'}>
                    <DeckSharingView embedded={true} />
                  </div>
                ) : null}
                {visitedTabs.value.settings ? (
                  <>
                    {' '}
                    <div hidden={activeTab.value !== 'settings'}>
                      <DeckSettingsView embedded={true} />
                    </div>
                  </>
                ) : null}
                <div hidden={activeTab.value !== 'cards'}>
                  {' '}
                  <form
                    onSubmit={(event) => event.preventDefault()}
                    data-testid="notes-filter-form"
                    className="mb-3 flex flex-wrap items-center gap-2"
                  >
                    <label className="relative flex w-full items-center sm:w-64">
                      <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
                      />
                      <input
                        type="search"
                        data-testid="filter-query-input"
                        aria-label={t.value('notes.search_placeholder')}
                        placeholder={t.value('notes.search_placeholder')}
                        onInput={(__event) => {
                          queryInput.value = View.inputValue(__event.currentTarget, queryInput.value);
                          scheduleFilterReload?.();
                        }}
                        className="field-input w-full pl-8 text-sm"
                        value={queryInput.value ?? ''}
                      />
                    </label>
                    <input
                      type="text"
                      data-testid="filter-tag-input"
                      aria-label={t.value('notes.tag_placeholder')}
                      placeholder={t.value('notes.tag_placeholder')}
                      onInput={(__event) => {
                        tagInput.value = View.inputValue(__event.currentTarget, tagInput.value);
                        scheduleFilterReload?.();
                      }}
                      className="field-input w-full text-sm sm:w-36"
                      value={tagInput.value ?? ''}
                    />
                    {hasFilter.value ? (
                      <Button
                        variant="ghost"
                        size="lg"
                        testId="filter-reset-btn"
                        onclick={handleFilterReset}
                        children={() => (
                          <>
                            <X aria-hidden="true" className="size-4" />
                            <span>{t.value('notes.filter_reset')}</span>
                          </>
                        )}
                      />
                    ) : null}
                  </form>
                  {loading.value ? (
                    <Skeleton testId="notes-loading" label={t.value('common.loading')} lines={6} />
                  ) : (
                    <>
                      {error.value ? (
                        <div
                          data-testid={
                            error.value instanceof ApiClientError && error.value.isUnauthorized
                              ? 'notes-unauthorized'
                              : error.value instanceof ApiClientError && error.value.isForbidden
                                ? 'notes-forbidden'
                                : error.value instanceof ApiClientError && error.value.isNotFound
                                  ? 'notes-not-found'
                                  : 'notes-failed'
                          }
                          className="space-y-3 py-16 text-center"
                        >
                          <p className="text-sm font-medium text-foreground">
                            {error.value instanceof ApiClientError && error.value.isNotFound ? (
                              <>{t.value('notes.not_found')}</>
                            ) : (
                              <>
                                {error.value instanceof ApiClientError && error.value.isForbidden ? (
                                  <>{t.value('notes.forbidden')}</>
                                ) : (
                                  <>
                                    {error.value instanceof ApiClientError && error.value.isUnauthorized ? (
                                      <>{t.value('notes.unauthorized')}</>
                                    ) : (
                                      <>{t.value('notes.failed')}</>
                                    )}
                                  </>
                                )}
                              </>
                            )}
                          </p>
                          <Button
                            testId="notes-retry"
                            type="button"
                            onclick={() => loadData(page.value)}
                            variant="outline"
                            size="lg"
                            children={() => (
                              <>
                                <RefreshCw aria-hidden="true" className="size-4" />
                                <span>{t.value('notes.retry')}</span>
                              </>
                            )}
                          />
                        </div>
                      ) : (
                        <>
                          {notes.value.length === 0 ? (
                            <EmptyState
                              testId="notes-empty"
                              icon={hasFilter.value ? SearchX : FileText}
                              text={hasFilter.value ? t.value('notes.empty_filter') : t.value('notes.empty')}
                            />
                          ) : (
                            (() => {
                              const lead = canEditContent.value ? '1.25rem ' : '';
                              const cols = 'grid-cols-[var(--notes-cols-sm)] md:grid-cols-[var(--notes-cols)]';
                              return (
                                <>
                                  <div
                                    data-testid="notes-list"
                                    className={listClasses.root}
                                    style={{
                                      '--notes-cols-sm': `${lead}minmax(0,1fr) 4.5rem`,
                                      '--notes-cols': `${lead}minmax(0,1fr) ${showRefColumn.value ? `${columnWidths.value.ref}px ` : ''}${columnWidths.value.tags}px ${columnWidths.value.created}px 4.5rem`,
                                    }}
                                  >
                                    <div
                                      className={[
                                        'grid ',
                                        cols,
                                        ' h-9 items-center gap-x-3 border-b border-border bg-surface px-4 text-xs font-medium text-muted-foreground',
                                      ].join('')}
                                    >
                                      {canEditContent.value ? (
                                        <Checkbox
                                          testId="bulk-select-all"
                                          checked={allSelected.value}
                                          indeterminate={selectedIds.value.length > 0 && !allSelected.value}
                                          onCheckedChange={toggleSelectAll}
                                          label={t.value('notes.select_all')}
                                        />
                                      ) : null}
                                      <span>{t.value('notes.col_content')}</span>
                                      {showRefColumn.value ? (
                                        <>{columnHeader('ref', t.value('notes.external_ref'))}</>
                                      ) : null}
                                      {columnHeader('tags', t.value('notes.col_tags'))}
                                      {columnHeader('created', t.value('notes.col_created'))}
                                      <span />
                                    </div>
                                    {View.items(notes.value).map((note, __index) => (
                                      <View.Fragment key={View.keyFor(note.id)}>
                                        {(() => {
                                          const summary = noteSummary(note);
                                          return (
                                            <div
                                              data-testid={`note-card-${note.id}`}
                                              className={[
                                                'group relative grid ',
                                                cols,
                                                ' min-h-14 items-center gap-x-3 border-b border-border px-4 py-2 transition-colors last:border-b-0 hover:bg-muted/50 has-[[data-state=checked]]:bg-brand-soft/60',
                                              ].join('')}
                                            >
                                              {canEditContent.value ? (
                                                <Checkbox
                                                  testId={['select-note-', note.id].join('')}
                                                  checked={isSelected(note.id)}
                                                  onCheckedChange={() => toggleSelect(note.id)}
                                                  label={t.value('notes.select_one')}
                                                  class={listClasses.rowAction}
                                                />
                                              ) : null}
                                              <div data-testid={`note-fields-${note.id}`} className="min-w-0">
                                                <div className="flex min-w-0 items-center gap-2">
                                                  {canEditContent.value ? (
                                                    <a
                                                      href={editHref(note.id)}
                                                      className={[
                                                        listClasses.rowLink,
                                                        ' text-sm ',
                                                        note.suspended ? 'text-muted-foreground' : '',
                                                      ].join('')}
                                                    >
                                                      {summary.primary || '—'}
                                                    </a>
                                                  ) : (
                                                    <span className="min-w-0 truncate text-sm font-medium text-foreground">
                                                      {summary.primary || '—'}
                                                    </span>
                                                  )}
                                                  {note.suspended ? (
                                                    <Badge
                                                      testId={`note-suspended-${note.id}`}
                                                      class="shrink-0"
                                                      children={() => (
                                                        <>
                                                          <Pause aria-hidden="true" className="size-3" />
                                                          {t.value('notes.suspended')}
                                                        </>
                                                      )}
                                                    />
                                                  ) : null}
                                                </div>
                                                {summary.secondary ? (
                                                  <p className="truncate text-[13px] text-muted-foreground">
                                                    {summary.secondary}
                                                  </p>
                                                ) : null}
                                              </div>
                                              {showRefColumn.value ? (
                                                <span
                                                  title={
                                                    note.external_ref
                                                      ? `${t.value('notes.external_ref')}: ${note.external_ref}`
                                                      : undefined
                                                  }
                                                  data-testid={`note-ref-${note.id}`}
                                                  className="hidden min-w-0 truncate font-mono text-xs text-muted-foreground md:block"
                                                >
                                                  {note.external_ref ?? ''}
                                                </span>
                                              ) : null}
                                              <div
                                                data-testid={`note-tags-${note.id}`}
                                                className="hidden min-w-0 flex-wrap gap-1 md:flex"
                                              >
                                                {View.items((note.tags ?? []).slice(0, 3)).map((tag, __index) => (
                                                  <View.Fragment key={View.keyFor(tag)}>
                                                    {
                                                      <span className="inline-flex h-5 max-w-full items-center truncate rounded-full border border-border px-2 text-xs text-muted-foreground">
                                                        {tag}
                                                      </span>
                                                    }
                                                  </View.Fragment>
                                                ))}
                                                {(note.tags ?? []).length > 3 ? (
                                                  <span
                                                    title={note.tags.slice(3).join(', ')}
                                                    className="inline-flex h-5 items-center px-1 text-xs text-muted-foreground"
                                                  >
                                                    {'+'}
                                                    {note.tags.length - 3}
                                                  </span>
                                                ) : null}
                                              </div>
                                              <span className="hidden text-[13px] tabular-nums text-muted-foreground md:block">
                                                {note.created_at
                                                  ? formatIsoDay(note.created_at, timeZoneStore.value)
                                                  : ''}
                                              </span>
                                              <div
                                                className={[
                                                  listClasses.rowAction,
                                                  ' flex items-center justify-end gap-0.5',
                                                ].join('')}
                                              >
                                                {canEditContent.value ? (
                                                  <a
                                                    data-testid={['edit-note-', note.id].join('')}
                                                    href={editHref(note.id)}
                                                    aria-label={t.value('note_edit.action')}
                                                    title={t.value('note_edit.action')}
                                                    className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground opacity-0 transition hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100"
                                                  >
                                                    <Pencil aria-hidden="true" className="size-4" />
                                                  </a>
                                                ) : null}
                                                <DropdownMenu.Root>
                                                  <DropdownMenu.Trigger
                                                    data-testid={['note-menu-', note.id].join('')}
                                                    aria-label={t.value('notes.more_actions')}
                                                    title={t.value('notes.more_actions')}
                                                    className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground cursor-pointer"
                                                  >
                                                    <MoreHorizontal aria-hidden="true" className="size-4" />
                                                  </DropdownMenu.Trigger>
                                                  <DropdownMenu.Portal>
                                                    <DropdownMenu.Content
                                                      align="end"
                                                      sideOffset={4}
                                                      className={menuClasses.content}
                                                    >
                                                      <DropdownMenu.Item
                                                        data-testid={['toggle-suspend-', note.id].join('')}
                                                        disabled={suspendingNoteId.value === note.id}
                                                        onSelect={() => toggleSuspended(note)}
                                                        className={menuClasses.item}
                                                      >
                                                        {note.suspended ? (
                                                          <Play aria-hidden="true" />
                                                        ) : (
                                                          <Pause aria-hidden="true" />
                                                        )}{' '}
                                                        {t.value(note.suspended ? 'notes.unsuspend' : 'notes.suspend')}
                                                      </DropdownMenu.Item>
                                                      <DropdownMenu.Item
                                                        onSelect={() => copyNoteId(note)}
                                                        className={menuClasses.item}
                                                      >
                                                        <Copy aria-hidden="true" /> {t.value('notes.copy_id')}
                                                      </DropdownMenu.Item>
                                                      {canEditContent.value ? (
                                                        <>
                                                          <DropdownMenu.Separator className={menuClasses.separator} />
                                                          <DropdownMenu.Item
                                                            data-testid={['delete-note-', note.id].join('')}
                                                            onSelect={() => {
                                                              noteToDelete.value = note;
                                                              deleteError.value = '';
                                                            }}
                                                            className={menuClasses.destructiveItem}
                                                          >
                                                            <Trash2 aria-hidden="true" /> {t.value('notes.delete')}
                                                            {'… '}
                                                          </DropdownMenu.Item>
                                                        </>
                                                      ) : null}
                                                    </DropdownMenu.Content>
                                                  </DropdownMenu.Portal>
                                                </DropdownMenu.Root>
                                              </div>
                                            </div>
                                          );
                                        })()}
                                      </View.Fragment>
                                    ))}
                                  </div>
                                  <div className="mt-3 flex items-center justify-between text-[13px] text-muted-foreground">
                                    <span className="tabular-nums">
                                      {t.value('notes.total_count', { total: total.value })}
                                    </span>
                                    {totalPages.value > 1 ? (
                                      <div data-testid="notes-pagination" className="flex items-center gap-2">
                                        <span data-testid="notes-page-info" className="tabular-nums">
                                          {t.value('notes.page_info', {
                                            page: page.value,
                                            totalPages: totalPages.value,
                                          })}
                                        </span>
                                        <Button
                                          testId="notes-prev-page"
                                          type="button"
                                          disabled={page.value <= 1}
                                          onclick={handlePrevPage}
                                          variant="outline"
                                          size="sm"
                                          children={() => (
                                            <>
                                              <ChevronLeft aria-hidden="true" className="size-4" />
                                              <span>{t.value('notes.prev_page')}</span>
                                            </>
                                          )}
                                        />
                                        <Button
                                          testId="notes-next-page"
                                          type="button"
                                          disabled={page.value >= totalPages.value}
                                          onclick={handleNextPage}
                                          variant="outline"
                                          size="sm"
                                          children={() => (
                                            <>
                                              <span>{t.value('notes.next_page')}</span>
                                              <ChevronRight aria-hidden="true" className="size-4" />
                                            </>
                                          )}
                                        />
                                      </div>
                                    ) : null}
                                  </div>
                                </>
                              );
                            })()
                          )}
                        </>
                      )}
                    </>
                  )}{' '}
                  <SelectionBar
                    count={selectedIds.value.length}
                    onClear={() => (selectedIds.value = [])}
                    testId="notes-bulk-toolbar"
                    children={() => (
                      <>
                        <button
                          type="button"
                          disabled={bulkBusy.value}
                          onClick={() => {
                            bulkError.value = '';
                            bulkTagsOpen.value = true;
                          }}
                          data-testid="bulk-tags-open"
                          className={selectionBarButton}
                        >
                          <Tags aria-hidden="true" /> {t.value('notes.bulk_tags')}
                        </button>
                        <button
                          type="button"
                          data-testid="bulk-delete"
                          disabled={bulkBusy.value}
                          onClick={() => {
                            bulkError.value = '';
                            confirmingBulkDelete.value = true;
                          }}
                          className={selectionBarButton}
                        >
                          <Trash2 aria-hidden="true" /> {t.value('notes.bulk_delete')}
                        </button>
                      </>
                    )}
                  />
                </div>
              </>
            )}
          />{' '}
          <Dialog
            title={t.value('deck.tag_review.title')}
            description={t.value('deck.tag_review.description')}
            testId="deck-tag-review-dialog"
            open={tagReviewOpen.value}
            bind_open={(__next) => {
              tagReviewOpen.value = __next;
            }}
            children={() => (
              <>
                {tagReviewLoading.value ? (
                  <Skeleton testId="deck-tag-review-loading" label={t.value('common.loading')} lines={3} />
                ) : (
                  <>
                    {tagReviewError.value ? (
                      <p
                        role="alert"
                        data-testid="deck-tag-review-error"
                        className="text-sm text-destructive-foreground"
                      >
                        {t.value('deck.tag_review.load_failed')}
                      </p>
                    ) : (
                      <>
                        {deckTags.value.length === 0 ? (
                          <p data-testid="deck-tag-review-empty" className="text-sm text-muted-foreground">
                            {t.value('deck.tag_review.empty')}
                          </p>
                        ) : (
                          <div
                            data-testid="deck-tag-review-list"
                            className="max-h-72 space-y-2 overflow-y-auto text-sm text-foreground"
                          >
                            {View.items(deckTags.value).map((item, __index) => (
                              <View.Fragment key={View.keyFor(item.tag)}>
                                {
                                  <label className="flex items-center gap-2 cursor-pointer">
                                    <Checkbox
                                      checked={tagReviewChecked.value.includes(item.tag)}
                                      label={item.tag}
                                      onCheckedChange={(on) =>
                                        (tagReviewChecked.value = on
                                          ? [...tagReviewChecked.value, item.tag]
                                          : tagReviewChecked.value.filter((x) => x !== item.tag))
                                      }
                                    />
                                    <span className="min-w-0 flex-1 truncate">{item.tag}</span>
                                    <span className="shrink-0 text-xs text-muted-foreground">
                                      {t.value('deck.tag_review.notes', { count: item.notes })}
                                    </span>
                                  </label>
                                }
                              </View.Fragment>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
                <p className="mt-3 text-xs text-muted-foreground">{t.value('deck.tag_review.limit_hint')}</p>
                <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onclick={() => (tagReviewOpen.value = false)}
                    children={() => t.value('common.cancel')}
                  />
                  {tagReviewHref.value ? (
                    <Button
                      variant="primary"
                      size="lg"
                      href={tagReviewHref.value}
                      testId="deck-tag-review-start"
                      children={() => (
                        <>
                          <Play aria-hidden="true" className="size-4" />
                          <span>{t.value('home.start_review')}</span>
                        </>
                      )}
                    />
                  ) : (
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      disabled={true}
                      testId="deck-tag-review-start"
                      children={() => (
                        <>
                          <Play aria-hidden="true" className="size-4" />
                          <span>{t.value('home.start_review')}</span>
                        </>
                      )}
                    />
                  )}
                </div>
              </>
            )}
          />{' '}
          <Dialog
            title={t.value('notes.bulk_tags')}
            description={t.value('notes.selected_count', { count: selectedIds.value.length })}
            testId="notes-bulk-tags-dialog"
            open={bulkTagsOpen.value}
            bind_open={(__next) => {
              bulkTagsOpen.value = __next;
            }}
            children={() => (
              <>
                <label className="block text-sm font-medium text-foreground">
                  <span className="sr-only">{t.value('notes.bulk_tag_placeholder')}</span>
                  <input
                    type="text"
                    data-testid="bulk-tag-input"
                    placeholder={t.value('notes.bulk_tag_placeholder')}
                    className="field-input w-full text-sm"
                    value={bulkTagInput.value ?? ''}
                    onInput={(__event) => {
                      bulkTagInput.value = View.inputValue(__event.currentTarget, bulkTagInput.value);
                    }}
                  />
                </label>
                <p className="mt-1.5 text-xs text-muted-foreground">{t.value('notes.bulk_tags_hint')}</p>
                {bulkError.value ? (
                  <p role="alert" data-testid="notes-bulk-error" className="mt-3 text-sm text-destructive-foreground">
                    {t.value(bulkError.value)}
                  </p>
                ) : null}
                <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    testId="bulk-remove-tags"
                    loading={bulkPending.value === 'remove_tags'}
                    disabled={bulkBusy.value}
                    onclick={() => runBulk('remove_tags')}
                    variant="outline"
                    size="lg"
                    children={() => t.value('notes.bulk_remove_tags')}
                  />
                  <Button
                    type="button"
                    testId="bulk-set-tags"
                    loading={bulkPending.value === 'set_tags'}
                    disabled={bulkBusy.value}
                    onclick={() => runBulk('set_tags')}
                    variant="outline"
                    size="lg"
                    children={() => t.value('notes.bulk_set_tags')}
                  />
                  <Button
                    type="button"
                    testId="bulk-add-tags"
                    loading={bulkPending.value === 'add_tags'}
                    disabled={bulkBusy.value}
                    onclick={() => runBulk('add_tags')}
                    variant="primary"
                    size="lg"
                    children={() => <>{t.value('notes.bulk_add_tags')}</>}
                  />
                </div>
              </>
            )}
          />{' '}
          <Dialog
            title={t.value('notes.bulk_confirm_delete')}
            description={t.value('notes.bulk_delete_desc', { count: selectedIds.value.length })}
            testId="notes-bulk-delete-dialog"
            size="sm"
            open={confirmingBulkDelete.value}
            bind_open={(__next) => {
              confirmingBulkDelete.value = __next;
            }}
            children={() => (
              <>
                {bulkError.value ? (
                  <p role="alert" className="text-sm text-destructive-foreground">
                    {t.value(bulkError.value)}
                  </p>
                ) : null}
                <div className="mt-2 flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    testId="bulk-cancel-delete"
                    variant="outline"
                    size="lg"
                    disabled={bulkBusy.value}
                    onclick={() => (confirmingBulkDelete.value = false)}
                    children={() => t.value('note_edit.cancel')}
                  />
                  <Button
                    type="button"
                    testId="bulk-confirm-delete"
                    variant="danger"
                    size="lg"
                    loading={bulkPending.value === 'delete'}
                    disabled={bulkBusy.value}
                    onclick={() => runBulk('delete')}
                    children={() => (
                      <>
                        <Trash2 aria-hidden="true" className="size-4" />
                        <span>{t.value('notes.bulk_delete')}</span>
                      </>
                    )}
                  />
                </div>
              </>
            )}
          />{' '}
          <Dialog
            open={noteToDelete.value !== null}
            onOpenChange={(open) => {
              if (!open && !deletingNoteId.value) noteToDelete.value = null;
            }}
            title={t.value('notes.delete_confirm')}
            description={t.value('notes.delete_desc')}
            testId="note-delete-dialog"
            size="sm"
            children={() => (
              <>
                {deleteError.value ? (
                  <p role="alert" data-testid="note-delete-error" className="text-sm text-destructive-foreground">
                    {t.value(deleteError.value)}
                  </p>
                ) : null}
                <div className="mt-2 flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={deletingNoteId.value !== null}
                    onclick={() => (noteToDelete.value = null)}
                    children={() => t.value('note_edit.cancel')}
                  />
                  <Button
                    type="button"
                    variant="danger"
                    size="lg"
                    testId={noteToDelete.value ? `confirm-delete-note-${noteToDelete.value.id}` : undefined}
                    loading={deletingNoteId.value !== null}
                    onclick={() => noteToDelete.value && deleteNote(noteToDelete.value)}
                    children={() => (
                      <>
                        <Trash2 aria-hidden="true" className="size-4" />
                        <span>{t.value('notes.delete')}</span>
                      </>
                    )}
                  />
                </div>
              </>
            )}
          />{' '}
          <Dialog
            title={t.value('package.export.heading')}
            testId="deck-export-dialog"
            open={showExportModal.value}
            bind_open={(__next) => {
              showExportModal.value = __next;
            }}
            children={() => (
              <>
                <PackageExportOptions
                  includeMedia={includeMedia.value}
                  bind_includeMedia={(__next) => {
                    includeMedia.value = __next;
                  }}
                  includeProgress={includeProgress.value}
                  bind_includeProgress={(__next) => {
                    includeProgress.value = __next;
                  }}
                  includeReviews={includeReviews.value}
                  bind_includeReviews={(__next) => {
                    includeReviews.value = __next;
                  }}
                  includeWeights={includeWeights.value}
                  bind_includeWeights={(__next) => {
                    includeWeights.value = __next;
                  }}
                  includeEngramMeta={includeEngramMeta.value}
                  bind_includeEngramMeta={(__next) => {
                    includeEngramMeta.value = __next;
                  }}
                />
                {exportError.value ? (
                  <p role="alert" className="mt-3 text-sm text-destructive-foreground">
                    {t.value('package.export.failed')}
                  </p>
                ) : null}
                <div className="mt-5 flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onclick={() => (showExportModal.value = false)}
                    children={() => t.value('note_edit.cancel')}
                  />
                  <Button
                    type="button"
                    testId="deck-package-export"
                    loading={exporting.value}
                    onclick={exportPackage}
                    variant="primary"
                    size="lg"
                    children={() => (
                      <>
                        <Download aria-hidden="true" className="size-4" />
                        <span>{t.value('package.export.action')}</span>
                      </>
                    )}
                  />
                </div>
              </>
            )}
          />{' '}
          <Dialog
            title={t.value('decks.delete.confirm_title')}
            description={t.value('decks.delete.confirm_desc', { name: visibleDeck?.name ?? '' })}
            testId="deck-detail-delete-dialog"
            size="sm"
            open={confirmDeleteOpen.value}
            bind_open={(__next) => {
              confirmDeleteOpen.value = __next;
            }}
            children={() => (
              <>
                {deleteDeckError.value ? (
                  <p role="alert" data-testid="deck-delete-error" className="text-sm text-destructive-foreground">
                    {t.value('decks.delete.failed')}
                  </p>
                ) : null}
                <div className="mt-2 flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={deletingDeck.value}
                    testId="deck-delete-cancel"
                    onclick={() => (confirmDeleteOpen.value = false)}
                    children={() => <>{t.value('decks.delete.cancel_btn')}</>}
                  />
                  <Button
                    type="button"
                    variant="danger"
                    size="lg"
                    loading={deletingDeck.value}
                    testId="deck-delete-confirm"
                    onclick={deleteDeck}
                    children={() => (
                      <>
                        <Trash2 aria-hidden="true" className="size-4" />
                        <span>{t.value('decks.delete.confirm_btn')}</span>
                      </>
                    )}
                  />
                </div>
              </>
            )}
          />
        </>
      );
    })();
  };
});
export default DeckDetailView;
