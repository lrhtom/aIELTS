import * as View from '../react/view';
import { onMount } from '../react/view';
import { t } from '../i18n';
import { apiClient, ApiClientError } from '../api';
import { authStore } from '../auth';
import type { Deck, DeckPackageImportOptions, PackageImportReport, PresetRecord } from '../api';
import Select from '../components/ui/Select';
import Checkbox from '../components/ui/Checkbox';
import Button from '../components/ui/Button';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import Dropzone from '../components/ui/Dropzone';
import SegmentedControl from '../components/ui/SegmentedControl';
import { toast } from '../components/ui/toast';
import { Upload } from 'lucide-react';
type ViewProps = {};
const ImportView = View.component<ViewProps>(function ImportView(__input) {
  // Import source: a file or a public HTTPS direct link. File by default; both entries share the same set of options below.
  const source = View.state<'file' | 'url'>('file');
  const decks = View.state<Deck[]>([]);
  const presets = View.state<PresetRecord[]>([]);
  const file = View.state<File | null>(null);
  const packageUrl = View.state('');
  const target = View.state('new_deck');
  const deckId = View.state('');
  const presetMode = View.state<'new' | 'reuse' | 'copy'>('new');
  const presetId = View.state('');
  const dryRun = View.state(true);
  const onConflict = View.state<'skip' | 'update' | 'fail'>('update');
  const allowOthersProgress = View.state(false);
  const includeProgress = View.state(false);
  const skipMissingMedia = View.state(false);
  const applyWeights = View.state(false);
  const submitting = View.state(false);

  // Only holds local validation errors from before sending the request; request failures go through toast.
  const errorKey = View.state('');
  const presetErrorKey = View.state('');
  const report = View.state<PackageImportReport | null>(null);
  const reportSection = View.state<HTMLElement | null>(null);

  // Mount flag and input version: state is no longer written after unmount; the input version decides whether an in-flight result is already stale.
  let mounted = true;
  let requestRevision = 0;

  onMount(() => {
    void (async () => {
      try {
        decks.value = (await apiClient.getDecks()).decks;
      } catch {
        /* Falls back to entering the deck id by hand when the list fetch fails. */
      }
      try {
        presets.value = (await apiClient.listPresets()).presets;
      } catch {
        /* Falls back to text input when the preset list fetch fails. */
      }
    })();
    return () => {
      mounted = false;
    };
  });

  /**
   * Once the source or any import option changes, the previous report/error no longer corresponds to the current
   * request and must be cleared, otherwise the UI would present an old import's result as the outcome of this selection.
   * This only reads those inputs and not report/errorKey, so the write cannot trigger itself in turn. It also advances
   * the input version: submission freezes the values at that moment, and any later change invalidates the result of the
   * in-flight request (the request itself still runs with the original payload, it is just no longer written back to the UI).
   */
  View.watch(() => {
    void source.value;
    void packageUrl.value;
    void file.value;
    void target.value;
    void deckId.value;
    void dryRun.value;
    void onConflict.value;
    void allowOthersProgress.value;
    void includeProgress.value;
    void skipMissingMedia.value;
    void applyWeights.value;
    void presetMode.value;
    void presetId.value;
    requestRevision++;
    report.value = null;
    errorKey.value = '';
    presetErrorKey.value = '';
  });

  /**
   * Local criterion: only a parseable https:// direct link is accepted. A missing URL and an unsupported scheme are
   * rejected before the request is sent; such errors should not consume an outbound request, nor depend on a server
   * response before the user can be told.
   */
  function isHttpsUrl(raw: string): boolean {
    try {
      return new URL(raw).protocol === 'https:';
    } catch {
      return false;
    }
  }

  /**
   * Map the stable code to a language pack key. The backend only returns an English code/message, and the UI never
   * shows its English text directly; URL-only codes and file import codes are listed separately, and the over-limit
   * case reuses the same "size/quota" copy.
   */
  function importErrorKey(err: unknown): string {
    if (!(err instanceof ApiClientError)) return 'package.error.failed';
    switch (err.code) {
      case 'unauthorized':
        return 'error.unauthorized';
      case 'insufficient_role':
      case 'forbidden':
        return 'error.forbidden';
      case 'deck_import_url_invalid':
        return 'package.error.url_invalid';
      case 'deck_import_url_blocked':
        return 'package.error.url_blocked';
      case 'deck_import_url_fetch_failed':
        return 'package.error.url_fetch_failed';
      case 'deck_import_url_not_package':
        return 'package.error.url_not_package';
      case 'package_too_large':
      case 'media_quota_exceeded':
        return 'package.error.too_large';
      case 'deck_import_busy':
        return 'import.busy.refused';
      case 'package_unknown_kind':
      case 'package_bad_format':
      case 'package_deck_meta_invalid':
      case 'package_unsafe_entry':
        return 'package.error.invalid';
      default:
        return err.status === 413 ? 'package.error.too_large' : 'package.error.failed';
    }
  }

  async function submit(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    if (submitting.value) return; // Until the in-flight request lands, repeated triggering (double click/Enter) does not send a second one.
    if (source.value === 'file') {
      if (!file.value) {
        errorKey.value = 'package.error.file_required';
        return;
      }
    } else {
      const raw = packageUrl.value.trim();
      if (!raw) {
        errorKey.value = 'package.error.url_required';
        return;
      }
      if (!isHttpsUrl(raw)) {
        errorKey.value = 'package.error.url_scheme';
        return;
      }
    }
    if (target.value !== 'new_deck' && presetId.value) {
      presetErrorKey.value = 'package.error.preset_target_conflict';
      errorKey.value = presetErrorKey.value;
      return;
    }
    if (target.value === 'into_deck' && !deckId.value) {
      errorKey.value = 'package.error.target_required';
      return;
    }
    if ((presetMode.value === 'reuse' || presetMode.value === 'copy') && applyWeights.value) {
      presetErrorKey.value = 'package.error.preset_weights_conflict';
      errorKey.value = presetErrorKey.value;
      return;
    }
    if (presetMode.value === 'reuse' || presetMode.value === 'copy') {
      if (!presetId.value) {
        presetErrorKey.value = 'package.error.preset_required';
        errorKey.value = presetErrorKey.value;
        return;
      }
      if (presets.value.length > 0 && !presets.value.some((p) => p.id === presetId.value)) {
        presetErrorKey.value = 'package.error.preset_foreign';
        errorKey.value = presetErrorKey.value;
        return;
      }
    }
    // Freeze this request's inputs: the payload is sent from this snapshot, and the result is only written back when the input version is unchanged.
    const revision = requestRevision;
    const requestSource = source.value;
    const requestFile = file.value;
    const requestUrl = packageUrl.value.trim();
    const options: DeckPackageImportOptions = {
      target: target.value === 'new_deck' ? 'new_deck' : `into_deck:${deckId.value}`,
      dryRun: dryRun.value,
      onConflict: onConflict.value,
      allowOthersProgress: authStore.value.user?.role === 'admin' && allowOthersProgress.value,
      skipMissingMedia: skipMissingMedia.value,
      // The in-package weight is only used for a newly created deck's preset; the server ignores it when merging into an existing deck, so no checkbox is sent from here either.
      applyWeights: target.value === 'new_deck' && presetMode.value === 'new' && applyWeights.value,
      presetMode: presetMode.value,
      ...(presetMode.value === 'reuse' || presetMode.value === 'copy' ? { presetId: presetId.value } : {}),
      ...(includeProgress.value ? { includeProgress: true } : {}),
    };
    submitting.value = true;
    errorKey.value = '';
    presetErrorKey.value = '';
    report.value = null;
    try {
      const result =
        requestSource === 'file'
          ? await apiClient.importDeckPackage(requestFile!, options)
          : await apiClient.importDeckPackageURL(requestUrl, options);
      // The inputs changed (source/options/URL) or the view unmounted: this result no longer matches the current selection, discard it.
      if (!mounted || revision !== requestRevision) return;
      report.value = result;
      notifyResult(result);
    } catch (err) {
      if (!mounted || revision !== requestRevision) return;
      if (err instanceof ApiClientError && err.code === 'preset_selection_invalid') {
        presetErrorKey.value = 'error.preset_selection_invalid';
        errorKey.value = presetErrorKey.value;
      } else {
        toast.error(t.value(importErrorKey(err)));
      }
    } finally {
      // The request itself has finished: as long as it is still mounted, release the submit lock so the user can submit again with a new selection.
      if (mounted) submitting.value = false;
    }
  }

  /**
   * The report area sits below the form, and in a long form the user will not see the result without scrolling down, so
   * a light toast is raised once it lands successfully, with a button that jumps to the report area. When some entries
   * were not imported it uses the warning style, so the user does not take a partial failure for complete success.
   */
  function notifyResult(value: PackageImportReport): void {
    const message = value.dry_run
      ? t.value('package.toast.dry_run_done')
      : t.value('package.toast.import_done', { created: value.notes_created, updated: value.notes_updated });
    const options = {
      description: value.errors.length
        ? t.value('package.toast.entries_failed', { count: value.errors.length })
        : undefined,
      action: {
        label: t.value('package.toast.view_report'),
        onClick: () => reportSection.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      },
    };
    if (value.errors.length) toast.warning(message, options);
    else toast.success(message, options);
  }

  function targetLabel(raw: string): string {
    if (raw === 'new_deck') return t.value('package.import.new_deck');
    // When merging into an existing deck the server writes into_deck:<deck id>, and the deck id is shown on a separate line.
    if (raw === 'into_deck' || raw.startsWith('into_deck:')) return t.value('package.import.into_deck');
    return raw;
  }

  function reportRows(value: PackageImportReport): Array<[string, number | string]> {
    return [
      // The target is the server's stable value (new_deck / into_deck); for display it is swapped for the same copy as the form options.
      ['package.report.target', targetLabel(value.target)],
      ['package.report.dry_run', value.dry_run ? 1 : 0],
      ['package.report.deck_id', value.deck_id ?? '—'],
      ['package.report.notes_created', value.notes_created],
      ['package.report.notes_updated', value.notes_updated],
      ['package.report.notes_skipped', value.notes_skipped],
      // The cards generated from those notes are not listed: the interface calls a note a card, so a second
      // "cards" count would read as the same thing counted twice. The API still reports cards_created.
      ['package.report.media_new', value.media_new],
      ['package.report.media_missing', value.media_missing],
      ['package.report.progress_applied', value.progress_applied],
      ['package.report.progress_skipped', value.progress_skipped],
      ['package.report.progress_discarded', value.progress_discarded ? 1 : 0],
      ['package.report.states_skipped', value.states_skipped ?? 0],
      ['package.report.states_discarded', value.states_discarded ?? 0],
      ['package.report.reviews_applied', value.reviews_applied ?? 0],
      ['package.report.reviews_skipped', value.reviews_skipped ?? 0],
      ['package.report.reviews_discarded', value.reviews_discarded ?? 0],
      ['package.report.weights_applied', value.weights_applied ? 1 : 0],
      ['package.report.weights_discarded', value.weights_discarded ? 1 : 0],
      ['package.report.weights_invalid', value.weights_invalid ? 1 : 0],
      ...(value.cards_skipped > 0 ? [['package.report.cards_skipped', value.cards_skipped] as [string, number]] : []),
      ...(value.answer_specs_missing > 0
        ? [['package.report.answer_specs_missing', value.answer_specs_missing] as [string, number]]
        : []),
      ...(value.deck_config_skipped ? [['package.report.deck_config_skipped', 1] as [string, number]] : []),
      ['package.report.match_rule', value.match_rule || '—'],
    ];
  }
  return () => (
    <Page
      children={() => (
        <>
          <PageHeader title={t.value('package.import.title')} description={t.value('package.import.intro')} />
          <form onSubmit={submit} className="space-y-6">
            <div className="space-y-2">
              <span id="import-source-label" className="block text-sm font-medium">
                {t.value('package.source.label')}
              </span>
              <SegmentedControl
                testId="import-source"
                ariaLabel={t.value('package.source.label')}
                value={source.value}
                onValueChange={(value) => (source.value = value as typeof source.value)}
                options={[
                  { value: 'file', label: t.value('package.source.file') },
                  { value: 'url', label: t.value('package.source.url') },
                ]}
              />
            </div>
            {source.value === 'file' ? (
              <div className="space-y-2">
                <span className="block text-sm font-medium">{t.value('package.import.file')}</span>{' '}
                <Dropzone
                  testId="import-file"
                  accept=".zip,.apkg"
                  hint={t.value('dropzone.import_hint')}
                  file={file.value}
                  bind_file={(__next) => {
                    file.value = __next;
                  }}
                />
              </div>
            ) : (
              <label className="block text-sm font-medium">
                {t.value('package.import.url')}{' '}
                <input
                  data-testid="import-url"
                  type="text"
                  inputMode="url"
                  placeholder={t.value('package.import.url_placeholder')}
                  value={packageUrl.value}
                  onInput={(e) => (packageUrl.value = e.currentTarget.value)}
                  className="field-input text-sm mt-2 block w-full"
                />
                <span className="mt-1.5 block text-xs font-normal text-muted-foreground">
                  {t.value('package.import.url_help')}
                </span>
              </label>
            )}
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block text-sm font-medium">
                {t.value('package.import.target')}{' '}
                <Select
                  testId="package-import-target"
                  value={target.value}
                  onValueChange={(value) => (target.value = value as typeof target.value)}
                  options={[
                    { value: 'new_deck', label: t.value('package.import.new_deck') },
                    { value: 'into_deck', label: t.value('package.import.into_deck') },
                  ]}
                  class="mt-2"
                />
              </label>
              {target.value === 'into_deck' ? (
                <label className="block text-sm font-medium">
                  {t.value('package.import.deck')}{' '}
                  {decks.value.length ? (
                    <Select
                      testId="package-import-deck"
                      placeholder={t.value('package.import.choose_deck')}
                      options={decks.value.map((deck) => ({ value: String(deck.id), label: deck.name }))}
                      class="mt-2"
                      value={deckId.value}
                      bind_value={(__next) => {
                        deckId.value = __next;
                      }}
                    />
                  ) : (
                    <input
                      type="text"
                      className="field-input text-sm mt-2 block w-full"
                      value={deckId.value ?? ''}
                      onInput={(__event) => {
                        deckId.value = View.inputValue(__event.currentTarget, deckId.value);
                      }}
                    />
                  )}
                </label>
              ) : null}
              <label className="block text-sm font-medium">
                {t.value('package.import.conflict')}{' '}
                <Select
                  testId="package-import-conflict"
                  value={onConflict.value}
                  onValueChange={(value) => (onConflict.value = value as typeof onConflict.value)}
                  options={[
                    { value: 'update', label: t.value('package.import.update') },
                    { value: 'skip', label: t.value('package.import.skip') },
                    { value: 'fail', label: t.value('package.import.fail') },
                  ]}
                  class="mt-2"
                />
              </label>
              <label className="block text-sm font-medium">
                {t.value('package.import.preset_mode')}{' '}
                <Select
                  testId="package-import-preset-mode"
                  value={presetMode.value}
                  onValueChange={(value) => (presetMode.value = value as typeof presetMode.value)}
                  options={[
                    { value: 'new', label: t.value('package.import.preset_mode_new') },
                    { value: 'reuse', label: t.value('package.import.preset_mode_reuse') },
                    { value: 'copy', label: t.value('package.import.preset_mode_copy') },
                  ]}
                  class="mt-2"
                />
              </label>
              {presetMode.value === 'reuse' || presetMode.value === 'copy' ? (
                <label className="block text-sm font-medium">
                  {t.value('package.import.preset')}{' '}
                  {presets.value.length ? (
                    <Select
                      testId="package-import-preset"
                      placeholder={t.value('package.import.choose_preset')}
                      options={presets.value.map((preset) => ({ value: String(preset.id), label: preset.name }))}
                      class="mt-2"
                      value={presetId.value}
                      bind_value={(__next) => {
                        presetId.value = __next;
                      }}
                    />
                  ) : (
                    <input
                      type="text"
                      data-testid="package-import-preset-input"
                      className="field-input text-sm mt-2 block w-full"
                      value={presetId.value ?? ''}
                      onInput={(__event) => {
                        presetId.value = View.inputValue(__event.currentTarget, presetId.value);
                      }}
                    />
                  )}
                  {presetErrorKey.value ? (
                    <p
                      role="alert"
                      data-testid="package-import-preset-error"
                      className="mt-1.5 text-sm text-destructive-foreground"
                    >
                      {t.value(presetErrorKey.value)}
                    </p>
                  ) : null}
                </label>
              ) : (
                <>
                  {presetErrorKey.value ? (
                    <div className="sm:col-span-2 lg:col-span-3">
                      <p
                        role="alert"
                        data-testid="package-import-preset-error"
                        className="text-sm text-destructive-foreground"
                      >
                        {t.value(presetErrorKey.value)}
                      </p>
                    </div>
                  ) : null}
                </>
              )}
            </div>
            <div className="space-y-3 text-sm">
              <label className="flex items-center gap-2">
                <Checkbox
                  label={t.value('package.import.dry_run')}
                  checked={dryRun.value}
                  bind_checked={(__next) => {
                    dryRun.value = __next;
                  }}
                />
                {t.value('package.import.dry_run')}
              </label>
              <label className="flex items-center gap-2">
                <Checkbox
                  testId="package-import-include-progress"
                  label={t.value('package.import.include_progress')}
                  checked={includeProgress.value}
                  bind_checked={(__next) => {
                    includeProgress.value = __next;
                  }}
                />
                {t.value('package.import.include_progress')}
              </label>
              {authStore.value.user?.role === 'admin' ? (
                <label className="flex items-center gap-2">
                  <Checkbox
                    label={t.value('package.import.allow_progress')}
                    checked={allowOthersProgress.value}
                    bind_checked={(__next) => {
                      allowOthersProgress.value = __next;
                    }}
                  />
                  {t.value('package.import.allow_progress')}
                </label>
              ) : null}
              <label className="flex items-center gap-2">
                <Checkbox
                  label={t.value('package.import.skip_media')}
                  checked={skipMissingMedia.value}
                  bind_checked={(__next) => {
                    skipMissingMedia.value = __next;
                  }}
                />
                {t.value('package.import.skip_media')}
              </label>
              {target.value === 'new_deck' && presetMode.value === 'new' ? (
                <label className="flex items-center gap-2">
                  <Checkbox
                    testId="package-import-apply-weights"
                    label={t.value('package.import.apply_weights')}
                    checked={applyWeights.value}
                    bind_checked={(__next) => {
                      applyWeights.value = __next;
                    }}
                  />
                  {t.value('package.import.apply_weights')}
                </label>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
              <Button
                type="submit"
                size="lg"
                testId="import-submit"
                loading={submitting.value}
                children={() => (
                  <>
                    <Upload aria-hidden="true" className="size-4" />
                    <span>{t.value(dryRun.value ? 'package.import.submit_dry' : 'package.import.submit')}</span>
                  </>
                )}
              />
              {errorKey.value ? (
                <p role="alert" className="text-sm text-destructive-foreground">
                  {t.value(errorKey.value)}
                </p>
              ) : null}
            </div>
          </form>
          {report.value ? (
            <section
              aria-live="polite"
              className="mt-10 scroll-mt-6 border-t border-border pt-6 animate-in fade-in-0 slide-in-from-bottom-1 duration-200"
              ref={View.refFor(__input, 'reportSection', (__node) => {
                reportSection.value = __node;
              })}
            >
              <h2 className="text-base font-semibold">{t.value('package.report.heading')}</h2>
              <dl className="mt-4 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                {View.items(reportRows(report.value)).map(([key, value], __index) => (
                  <View.Fragment key={View.keyFor(key)}>
                    {
                      <div className="flex justify-between gap-3 border-b border-border py-2">
                        <dt className="text-muted-foreground">{t.value(key)}</dt>
                        <dd className="font-medium tabular-nums">
                          {key.endsWith('dry_run') ||
                          key.endsWith('progress_discarded') ||
                          key.endsWith('deck_config_skipped') ||
                          key.startsWith('package.report.weights_')
                            ? t.value(value ? 'package.value.yes' : 'package.value.no')
                            : value}
                        </dd>
                      </div>
                    }
                  </View.Fragment>
                ))}
              </dl>
              {report.value.errors.length ? (
                <>
                  <h3 className="mt-5 text-sm font-semibold">{t.value('package.report.errors')}</h3>
                  <ul className="mt-2 list-disc pl-5 text-sm">
                    {View.items(report.value.errors).map((item, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <li>
                            {item.entry}
                            {': '}
                            {item.reason}
                          </li>
                        }
                      </View.Fragment>
                    ))}
                  </ul>
                </>
              ) : null}
              {report.value.missing_media?.length ? (
                <>
                  <h3 className="mt-5 text-sm font-semibold">{t.value('import.apkg.missing_media')}</h3>
                  <ul className="mt-2 list-disc pl-5 text-sm">
                    {View.items(report.value.missing_media).map((item, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>{<li>{item}</li>}</View.Fragment>
                    ))}
                  </ul>
                </>
              ) : null}
              {report.value.unplayable_video?.length ? (
                <>
                  <h3 className="mt-5 text-sm font-semibold">{t.value('import.apkg.unplayable_video')}</h3>
                  <ul className="mt-2 list-disc pl-5 text-sm">
                    {View.items(report.value.unplayable_video).map((item, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>{<li>{item}</li>}</View.Fragment>
                    ))}
                  </ul>
                </>
              ) : null}
              {report.value.external_assets?.length ? (
                <>
                  <h3 className="mt-5 text-sm font-semibold">{t.value('import.apkg.external_assets')}</h3>
                  <ul className="mt-2 list-disc pl-5 text-sm">
                    {View.items(report.value.external_assets).map((item, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>{<li>{item}</li>}</View.Fragment>
                    ))}
                  </ul>
                </>
              ) : null}
              {report.value.latex_missing_images?.length ? (
                <>
                  <h3 className="mt-5 text-sm font-semibold">{t.value('import.apkg.latex_missing_images')}</h3>
                  <ul className="mt-2 list-disc pl-5 text-sm">
                    {View.items(report.value.latex_missing_images).map((item, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>{<li>{item}</li>}</View.Fragment>
                    ))}
                  </ul>
                </>
              ) : null}
              {report.value.reserved_prefix_fields?.length ? (
                <div
                  data-testid="package-report-reserved-prefix"
                  className="mt-5 rounded-md border border-amber-500/20 bg-amber-500/10 p-4 text-sm"
                >
                  <p className="font-medium text-amber-900 dark:text-amber-200">
                    {report.value.reserved_prefix_notice || t.value('package.report.reserved_prefix_notice')}
                  </p>
                  <ul className="mt-2 list-disc pl-5 text-sm text-amber-800 dark:text-amber-300">
                    {View.items(report.value.reserved_prefix_fields).map((fieldName, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>{<li>{fieldName}</li>}</View.Fragment>
                    ))}
                  </ul>
                </div>
              ) : null}
              {report.value.dry_run ? (
                <p className="mt-4 text-sm text-warning">{t.value('package.report.preview_notice')}</p>
              ) : null}
            </section>
          ) : null}
        </>
      )}
    />
  );
});
export default ImportView;
