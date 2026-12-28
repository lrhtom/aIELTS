import * as View from '../react/view';
import { onMount } from '../react/view';
import { t } from '../i18n';
import { apiClient, ApiClientError } from '../api';
import type { BulkDecksResponse, Deck, DeckQueueCount, DeckShareInvite } from '../api';
import Dialog from '../components/ui/Dialog';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';
import Badge from '../components/ui/Badge';
import Select from '../components/ui/Select';
import Checkbox from '../components/ui/Checkbox';
import Skeleton from '../components/ui/Skeleton';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import SelectionBar from '../components/ui/SelectionBar';
import PackageExportOptions from '../components/PackageExportOptions';
import DeckProgressBar from '../components/DeckProgressBar';
import { listClasses, selectionBarButton } from '../components/ui/variants';
import {
  Check,
  CirclePause,
  CirclePlay,
  Download,
  Layers,
  LogOut,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { deckActionKind, presetSelectOptions } from '../labels';
import EmptyState from '../components/ui/EmptyState';
type ViewProps = {};
const DecksView = View.component<ViewProps>(function DecksView(__input) {
  // View reactive state definitions (React 5 runes)
  const loading = View.state(true);
  const error = View.state<ApiClientError | Error | null>(null);
  const decks = View.state<Deck[]>([]);
  const queueCounts = View.state<Record<string, DeckQueueCount>>({});

  // New deck dialog state
  const showCreateModal = View.state(false);
  const name = View.state('');
  const description = View.state('');

  // The scheduling preset selectable when creating a deck. The dropdown lists only real presets (without the "default preset" sentinel entry),
  // it preselects the default preset once loading finishes; when the fetch fails createPresetId stays empty and the deck is submitted with the server's default preset
  // (an empty string as preset_id in the request body).
  const createPresets = View.state<Array<{ value: string; label: string }>>([]);
  const createPresetDefault = View.state('');
  const createPresetId = View.state('');
  const creating = View.state(false);
  const createError = View.state<string | null>(null);

  // The preset read is guarded by a plain flag, not reactive state: assigning an empty list on failure
  // must not re-run the effect and start the request again.
  let presetFetchInFlight = false;
  const presetFetchFailed = View.state(false);

  // Bulk selection and export state. The export options match the single-deck export defaults: media included, personal progress and weights excluded.
  const selectedDeckIds = View.state<string[]>([]);
  const showBatchExport = View.state(false);
  const batchExporting = View.state(false);
  const batchExportError = View.state<string | null>(null);
  const includeMedia = View.state(true);
  const includeProgress = View.state(false);
  const includeReviews = View.state(false);
  const includeWeights = View.state(false);
  const includeEngramMeta = View.state(true);

  // Bulk delete state. The ids are captured when the dialog opens, so the confirmation text and the request
  // always describe the same set even if the selection were to change behind the dialog.
  const showBatchDelete = View.state(false);
  const batchDeleteIDs = View.state<string[]>([]);
  const batchDeleting = View.state(false);
  const batchDeleteError = View.state<string | null>(null);

  // Share invitations pending acceptance (consent model): sharing creates an invitation first, and only the accept step writes the grant.
  // A failed fetch does not set error — failing to load invitations should not turn the whole page into an error page, it merely hides this block.
  const invites = View.state<DeckShareInvite[]>([]);

  // An in-flight invitation response: the deck id decides which row is disabled, accept decides which button on that row spins.
  const inviteBusy = View.state<{ deckId: string; accept: boolean } | null>(null);

  // State of the confirm dialog for dangerous deck operations: delete (own deck) and leave share (shared deck) share one dialog,
  // only the copy and the endpoint called differ, avoiding two duplicated confirmation UIs.
  const deckAction = View.state<{ deck: Deck; kind: 'delete' | 'leave' } | null>(null);
  const acting = View.state(false);
  const actionError = View.state<string | null>(null);

  /**
   * Request the backend deck list (GET /api/v1/decks)
   */
  async function fetchDecks(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const res = await apiClient.getDecks();
      decks.value = res.decks;
      const counts = await apiClient.getDeckQueueCounts();
      queueCounts.value = Object.fromEntries(counts.decks.map((count) => [count.deck_id, count]));
    } catch (err) {
      error.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  /**
   * Read share invitations pending acceptance (GET /api/v1/sharing/invites).
   * Being logged out or an API failure both just mean "no invitations to show", and are not escalated into a page-level error.
   */
  async function fetchInvites(): Promise<void> {
    try {
      const res = await apiClient.getShareInvites();
      invites.value = res.invites;
    } catch {
      invites.value = [];
    }
  }

  // The deck whose pause toggle is in flight; its button is disabled until the request settles.
  const pausingDeckId = View.state<string | null>(null);

  /**
   * Pause or resume a deck for the caller only. The row stays in this list either way; the default queue, the home list and the sidebar
   * follow the new state. The row is updated from the response, so no refetch is needed.
   */
  async function togglePaused(deck: Deck, event: React.MouseEvent): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    const paused = !deck.paused;
    pausingDeckId.value = deck.id;
    try {
      const res = await apiClient.setDeckPaused(deck.id, paused);
      decks.value = decks.value.map((item) => (item.id === deck.id ? { ...item, paused: res.paused } : item));
      toast.success(t.value(res.paused ? 'decks.pause.done' : 'decks.resume.done', { name: deck.name }));
    } catch {
      toast.error(t.value('decks.pause.failed'));
    } finally {
      pausingDeckId.value = null;
    }
  }

  /**
   * Accept or decline an invitation. After a successful accept, refetch the deck list — that step is exactly when the deck appears here.
   * Failures go through toast and leave the whole page's state untouched.
   */
  async function respondToInvite(deckId: string, accept: boolean): Promise<void> {
    inviteBusy.value = { deckId, accept };
    try {
      if (accept) {
        await apiClient.acceptShareInvite(deckId);
      } else {
        await apiClient.rejectShareInvite(deckId);
      }
      invites.value = invites.value.filter((invite) => invite.deck_id !== deckId);
      if (accept) {
        await fetchDecks();
      }
    } catch {
      toast.error(t.value('decks.invites.failed'));
    } finally {
      inviteBusy.value = null;
    }
  }

  function openCreateModal(): void {
    name.value = '';
    description.value = '';
    createPresetId.value = createPresetDefault.value;
    createError.value = null;
    showCreateModal.value = true;
  }

  function closeCreateModal(): void {
    if (!creating.value) {
      showCreateModal.value = false;
    }
  }

  /** Fetch the preset list only when the dialog opens: most users never open this dialog, so there is no reason to fetch it every time. */
  View.watch(() => {
    if (!showCreateModal.value || createPresets.value.length > 0 || presetFetchInFlight) return;
    presetFetchInFlight = true;
    presetFetchFailed.value = false;
    apiClient
      .listPresets()
      .then((response) => {
        const { options, selected } = presetSelectOptions(response.presets, t.value);
        createPresets.value = options;
        createPresetDefault.value = selected;
        if (!createPresetId.value) {
          createPresetId.value = selected;
        }
      })
      .catch(() => {
        // Failing to get the preset list does not block deck creation: leaving it empty falls back to the
        // server's default preset, and the dialog says so instead of silently retrying forever.
        presetFetchFailed.value = true;
      })
      .finally(() => {
        presetFetchInFlight = false;
      });
  });

  async function createDeck(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    creating.value = true;
    createError.value = null;
    try {
      const deck = await apiClient.createDeck({
        name: name.value,
        // A description is one line of plain text (the server rejects a line break); the textarea only wraps it.
        description: description.value.replace(/\s*[\r\n]+\s*/g, ' '),
        preset_id: createPresetId.value,
      });
      decks.value = [deck, ...decks.value];
      queueCounts.value = {
        ...queueCounts.value,
        [deck.id]: { deck_id: deck.id, new_count: 0, review_count: 0, studied_count: 0, remaining_count: 0 },
      };
      name.value = '';
      description.value = '';
      createPresetId.value = createPresetDefault.value;
      showCreateModal.value = false;
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'deck_name_invalid') {
        createError.value = 'decks.create.name_invalid';
      } else if (err instanceof ApiClientError && err.code === 'deck_description_invalid') {
        createError.value = 'decks.create.description_invalid';
      } else if (err instanceof ApiClientError && err.code === 'invalid_request') {
        createError.value = 'decks.create.invalid_request';
      } else {
        createError.value = 'decks.create.failed';
      }
    } finally {
      creating.value = false;
    }
  }

  function toggleSelectDeck(deckId: string): void {
    if (selectedDeckIds.value.includes(deckId)) {
      selectedDeckIds.value = selectedDeckIds.value.filter((id) => id !== deckId);
    } else {
      selectedDeckIds.value = [...selectedDeckIds.value, deckId];
    }
  }

  function toggleSelectAll(): void {
    if (selectedDeckIds.value.length === decks.value.length) {
      selectedDeckIds.value = [];
    } else {
      selectedDeckIds.value = decks.value.map((d) => d.id);
    }
  }

  // Bulk review jumps straight to the review page: that page already takes a multi-deck queue from the repeatable deck param in the address, all this does is build the address.
  // Joined in list order rather than selection order, so the same set of decks yields the same address however they were checked.
  const batchReviewHref = View.computed(() => {
    const params = new URLSearchParams();
    for (const deck of decks.value) {
      if (selectedDeckIds.value.includes(deck.id)) params.append('deck', deck.id);
    }
    return `/review?${params.toString()}`;
  });

  async function handleBatchExport(): Promise<void> {
    if (selectedDeckIds.value.length === 0 || batchExporting.value) return;
    batchExporting.value = true;
    batchExportError.value = null;
    try {
      const { blob, filename } = await apiClient.exportDecksZip(selectedDeckIds.value, {
        includeMedia: includeMedia.value,
        includeProgress: includeProgress.value,
        includeReviews: includeReviews.value,
        includeWeights: includeWeights.value,
        includeEngramMeta: includeEngramMeta.value,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showBatchExport.value = false;
    } catch {
      batchExportError.value = 'package.batch_export_failed';
    } finally {
      batchExporting.value = false;
    }
  }

  /** Open the bulk delete confirmation dialog with the current selection. */
  function openBatchDelete(): void {
    if (selectedDeckIds.value.length === 0) return;
    batchDeleteIDs.value = [...selectedDeckIds.value];
    batchDeleteError.value = null;
    showBatchDelete.value = true;
  }

  function closeBatchDelete(): void {
    if (!batchDeleting.value) {
      showBatchDelete.value = false;
      batchDeleteError.value = null;
    }
  }

  // How many of the decks captured for deletion are only shared with the caller: the server will skip those,
  // so the confirmation warns before the request instead of after.
  const sharedSelectedCount = View.computed(
    () => decks.value.filter((deck) => batchDeleteIDs.value.includes(deck.id) && deck.role !== 'owner').length,
  );

  /**
   * Delete every captured deck in one request. The server decides ownership per deck: ids reported in skipped stay
   * in the list, every other id is dropped from the list, the queue counts and the selection.
   * On success the dialog closes; on failure it stays open with the error and the list is untouched.
   */
  async function handleBatchDelete(): Promise<void> {
    if (batchDeleteIDs.value.length === 0 || batchDeleting.value) return;
    batchDeleting.value = true;
    batchDeleteError.value = null;
    try {
      const res = await apiClient.bulkDecks({ action: 'delete', deck_ids: batchDeleteIDs.value, dry_run: false });
      const skipped = new Set(res.skipped.map((row) => row.deck_id));
      const removed = new Set(batchDeleteIDs.value.filter((id) => !skipped.has(id)));
      decks.value = decks.value.filter((deck) => !removed.has(deck.id));
      queueCounts.value = Object.fromEntries(
        Object.entries(queueCounts.value).filter(([deckID]) => !removed.has(deckID)),
      );
      selectedDeckIds.value = [];
      showBatchDelete.value = false;
      announceBatchDelete(res);
    } catch {
      batchDeleteError.value = 'decks.bulk_delete.failed';
    } finally {
      batchDeleting.value = false;
    }
  }

  // Bulk results are reported with a toast: one line for the deleted count, one line per skip reason,
  // following the note bulk result pattern so both pages read the same way.
  function announceBatchDelete(res: BulkDecksResponse): void {
    const notFound = res.skipped.filter((row) => row.code === 'not_found').length;
    const forbidden = res.skipped.filter((row) => row.code === 'forbidden').length;
    const details = [
      notFound > 0 ? t.value('decks.bulk_delete.skipped_not_found', { count: notFound }) : '',
      forbidden > 0 ? t.value('decks.bulk_delete.skipped_forbidden', { count: forbidden }) : '',
    ].filter(Boolean);
    // ' · ' separates the reasons in both locales; a full-width semicolon would read as a typo in the English UI.
    toast.success(t.value('decks.bulk_delete.result', { count: res.affected }), {
      description: details.join(' · ') || undefined,
    });
  }

  /** Open the confirmation dialog. kind decides whether this is "delete own deck" or "leave shared deck". */
  function promptDeckAction(deck: Deck, kind: 'delete' | 'leave', e: React.SyntheticEvent): void {
    e.stopPropagation();
    deckAction.value = { deck, kind };
    actionError.value = null;
  }

  function closeDeckAction(): void {
    if (!acting.value) {
      deckAction.value = null;
      actionError.value = null;
    }
  }

  /**
   * Perform the confirmed dangerous operation: delete goes through deleteDeck, leaving a share through leaveDeck.
   * On success both remove the deck from the local list — after leaving a share it is no longer visible to you, the effect equals deletion.
   */
  async function confirmDeckAction(): Promise<void> {
    if (!deckAction.value || acting.value) return;
    const { deck, kind } = deckAction.value;
    acting.value = true;
    actionError.value = null;
    try {
      if (kind === 'delete') {
        await apiClient.deleteDeck(deck.id);
      } else {
        await apiClient.leaveDeck(deck.id);
      }
      decks.value = decks.value.filter((d) => d.id !== deck.id);
      selectedDeckIds.value = selectedDeckIds.value.filter((id) => id !== deck.id);
      deckAction.value = null;
    } catch {
      actionError.value = kind === 'delete' ? 'decks.delete.failed' : 'decks.leave.failed';
    } finally {
      acting.value = false;
    }
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      if (showCreateModal.value) closeCreateModal();
      if (deckAction.value) closeDeckAction();
      if (showBatchDelete.value) closeBatchDelete();
    }
  }

  onMount(() => {
    fetchDecks();
    fetchInvites();
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  });
  return () => {
    const visibleDeckAction = deckAction.value;
    return (
      <>
        <Page
          children={() => (
            <>
              <PageHeader
                title={t.value('decks.title')}
                description={t.value('decks.count', { count: decks.value.length })}
                actions={() => (
                  <>
                    {!loading.value && !error.value && decks.value.length > 0 ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        label={t.value('decks.retry')}
                        title={t.value('decks.retry')}
                        onclick={fetchDecks}
                        children={() => <RefreshCw aria-hidden="true" className="size-4" />}
                      />
                    ) : null}{' '}
                    <Button
                      variant="outline"
                      size="lg"
                      href="/import"
                      testId="decks-import-open"
                      children={() => (
                        <>
                          <Upload aria-hidden="true" className="size-4" />
                          <span>{t.value('package.import.title')}</span>
                        </>
                      )}
                    />
                    <Button
                      type="button"
                      testId="deck-create-open"
                      onclick={openCreateModal}
                      variant="primary"
                      size="lg"
                      children={() => (
                        <>
                          <Plus aria-hidden="true" className="size-4" />
                          <span>{t.value('decks.create.heading')}</span>
                        </>
                      )}
                    />
                  </>
                )}
              />{' '}
              {invites.value.length > 0 ? (
                <section data-testid="deck-invites" className="mb-6">
                  <div className="mb-2 flex items-baseline gap-2">
                    <h2 className="text-sm font-semibold text-foreground">{t.value('decks.invites.title')}</h2>
                    <p className="text-xs text-muted-foreground">{t.value('decks.invites.hint')}</p>
                  </div>
                  <ul className={listClasses.root}>
                    {View.items(invites.value).map((invite, __index) => (
                      <View.Fragment key={View.keyFor(invite.deck_id)}>
                        {
                          <li className={[listClasses.row, ' flex-wrap bg-brand-soft/40'].join('')}>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-foreground">{invite.deck_name}</p>
                              <p className="text-xs text-muted-foreground">
                                {t.value('decks.invites.from', { name: invite.inviter_name || invite.username || '—' })}
                                {' · '}
                                {t.value('decks.invites.role', { role: t.value(`deck.sharing.role.${invite.role}`) })}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button
                                testId={['deck-invite-reject-', invite.deck_id].join('')}
                                variant="ghost"
                                size="sm"
                                loading={inviteBusy.value?.deckId === invite.deck_id && !inviteBusy.value.accept}
                                disabled={inviteBusy.value?.deckId === invite.deck_id}
                                onclick={() => respondToInvite(invite.deck_id, false)}
                                children={() => (
                                  <>
                                    <X aria-hidden="true" className="size-4" />
                                    <span>{t.value('decks.invites.reject')}</span>
                                  </>
                                )}
                              />
                              <Button
                                testId={['deck-invite-accept-', invite.deck_id].join('')}
                                variant="primary"
                                size="sm"
                                loading={inviteBusy.value?.deckId === invite.deck_id && inviteBusy.value.accept}
                                disabled={inviteBusy.value?.deckId === invite.deck_id}
                                onclick={() => respondToInvite(invite.deck_id, true)}
                                children={() => (
                                  <>
                                    <Check aria-hidden="true" className="size-4" />
                                    <span>{t.value('decks.invites.accept')}</span>
                                  </>
                                )}
                              />
                            </div>
                          </li>
                        }
                      </View.Fragment>
                    ))}
                  </ul>
                </section>
              ) : null}{' '}
              {loading.value ? (
                <Skeleton testId="decks-loading" label={t.value('common.loading')} lines={5} />
              ) : (
                <>
                  {error.value ? (
                    <div
                      data-testid={
                        error.value instanceof ApiClientError && error.value.isUnauthorized
                          ? 'decks-unauthorized'
                          : 'decks-failed'
                      }
                      className="space-y-4 py-16 text-center"
                    >
                      <p className="text-base font-medium text-foreground">
                        {error.value instanceof ApiClientError && error.value.isUnauthorized ? (
                          <>{t.value('decks.unauthorized')}</>
                        ) : (
                          <>{t.value('decks.failed')}</>
                        )}
                      </p>
                      <Button
                        testId="decks-retry"
                        type="button"
                        onclick={fetchDecks}
                        variant="outline"
                        size="lg"
                        children={() => (
                          <>
                            <RefreshCw aria-hidden="true" className="size-4" />
                            <span>{t.value('decks.retry')}</span>
                          </>
                        )}
                      />
                    </div>
                  ) : (
                    <>
                      {decks.value.length === 0 ? (
                        <EmptyState
                          testId="decks-empty"
                          icon={Layers}
                          text={t.value('decks.empty')}
                          children={() => (
                            <Button
                              variant="outline"
                              size="lg"
                              onclick={openCreateModal}
                              children={() => (
                                <>
                                  <Plus aria-hidden="true" className="size-4" /> {t.value('decks.create.heading')}
                                </>
                              )}
                            />
                          )}
                        />
                      ) : (
                        <div data-testid="decks-list" className={listClasses.root}>
                          {' '}
                          <div className={listClasses.header}>
                            <Checkbox
                              checked={
                                selectedDeckIds.value.length > 0 && selectedDeckIds.value.length === decks.value.length
                              }
                              indeterminate={
                                selectedDeckIds.value.length > 0 && selectedDeckIds.value.length < decks.value.length
                              }
                              onCheckedChange={toggleSelectAll}
                              label={
                                selectedDeckIds.value.length === decks.value.length
                                  ? t.value('decks.deselect_all')
                                  : t.value('decks.select_all')
                              }
                            />
                            <span className="flex-1">{t.value('list.col.name')}</span>
                            <span className="hidden w-36 sm:block">{t.value('list.col.today')}</span>
                            <span title={t.value('decks.progress_hint')} className="hidden w-40 lg:block">
                              {t.value('list.col.progress')}
                            </span>
                            <span title={t.value('home.deck_limits')} className="hidden w-24 md:block">
                              {t.value('list.col.limits')}
                            </span>
                            <span aria-hidden="true" className="w-24" />
                          </div>
                          {View.items(decks.value).map((deck, __index) => (
                            <View.Fragment key={View.keyFor(deck.id)}>
                              {
                                <>
                                  {' '}
                                  <div data-testid={`deck-card-${deck.id}`} className={listClasses.row}>
                                    <Checkbox
                                      checked={selectedDeckIds.value.includes(deck.id)}
                                      onCheckedChange={() => toggleSelectDeck(deck.id)}
                                      label={t.value('decks.select_deck', { name: deck.name })}
                                      class={listClasses.rowAction}
                                    />
                                    <div className="flex min-w-0 flex-1 flex-col">
                                      <div className="flex min-w-0 items-center gap-2">
                                        <a
                                          href={['/decks/', encodeURIComponent(deck.id)].join('')}
                                          className={listClasses.rowLink}
                                        >
                                          {deck.name}
                                        </a>
                                        {deckActionKind(deck.role) === 'leave' ? (
                                          <Badge
                                            testId={`deck-shared-badge-${deck.id}`}
                                            children={() => t.value('decks.shared_badge')}
                                          />
                                        ) : null}
                                        {deck.paused ? (
                                          <Badge
                                            variant="warning"
                                            testId={`deck-paused-badge-${deck.id}`}
                                            children={() => t.value('decks.paused_badge')}
                                          />
                                        ) : null}
                                      </div>
                                      {deck.description_text ? (
                                        <span className="truncate text-[13px] text-muted-foreground">
                                          {deck.description_text}
                                        </span>
                                      ) : null}
                                    </div>
                                    <span
                                      data-testid={`deck-queue-count-${deck.id}`}
                                      className={[
                                        'hidden w-36 text-[13px] tabular-nums text-foreground/80 sm:block ',
                                        deck.paused ? 'opacity-50' : '',
                                      ].join('')}
                                    >
                                      {t.value('decks.queue_counts', {
                                        new: queueCounts.value[deck.id]?.new_count ?? 0,
                                        review: queueCounts.value[deck.id]?.review_count ?? 0,
                                      })}
                                    </span>{' '}
                                    <div
                                      className={[
                                        listClasses.rowAction,
                                        ' hidden w-40 items-center lg:flex ',
                                        deck.paused ? 'opacity-50' : '',
                                      ].join('')}
                                    >
                                      <DeckProgressBar
                                        studied={queueCounts.value[deck.id]?.studied_count ?? 0}
                                        remaining={queueCounts.value[deck.id]?.remaining_count ?? 0}
                                        testId={`deck-progress-${deck.id}`}
                                        class="w-28"
                                      />
                                    </div>
                                    <span
                                      title={t.value('home.deck_limits')}
                                      className={[
                                        'hidden w-24 text-[13px] tabular-nums text-muted-foreground md:block ',
                                        deck.paused ? 'opacity-50' : '',
                                      ].join('')}
                                    >
                                      {deck.new_per_day}
                                      {' / '}
                                      {deck.reviews_per_day}
                                    </span>
                                    <div className={[listClasses.rowAction, ' flex w-24 justify-end'].join('')}>
                                      {' '}
                                      <a
                                        href={['/review?deck=', encodeURIComponent(deck.id)].join('')}
                                        data-testid={`deck-review-btn-${deck.id}`}
                                        title={t.value('decks.review.action')}
                                        aria-label={t.value('decks.review.action')}
                                        className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground opacity-60 transition hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-100"
                                      >
                                        <CirclePlay aria-hidden="true" className="size-4" />
                                      </a>
                                      <button
                                        type="button"
                                        data-testid={`deck-pause-btn-${deck.id}`}
                                        title={t.value(deck.paused ? 'decks.resume.action' : 'decks.pause.action')}
                                        aria-label={t.value(deck.paused ? 'decks.resume.action' : 'decks.pause.action')}
                                        aria-pressed={deck.paused ?? false}
                                        disabled={pausingDeckId.value === deck.id}
                                        onClick={(e) => togglePaused(deck, e)}
                                        className={[
                                          'inline-flex size-8 items-center justify-center rounded-md transition hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-100 disabled:opacity-40 cursor-pointer ',
                                          deck.paused ? 'text-warning opacity-100' : 'text-muted-foreground opacity-60',
                                        ].join('')}
                                      >
                                        {' '}
                                        <CirclePause aria-hidden="true" className="size-4" />
                                      </button>
                                      {deckActionKind(deck.role) === 'delete' ? (
                                        <button
                                          type="button"
                                          data-testid={`deck-delete-btn-${deck.id}`}
                                          title={t.value('decks.delete.action')}
                                          aria-label={t.value('decks.delete.action')}
                                          onClick={(e) => promptDeckAction(deck, 'delete', e)}
                                          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground opacity-60 transition hover:bg-destructive-soft hover:text-destructive-foreground hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-100 cursor-pointer"
                                        >
                                          <Trash2 aria-hidden="true" className="size-4" />
                                        </button>
                                      ) : (
                                        <>
                                          {deckActionKind(deck.role) ? (
                                            <button
                                              type="button"
                                              data-testid={`deck-leave-btn-${deck.id}`}
                                              title={t.value('decks.leave.action')}
                                              aria-label={t.value('decks.leave.action')}
                                              onClick={(e) => promptDeckAction(deck, 'leave', e)}
                                              className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground opacity-60 transition hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-100 cursor-pointer"
                                            >
                                              <LogOut aria-hidden="true" className="size-4" />
                                            </button>
                                          ) : null}
                                        </>
                                      )}
                                    </div>
                                  </div>
                                </>
                              }
                            </View.Fragment>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
              <SelectionBar
                count={selectedDeckIds.value.length}
                onClear={() => (selectedDeckIds.value = [])}
                children={() => (
                  <>
                    <a data-testid="decks-batch-review" href={batchReviewHref.value} className={selectionBarButton}>
                      <CirclePlay aria-hidden="true" /> {t.value('decks.batch_review')}
                    </a>
                    <button
                      type="button"
                      data-testid="decks-batch-export"
                      onClick={() => {
                        batchExportError.value = null;
                        showBatchExport.value = true;
                      }}
                      className={selectionBarButton}
                    >
                      <Download aria-hidden="true" /> {t.value('package.export.short')}
                    </button>
                    <button
                      type="button"
                      data-testid="decks-batch-delete"
                      onClick={openBatchDelete}
                      className={selectionBarButton}
                    >
                      <Trash2 aria-hidden="true" /> {t.value('decks.bulk_delete')}
                    </button>
                  </>
                )}
              />
            </>
          )}
        />{' '}
        <Dialog
          title={t.value('package.export.heading')}
          testId="decks-batch-export-dialog"
          open={showBatchExport.value}
          bind_open={(__next) => {
            showBatchExport.value = __next;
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
              {batchExportError.value ? (
                <p role="alert" className="mt-3 text-sm text-destructive-foreground">
                  {t.value(batchExportError.value)}
                </p>
              ) : null}
              <div className="mt-5 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onclick={() => (showBatchExport.value = false)}
                  children={() => t.value('note_edit.cancel')}
                />
                <Button
                  type="button"
                  testId="decks-batch-export-submit"
                  loading={batchExporting.value}
                  onclick={handleBatchExport}
                  variant="primary"
                  size="lg"
                  children={() => (
                    <>
                      <Download aria-hidden="true" className="size-4" />
                      <span>{t.value('package.batch_export', { count: selectedDeckIds.value.length })}</span>
                    </>
                  )}
                />
              </div>
            </>
          )}
        />{' '}
        <Dialog
          title={t.value('decks.bulk_delete.confirm_title', { count: batchDeleteIDs.value.length })}
          description={t.value('decks.bulk_delete.confirm_desc')}
          testId="decks-batch-delete-dialog"
          open={showBatchDelete.value}
          bind_open={(__next) => {
            showBatchDelete.value = __next;
          }}
          children={() => (
            <>
              {sharedSelectedCount.value > 0 ? (
                <p data-testid="decks-batch-delete-shared-hint" className="mt-3 text-sm text-muted-foreground">
                  {t.value('decks.bulk_delete.shared_hint', { count: sharedSelectedCount.value })}
                </p>
              ) : null}
              {batchDeleteError.value ? (
                <p role="alert" className="mt-3 text-sm text-destructive-foreground">
                  {t.value(batchDeleteError.value)}
                </p>
              ) : null}
              <div className="mt-5 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={batchDeleting.value}
                  onclick={closeBatchDelete}
                  children={() => t.value('note_edit.cancel')}
                />
                <Button
                  type="button"
                  testId="decks-batch-delete-confirm"
                  variant="danger"
                  size="lg"
                  loading={batchDeleting.value}
                  onclick={handleBatchDelete}
                  children={() => (
                    <>
                      <Trash2 aria-hidden="true" className="size-4" />
                      <span>{t.value('decks.bulk_delete.confirm_btn')}</span>
                    </>
                  )}
                />
              </div>
            </>
          )}
        />{' '}
        {showCreateModal.value ? (
          <Dialog
            open={true}
            onOpenChange={(open) => {
              if (!open) closeCreateModal();
            }}
            title={t.value('decks.create.heading')}
            size="lg"
            testId="deck-create-dialog"
            children={() => (
              <form onSubmit={createDeck} className="space-y-4">
                <div>
                  <label htmlFor="deck-name-input" className="block text-sm font-medium text-foreground/80 mb-1">
                    {t.value('decks.create.name')}
                  </label>
                  <input
                    id="deck-name-input"
                    data-testid="deck-create-name"
                    required={true}
                    maxLength={200}
                    placeholder={t.value('decks.create.name_placeholder')}
                    className="field-input text-sm block w-full"
                    value={name.value ?? ''}
                    onInput={(__event) => {
                      name.value = View.inputValue(__event.currentTarget, name.value);
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="deck-desc-input" className="block text-sm font-medium text-foreground/80 mb-1">
                    {t.value('decks.create.description')}
                  </label>
                  <textarea
                    id="deck-desc-input"
                    data-testid="deck-create-description"
                    maxLength={2000}
                    rows={3}
                    placeholder={t.value('decks.create.description_placeholder')}
                    className="field-input text-sm block w-full"
                    value={description.value ?? ''}
                    onInput={(__event) => {
                      description.value = View.inputValue(__event.currentTarget, description.value);
                    }}
                  />
                  <div>
                    <label htmlFor="deck-create-preset" className="block text-sm font-medium text-foreground/80 mb-1">
                      {t.value('decks.create.preset')}
                    </label>
                    <Select
                      testId="deck-create-preset"
                      value={createPresetId.value}
                      placeholder={t.value('decks.preset_default')}
                      onValueChange={(value: string) => (createPresetId.value = value)}
                      options={createPresets.value}
                      class="w-full"
                    />
                    {presetFetchFailed.value ? (
                      <p
                        role="alert"
                        data-testid="deck-create-preset-error"
                        className="mt-1 text-sm text-destructive-foreground"
                      >
                        {t.value('decks.create.preset_failed')}
                      </p>
                    ) : null}
                  </div>
                </div>
                {createError.value ? (
                  <p role="alert" className="text-sm text-destructive-foreground">
                    {t.value(createError.value)}
                  </p>
                ) : null}
                <div className="pt-2 flex items-center justify-end gap-3">
                  <Button
                    variant="outline"
                    size="lg"
                    onclick={closeCreateModal}
                    children={() => t.value('note_edit.cancel')}
                  />
                  <Button
                    type="submit"
                    size="lg"
                    testId="deck-create-submit"
                    loading={creating.value}
                    children={() => <>{t.value('decks.create.submit')}</>}
                  />
                </div>
              </form>
            )}
          />
        ) : null}{' '}
        {visibleDeckAction ? (
          <Dialog
            open={true}
            onOpenChange={(open) => {
              if (!open) closeDeckAction();
            }}
            title={t.value(
              visibleDeckAction.kind === 'delete' ? 'decks.delete.confirm_title' : 'decks.leave.confirm_title',
            )}
            description={t.value(
              visibleDeckAction.kind === 'delete' ? 'decks.delete.confirm_desc' : 'decks.leave.confirm_desc',
              { name: visibleDeckAction.deck.name },
            )}
            testId={visibleDeckAction.kind === 'delete' ? 'deck-delete-dialog' : 'deck-leave-dialog'}
            children={() => (
              <>
                {actionError.value ? (
                  <p role="alert" className="text-sm text-destructive-foreground">
                    {t.value(actionError.value)}
                  </p>
                ) : null}
                <div className="pt-2 flex items-center justify-end gap-3">
                  <Button
                    variant="outline"
                    size="lg"
                    disabled={acting.value}
                    onclick={closeDeckAction}
                    children={() => (
                      <>
                        {t.value(
                          visibleDeckAction.kind === 'delete' ? 'decks.delete.cancel_btn' : 'decks.leave.cancel_btn',
                        )}
                      </>
                    )}
                  />
                  <Button
                    variant={visibleDeckAction.kind === 'delete' ? 'danger' : 'danger-outline'}
                    size="lg"
                    loading={acting.value}
                    onclick={confirmDeckAction}
                    testId={visibleDeckAction.kind === 'delete' ? 'deck-delete-confirm' : 'deck-leave-confirm'}
                    children={() => (
                      <>
                        {visibleDeckAction.kind === 'delete' ? (
                          <Trash2 aria-hidden="true" className="size-4" />
                        ) : (
                          <LogOut aria-hidden="true" className="size-4" />
                        )}
                        <span>
                          {t.value(
                            visibleDeckAction.kind === 'delete'
                              ? 'decks.delete.confirm_btn'
                              : 'decks.leave.confirm_btn',
                          )}
                        </span>
                      </>
                    )}
                  />
                </div>
              </>
            )}
          />
        ) : null}
      </>
    );
  };
});
export default DecksView;
