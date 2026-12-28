import * as View from '../react/view';
import { onMount } from '../react/view';
import { routeStore } from '../router';
import { t } from '../i18n';
import { apiClient, ApiClientError } from '../api';
import type { DeckSettings } from '../api';
import { presetDisplayName } from '../labels';
import Select from '../components/ui/Select';
import Skeleton from '../components/ui/Skeleton';
import Button from '../components/ui/Button';
import Checkbox from '../components/ui/Checkbox';
import { toast } from '../components/ui/toast';
import Page from '../components/ui/Page';
import SettingsSection from '../components/ui/SettingsSection';
import { ChevronLeft, RefreshCw } from 'lucide-react';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialSettings?: DeckSettings | null;
  /** True when embedded in the deck details' "settings" tab: does not render the page-level shell and the back link. */
  embedded?: boolean;
}
type ViewProps = Props;
const DeckSettingsView = View.component<ViewProps>(function DeckSettingsView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialSettings = View.prop(__input, 'initialSettings', () => null);
  const embedded = View.prop(__input, 'embedded', () => false);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const settings = View.state<DeckSettings | null>(initialSettings.value);

  const newPerDay = View.state(initialSettings.value ? String(initialSettings.value.new_per_day) : '');

  const reviewsPerDay = View.state(initialSettings.value ? String(initialSettings.value.reviews_per_day) : '');

  const autoplay = View.state(initialSettings.value ? (initialSettings.value.autoplay ?? true) : true);

  // Preset list: it decides which FSRS parameter set the deck schedules with, so it sits in the same form alongside the daily cap.
  const presets = View.state<Array<{ value: string; label: string }>>([]);

  const presetId = View.state(initialSettings.value ? String(initialSettings.value.preset_id) : '');
  const presetsError = View.state(false);
  const saving = View.state(false);

  // Only holds local validation errors from before submission; request outcomes go through toast.
  const invalid = View.state(false);

  const deckId = View.computed(() => routeStore.value.params.id || '');

  /** Read the caller's own settings and today's quota; denial of access is decided by the server's 403/404, the frontend does not guess permissions. */
  /** The preset list is read once; on failure the current value is kept (saving will not carry preset_id either) and it does not silently switch to another preset. */
  async function loadPresets(): Promise<void> {
    try {
      const response = await apiClient.listPresets();
      presets.value = response.presets.map((item) => ({
        value: String(item.id),
        // The default preset's in-database name is a machine identifier; the display name comes from the language pack (labels.presetDisplayName).
        label: presetDisplayName(item.name, item.is_default, t.value),
      }));
      presetsError.value = false;
    } catch {
      presetsError.value = true;
    }
  }

  async function load(): Promise<void> {
    if (!deckId.value) return;
    void loadPresets();
    loading.value = true;
    loadError.value = null;
    try {
      const data = await apiClient.getDeckSettings(deckId.value);
      settings.value = data;
      newPerDay.value = String(data.new_per_day);
      reviewsPerDay.value = String(data.reviews_per_day);
      autoplay.value = data.autoplay ?? true;
      presetId.value = String(data.preset_id);
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  /** Accepts non-negative integers only; 0 is legal (no limit). Empty string, negative numbers and non-numbers are all stopped on the frontend. */
  function parseCap(raw: string): number | null {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) ? n : null;
  }

  async function save(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    const n = parseCap(newPerDay.value);
    const r = parseCap(reviewsPerDay.value);
    invalid.value = n === null || r === null;
    if (n === null || r === null) return;
    saving.value = true;
    try {
      // preset_id is only submitted when a real preset is selected: omitting it leaves the preset untouched, and an empty string is not a valid preset identifier.
      const data = await apiClient.updateDeckSettings(deckId.value, {
        new_per_day: n,
        reviews_per_day: r,
        ...(presetId.value ? { preset_id: presetId.value } : {}),
        // The setting is deck-wide; the server rejects the field from anyone but the owner, so a member never sends it.
        ...(settings.value?.role === 'owner' ? { autoplay: autoplay.value } : {}),
      });
      settings.value = data;
      newPerDay.value = String(data.new_per_day);
      reviewsPerDay.value = String(data.reviews_per_day);
      autoplay.value = data.autoplay ?? true;
      toast.success(t.value('deck.settings.saved'));
    } catch (err) {
      toast.error(
        t.value(
          err instanceof ApiClientError && err.isForbidden
            ? 'deck.settings.error.forbidden'
            : 'deck.settings.error.failed',
        ),
      );
    } finally {
      saving.value = false;
    }
  }

  /** Display text for the remaining quota: shows "unlimited" when unlimited, never passes 0 off as unlimited. */
  function leftText(left: number, unlimited: boolean): string {
    return unlimited ? t.value('deck.settings.unlimited') : String(left);
  }

  function loadErrorKey(): string {
    if (loadError.value instanceof ApiClientError && loadError.value.isUnauthorized) return 'error.unauthorized';
    if (loadError.value instanceof ApiClientError && loadError.value.isForbidden)
      return 'deck.settings.error.forbidden';
    if (loadError.value instanceof ApiClientError && loadError.value.isNotFound) return 'error.not_found';
    return 'deck.settings.failed';
  }

  onMount(() => {
    if (initialSettings.value === null && initialError.value === null) {
      load();
    }
  });
  return () => {
    const visibleSettings = settings.value;
    return (
      <Page
        embedded={embedded.value}
        testId="deck-settings-view"
        children={() => (
          <>
            {!embedded.value ? (
              <a
                href={['/decks/', encodeURIComponent(deckId.value)].join('')}
                data-testid="deck-settings-back"
                className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
                <span>{t.value('deck.settings.back')}</span>
              </a>
            ) : null}
            {loading.value ? (
              <Skeleton testId="deck-settings-loading" label={t.value('common.loading')} />
            ) : (
              <>
                {loadError.value ? (
                  <div
                    data-testid={
                      loadError.value instanceof ApiClientError && loadError.value.isForbidden
                        ? 'deck-settings-forbidden'
                        : 'deck-settings-failed'
                    }
                    className="py-16 text-center"
                  >
                    <p role="alert" className="text-base font-medium text-foreground">
                      {t.value(loadErrorKey())}
                    </p>
                    <Button
                      type="button"
                      testId="deck-settings-retry"
                      onclick={() => load()}
                      variant="outline"
                      size="lg"
                      class="mt-4"
                      children={() => (
                        <>
                          <RefreshCw aria-hidden="true" className="size-4" />
                          <span>{t.value('common.retry')}</span>
                        </>
                      )}
                    />
                  </div>
                ) : (
                  <>
                    {visibleSettings ? (
                      <>
                        {!embedded.value ? (
                          <h1
                            data-testid="deck-settings-title"
                            className="mb-6 text-2xl font-semibold tracking-tight text-foreground"
                          >
                            {t.value('deck.settings.title')}
                            {': '}
                            {visibleSettings.deck_name}
                          </h1>
                        ) : null}{' '}
                        <div
                          data-testid="deck-note-types-entry"
                          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-5 py-4"
                        >
                          <p className="text-sm text-muted-foreground">{t.value('notetype.settings_hint')}</p>
                          <Button
                            variant="outline"
                            href={`/decks/${encodeURIComponent(deckId.value)}/note-types`}
                            testId="deck-note-types-link"
                            children={() => <span>{t.value('notetype.open')}</span>}
                          />
                        </div>{' '}
                        <form onSubmit={save} data-testid="deck-settings-form">
                          <SettingsSection
                            title={t.value('deck.settings.preset')}
                            description={t.value('deck.settings.preset_hint')}
                            children={() => (
                              <>
                                {presets.value.length > 0 ? (
                                  <Select
                                    testId="deck-settings-preset"
                                    value={presetId.value}
                                    onValueChange={(value) => (presetId.value = value)}
                                    options={presets.value}
                                    ariaLabel={t.value('deck.settings.preset')}
                                    class="max-w-sm"
                                  />
                                ) : null}
                                {presetsError.value ? (
                                  <p className="mt-1.5 text-xs text-destructive-foreground">
                                    {t.value('deck.settings.preset_load_failed')}
                                  </p>
                                ) : null}
                              </>
                            )}
                          />
                          <SettingsSection
                            title={t.value('deck.autoplay.heading')}
                            description={t.value('deck.autoplay.hint')}
                            children={() => (
                              <div data-testid="deck-autoplay-row" className="flex items-start gap-2.5">
                                <Checkbox
                                  testId="deck-settings-autoplay"
                                  checked={autoplay.value}
                                  disabled={visibleSettings.role !== 'owner'}
                                  label={t.value('deck.autoplay.label')}
                                  onCheckedChange={(checked) => (autoplay.value = checked)}
                                />
                                <div>
                                  <p className="text-sm font-medium text-foreground">
                                    {t.value('deck.autoplay.label')}
                                  </p>
                                  {visibleSettings.role !== 'owner' ? (
                                    <p
                                      data-testid="deck-autoplay-owner-only"
                                      className="mt-1.5 text-xs text-muted-foreground"
                                    >
                                      {t.value('deck.autoplay.owner_only')}
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                            )}
                          />
                          <SettingsSection
                            title={t.value('deck.settings.heading')}
                            description={[
                              t.value('deck.settings.personal_hint'),
                              ' ',
                              t.value('deck.settings.unlimited_hint'),
                            ].join('')}
                            children={() => (
                              <>
                                <p data-testid="deck-settings-personal-hint" className="sr-only">
                                  {t.value('deck.settings.personal_hint')}
                                </p>{' '}
                                <div className="grid max-w-xl gap-5 sm:grid-cols-2">
                                  <div>
                                    <label
                                      htmlFor="deck-settings-new"
                                      className="block text-sm font-medium text-foreground"
                                    >
                                      {t.value('deck.settings.new_per_day')}
                                    </label>
                                    <input
                                      id="deck-settings-new"
                                      type="number"
                                      min="0"
                                      step="1"
                                      data-testid="deck-settings-new-per-day"
                                      value={newPerDay.value}
                                      onInput={(event) => (newPerDay.value = event.currentTarget.value)}
                                      className="field-input mt-1.5 block w-full text-sm"
                                    />{' '}
                                    <dl className="mt-1.5 flex gap-3 text-xs text-muted-foreground">
                                      <div className="flex gap-1">
                                        <dt>{t.value('deck.settings.used_today')}</dt>
                                        <dd
                                          data-testid="deck-settings-new-used"
                                          className="tabular-nums text-foreground"
                                        >
                                          {visibleSettings.new_used}
                                        </dd>
                                      </div>
                                      <div className="flex gap-1">
                                        <dt>{t.value('deck.settings.left_today')}</dt>
                                        <dd
                                          data-testid="deck-settings-new-left"
                                          className="tabular-nums text-foreground"
                                        >
                                          {leftText(visibleSettings.new_left, visibleSettings.new_unlimited)}
                                        </dd>
                                      </div>
                                      {visibleSettings.new_extra > 0 && !visibleSettings.new_unlimited ? (
                                        <>
                                          {' '}
                                          <div className="flex gap-1">
                                            <dt>{t.value('deck.settings.extra_today')}</dt>
                                            <dd
                                              data-testid="deck-settings-new-extra"
                                              className="tabular-nums text-foreground"
                                            >
                                              {visibleSettings.new_extra}
                                            </dd>
                                          </div>
                                        </>
                                      ) : null}
                                    </dl>
                                  </div>
                                  <div>
                                    <label
                                      htmlFor="deck-settings-reviews"
                                      className="block text-sm font-medium text-foreground"
                                    >
                                      {t.value('deck.settings.reviews_per_day')}
                                    </label>
                                    <input
                                      id="deck-settings-reviews"
                                      type="number"
                                      min="0"
                                      step="1"
                                      data-testid="deck-settings-reviews-per-day"
                                      value={reviewsPerDay.value}
                                      onInput={(event) => (reviewsPerDay.value = event.currentTarget.value)}
                                      className="field-input mt-1.5 block w-full text-sm"
                                    />
                                    <dl className="mt-1.5 flex gap-3 text-xs text-muted-foreground">
                                      <div className="flex gap-1">
                                        <dt>{t.value('deck.settings.used_today')}</dt>
                                        <dd
                                          data-testid="deck-settings-review-used"
                                          className="tabular-nums text-foreground"
                                        >
                                          {visibleSettings.review_used}
                                        </dd>
                                      </div>
                                      <div className="flex gap-1">
                                        <dt>{t.value('deck.settings.left_today')}</dt>
                                        <dd
                                          data-testid="deck-settings-review-left"
                                          className="tabular-nums text-foreground"
                                        >
                                          {leftText(visibleSettings.review_left, visibleSettings.review_unlimited)}
                                        </dd>
                                      </div>
                                    </dl>
                                  </div>
                                </div>
                              </>
                            )}
                          />
                          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-5">
                            {invalid.value ? (
                              <p
                                role="alert"
                                data-testid="deck-settings-invalid"
                                className="text-sm text-destructive-foreground"
                              >
                                {t.value('deck.settings.error.invalid')}
                              </p>
                            ) : null}
                            <Button
                              type="submit"
                              testId="deck-settings-submit"
                              loading={saving.value}
                              variant="primary"
                              size="lg"
                              children={() => <>{t.value('deck.settings.save')}</>}
                            />
                          </div>
                        </form>
                      </>
                    ) : null}
                  </>
                )}
              </>
            )}
          </>
        )}
      />
    );
  };
});
export default DeckSettingsView;
