import * as View from '../react/view';
import { onMount, onDestroy } from '../react/view';
import { t, localeStore } from '../i18n';
import { formatDateTime } from '../format';
import { timeZoneStore } from '../auth';
import { apiClient, ApiClientError } from '../api';
import Dialog from '../components/ui/Dialog';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';
import Checkbox from '../components/ui/Checkbox';
import HelpTip from '../components/ui/HelpTip';
import Skeleton from '../components/ui/Skeleton';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import { Pencil, Plus, RefreshCw, RotateCcw, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { presetDisplayName } from '../labels';
import EmptyState from '../components/ui/EmptyState';
import type { PresetsResponse, PresetRecord, PresetJob, PresetWriteRequest, OptimizeGate, Deck } from '../api';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: PresetsResponse | null;
}
type ViewProps = Props;
const PresetsView = View.component<ViewProps>(function PresetsView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<PresetsResponse | null>(initialData.value);

  // The create/edit dialog shares one form; formMode decides whether it submits to create or update.
  const formOpen = View.state(false);
  const formMode = View.state<'create' | 'edit'>('create');
  const formTargetId = View.state<string | null>(null);
  const formName = View.state('');
  const formRetention = View.state('0.90');
  const formLearning = View.state('1m,10m');
  const formRelearning = View.state('10m');
  const formMaxInterval = View.state('36500');
  const formFuzz = View.state(true);
  const formSaving = View.state(false);
  const formError = View.state('');

  // The default preset's name is its identity (the server finds it by name), so that field is read-only while editing:
  // making it editable would write a state where "the default preset is no longer called Default", and the server would then add another one under the same name.
  const formNameLocked = View.state(false);

  // In-flight preset operation: id decides which row is disabled, action decides which button on that row spins.
  // Operation results go through toast; gate's "N more to go" is persistent state and is rendered separately by the gate.
  const busy = View.state<{ id: string; action: 'optimize' | 'revert' } | null>(null);
  const busyId = View.computed(() => busy.value?.id ?? null);

  // Linked decks and preset delete state
  const decks = View.state<Deck[]>([]);
  const presetToDelete = View.state<PresetRecord | null>(null);
  const deletingPreset = View.state(false);
  const deletePresetError = View.state('');

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let pollPresetId: string | null = null;
  let pollJobId: string | null = null;

  // Polls can overlap when one status request takes longer than the interval. Only the newest request
  // may write, so a slow "running" answer cannot resurrect a job that a newer answer already finished.
  let pollSequence = 0;

  const presets = View.computed(() => (data.value ? data.value.presets : []));

  /** Read the preset list and the optimization gate; the server fills in the default preset. */
  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      const [pRes, dRes] = await Promise.all([
        apiClient.listPresets(),
        apiClient.getDecks().catch(() => ({ decks: [] })),
      ]);
      data.value = pRes;
      decks.value = dRes.decks;
      resumePolling();
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  function getPresetDecks(presetId: string): Deck[] {
    return decks.value.filter((d) => d.preset_id === presetId);
  }

  function promptDeletePreset(p: PresetRecord): void {
    presetToDelete.value = p;
    deletePresetError.value = '';
  }

  async function confirmDeletePreset(): Promise<void> {
    if (!presetToDelete.value || deletingPreset.value) return;
    deletingPreset.value = true;
    deletePresetError.value = '';
    try {
      const nextData = await apiClient.deletePreset(presetToDelete.value.id);
      data.value = nextData;
      presetToDelete.value = null;
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'preset_in_use') {
        deletePresetError.value = 'presets.delete.in_use';
      } else {
        deletePresetError.value = 'presets.delete.failed';
      }
    } finally {
      deletingPreset.value = false;
    }
  }

  /** Resume polling when a job is in flight after a refresh, so the state of a running task is not lost to the refresh. */
  function resumePolling(): void {
    if (!data.value) return;
    const active = data.value.presets.find((p) => p.job && isActiveJob(p.job));
    if (active && active.job) {
      startPolling(active.id, active.job.id);
    }
  }

  /** Match backend step validation: allow empty entries; otherwise require a positive number with an optional m, min, s, sec, h, hr, or d suffix. */
  function validSteps(spec: string): boolean {
    const trimmed = spec.trim();
    if (trimmed === '') return true;
    for (const rawPart of trimmed.split(',')) {
      const part = rawPart.trim();
      if (part === '') continue;
      const match = part.match(/^(\d+\.?\d*|\.\d+)(m|min|s|sec|h|hr|d)?$/i);
      if (!match) return false;
      if (!(Number(match[1]) > 0)) return false;
    }
    return true;
  }

  /** Parse the form and validate the same way the backend does; returning an i18n key string signals rejection. */
  function parseForm(): PresetWriteRequest | string {
    const name = formName.value.trim();
    if (name === '') return 'presets.form.error.name_required';
    const retention = Number(formRetention.value.trim());
    if (!Number.isFinite(retention) || retention <= 0 || retention >= 1) {
      return 'presets.form.error.retention';
    }
    const maxInterval = Number(formMaxInterval.value.trim());
    if (!Number.isInteger(maxInterval) || maxInterval <= 0 || maxInterval > 36500) {
      return 'presets.form.error.max_interval';
    }
    const learning = formLearning.value.trim();
    const relearning = formRelearning.value.trim();
    if (!validSteps(learning) || !validSteps(relearning)) {
      return 'presets.form.error.steps';
    }
    return {
      name,
      desired_retention: retention,
      learning_steps: learning,
      relearning_steps: relearning,
      maximum_interval_days: maxInterval,
      enable_fuzz: formFuzz.value,
    };
  }

  function openCreate(): void {
    formMode.value = 'create';
    formTargetId.value = null;
    formName.value = '';
    formNameLocked.value = false;
    formRetention.value = '0.90';
    formLearning.value = '1m,10m';
    formRelearning.value = '10m';
    formMaxInterval.value = '36500';
    formFuzz.value = true;
    formError.value = '';
    formOpen.value = true;
  }

  function openEdit(p: PresetRecord): void {
    formMode.value = 'edit';
    formTargetId.value = p.id;
    formName.value = p.name;
    formNameLocked.value = p.is_default;
    formRetention.value = p.desired_retention.toFixed(2);
    formLearning.value = p.learning_steps;
    formRelearning.value = p.relearning_steps;
    formMaxInterval.value = String(p.maximum_interval_days);
    formFuzz.value = p.enable_fuzz;
    formError.value = '';
    formOpen.value = true;
  }

  function closeForm(): void {
    formOpen.value = false;
    formError.value = '';
  }

  async function submitForm(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    formError.value = '';
    const parsed = parseForm();
    if (typeof parsed === 'string') {
      formError.value = parsed;
      return;
    }
    formSaving.value = true;
    try {
      if (formMode.value === 'create') {
        data.value = await apiClient.createPreset(parsed);
      } else if (formTargetId.value !== null) {
        data.value = await apiClient.updatePreset(formTargetId.value, parsed);
      }
      closeForm();
    } catch (err) {
      formError.value = writeErrorKey(err);
    } finally {
      formSaving.value = false;
    }
  }

  /** Trigger optimization: polling starts on success; when below the gate or a job already exists, refresh the gate and show one hint. */
  async function runOptimize(p: PresetRecord): Promise<void> {
    busy.value = { id: p.id, action: 'optimize' };
    try {
      const resp = await apiClient.optimizePreset(p.id);
      applyJob(p.id, resp.job, resp.gate);
      if (resp.job && isActiveJob(resp.job)) {
        startPolling(p.id, resp.job.id);
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'insufficient_reviews') {
        // Below the gate: the gate paragraph renders "N more to go" on refresh, so no extra hint is needed.
        await load();
      } else if (err instanceof ApiClientError && err.code === 'optimize_conflict') {
        await load();
        toast.warning(t.value('presets.optimize.conflict'));
      } else {
        toast.error(t.value('presets.error.failed'));
      }
    } finally {
      busy.value = null;
    }
  }

  /** One-click revert to the default weights; the response is the whole list, and the weight source returns to default with it. */
  async function revertWeights(p: PresetRecord): Promise<void> {
    busy.value = { id: p.id, action: 'revert' };
    try {
      data.value = await apiClient.revertPresetWeights(p.id);
    } catch (err) {
      toast.error(t.value(optimizationErrorKey(err)));
    } finally {
      busy.value = null;
    }
  }

  function startPolling(presetId: string, jobId: string): void {
    stopPolling();
    pollPresetId = presetId;
    pollJobId = jobId;
    pollTimer = setInterval(pollOnce, 2000);
  }

  function stopPolling(): void {
    pollSequence++;
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    pollPresetId = null;
    pollJobId = null;
  }

  async function pollOnce(): Promise<void> {
    if (pollPresetId === null || pollJobId === null) return;
    const sequence = ++pollSequence;
    const presetId = pollPresetId;
    const jobId = pollJobId;
    try {
      const resp = await apiClient.getPresetOptimizeStatus(presetId, jobId);
      if (sequence !== pollSequence) return;
      applyJob(presetId, resp.job, resp.gate);
      if (!resp.job || !isActiveJob(resp.job)) {
        stopPolling();
        // Refresh the whole list in place once done: the weight source and the result summary always come from the same database read.
        await load();
      }
    } catch {
      if (sequence !== pollSequence) return;
      // Polling failures are not silent: show one error hint and stop, so the user can retry manually.
      toast.error(t.value('presets.error.failed'));
      stopPolling();
    }
  }

  /** Update one preset's job and gate in place, without touching the other presets. */
  function applyJob(presetId: string, job: PresetJob | null, nextGate: OptimizeGate): void {
    if (!data.value) return;
    data.value = {
      presets: data.value.presets.map((p) => (p.id === presetId ? { ...p, job, gate: nextGate } : p)),
    };
  }

  function writeErrorKey(err: unknown): string {
    if (err instanceof ApiClientError) {
      switch (err.code) {
        case 'preset_name_required':
          return 'presets.form.error.name_required';
        case 'preset_retention_invalid':
          return 'presets.form.error.retention';
        case 'preset_max_interval_invalid':
          return 'presets.form.error.max_interval';
        case 'preset_steps_invalid':
          return 'presets.form.error.steps';
        case 'invalid_request':
          return 'presets.form.error.invalid_request';
        case 'preset_default_protected':
          return 'presets.form.error.default_protected';
        case 'not_found':
          return 'presets.error.not_found';
        default:
          return 'presets.form.error.save_failed';
      }
    }
    return 'presets.form.error.save_failed';
  }

  function optimizationErrorKey(err: unknown): string {
    if (err instanceof ApiClientError && err.code === 'not_found') return 'presets.error.not_found';
    return 'presets.error.failed';
  }

  function loadErrorKey(): string {
    if (loadError.value instanceof ApiClientError) {
      if (loadError.value.isUnauthorized) return 'error.unauthorized';
      if (loadError.value.isForbidden) return 'error.forbidden';
      if (loadError.value.isNotFound) return 'error.not_found';
    }
    return 'presets.failed';
  }

  function weightsSourceKey(p: PresetRecord): string {
    return p.weights_optimized ? 'presets.weights.source_optimized' : 'presets.weights.source_default';
  }

  function fuzzValueKey(p: PresetRecord): string {
    return p.enable_fuzz ? 'presets.fuzz_on' : 'presets.fuzz_off';
  }

  function isActiveJob(job: PresetJob): boolean {
    return job.status === 'queued' || job.status === 'running';
  }

  function jobStatusKey(status: string): string {
    switch (status) {
      case 'queued':
        return 'presets.optimize.queued';
      case 'running':
        return 'presets.optimize.running';
      case 'succeeded':
        return 'presets.optimize.succeeded';
      case 'failed':
        return 'presets.optimize.failed';
      default:
        return 'presets.optimize.queued';
    }
  }

  function stageKey(stage: string): string {
    switch (stage) {
      case 'read_logs':
        return 'presets.optimize.stage.read_logs';
      case 'training':
        return 'presets.optimize.stage.training';
      case 'writing':
        return 'presets.optimize.stage.writing';
      default:
        return 'presets.optimize.stage.unknown';
    }
  }

  function verdictKey(verdict: string): string {
    switch (verdict) {
      case 'improved':
        return 'presets.optimize.improved';
      case 'not_improved':
        return 'presets.optimize.not_improved';
      case 'insufficient_sample':
        return 'presets.optimize.sample_insufficient';
      default:
        return '';
    }
  }

  /** Render the before/after and the conclusion only when both sides have enough metric samples. */
  function showsFit(verdict: string): boolean {
    return verdict === 'improved' || verdict === 'not_improved';
  }

  function fit(labelKey: string, logLoss: number, rmse: number): string {
    return t.value(labelKey, { logloss: logLoss.toFixed(4), rmse: rmse.toFixed(4) });
  }

  onMount(() => {
    if (initialData.value === null && initialError.value === null) {
      load();
    }
  });

  onDestroy(stopPolling);
  return () => (
    <>
      <Page
        testId="presets-view"
        children={() => (
          <>
            <PageHeader
              title={t.value('presets.heading')}
              testId="presets-heading"
              actions={() => (
                <Button
                  type="button"
                  testId="presets-new"
                  onclick={openCreate}
                  variant="primary"
                  size="lg"
                  children={() => (
                    <>
                      <Plus aria-hidden="true" className="size-4" /> {t.value('presets.new.button')}
                    </>
                  )}
                />
              )}
            />
            {loading.value ? (
              <Skeleton testId="presets-loading" label={t.value('common.loading')} />
            ) : (
              <>
                {loadError.value ? (
                  <div data-testid="presets-failed" className="py-16 text-center">
                    <p role="alert" className="text-base font-medium text-foreground">
                      {t.value(loadErrorKey())}
                    </p>
                    <Button
                      type="button"
                      testId="presets-retry"
                      onclick={load}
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
                    {data.value && presets.value.length === 0 ? (
                      <EmptyState testId="presets-empty" icon={SlidersHorizontal} text={t.value('presets.empty')} />
                    ) : (
                      <>
                        {data.value ? (
                          <div data-testid="presets-list" className="space-y-4">
                            {View.items(presets.value).map((p, __index) => (
                              <View.Fragment key={View.keyFor(p.id)}>
                                {(() => {
                                  const usedBy = getPresetDecks(p.id);
                                  const progress = p.gate.min > 0 ? Math.min(1, p.gate.reviews / p.gate.min) : 1;
                                  return (
                                    <>
                                      {' '}
                                      <article
                                        data-testid={`preset-${p.id}`}
                                        className="overflow-hidden rounded-lg border border-border"
                                      >
                                        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 py-4">
                                          <div className="min-w-0">
                                            <h2
                                              data-testid={`preset-${p.id}-name`}
                                              className="text-base font-semibold text-foreground"
                                            >
                                              {presetDisplayName(p.name, p.is_default, t.value)}
                                            </h2>
                                            <p className="mt-1 text-[13px] text-muted-foreground">
                                              {t.value('presets.used_by_decks')}{' '}
                                              {usedBy.length > 0 ? (
                                                <>
                                                  {View.items(usedBy).map((d, index) => (
                                                    <View.Fragment key={View.keyFor(d.id)}>
                                                      {
                                                        <>
                                                          <a
                                                            href={`/decks/${d.id}`}
                                                            className="text-foreground/80 underline-offset-2 hover:text-foreground hover:underline"
                                                          >
                                                            {d.name}
                                                          </a>
                                                          {index < usedBy.length - 1 ? (
                                                            <span aria-hidden="true">{'、'}</span>
                                                          ) : null}
                                                        </>
                                                      }
                                                    </View.Fragment>
                                                  ))}
                                                </>
                                              ) : (
                                                <span>{t.value('presets.unused')}</span>
                                              )}
                                            </p>
                                          </div>
                                          <div className="flex flex-wrap items-center gap-2">
                                            <Button
                                              type="button"
                                              variant="outline"
                                              size="sm"
                                              testId={`preset-${p.id}-edit`}
                                              onclick={() => openEdit(p)}
                                              children={() => (
                                                <>
                                                  <Pencil aria-hidden="true" className="size-3.5" />{' '}
                                                  {t.value('presets.edit.button')}
                                                </>
                                              )}
                                            />
                                            <Button
                                              type="button"
                                              variant="outline"
                                              size="sm"
                                              testId={`preset-${p.id}-optimize`}
                                              loading={busy.value?.id === p.id && busy.value.action === 'optimize'}
                                              disabled={busyId.value === p.id || !p.gate.eligible}
                                              title={
                                                !p.gate.eligible
                                                  ? t.value('presets.optimize.gate_shortfall', {
                                                      count: p.gate.shortfall,
                                                    })
                                                  : ''
                                              }
                                              onclick={() => runOptimize(p)}
                                              children={() => (
                                                <>
                                                  <Sparkles aria-hidden="true" className="size-3.5" />{' '}
                                                  {t.value('presets.optimize.button')}
                                                </>
                                              )}
                                            />
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="sm"
                                              testId={`preset-${p.id}-revert`}
                                              loading={busy.value?.id === p.id && busy.value.action === 'revert'}
                                              disabled={busyId.value === p.id}
                                              title={t.value('presets.revert.note')}
                                              onclick={() => revertWeights(p)}
                                              children={() => (
                                                <>
                                                  <RotateCcw aria-hidden="true" className="size-3.5" />{' '}
                                                  {t.value('presets.revert.button')}
                                                </>
                                              )}
                                            />
                                            {!p.is_default ? (
                                              <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                testId={`preset-${p.id}-delete`}
                                                disabled={busyId.value === p.id || usedBy.length > 0}
                                                label={t.value('presets.delete.action')}
                                                title={
                                                  usedBy.length > 0
                                                    ? t.value('presets.delete.in_use')
                                                    : t.value('presets.delete.action')
                                                }
                                                onclick={() => promptDeletePreset(p)}
                                                class="size-8 hover:bg-destructive-soft hover:text-destructive-foreground"
                                                children={() => <Trash2 aria-hidden="true" className="size-4" />}
                                              />
                                            ) : null}
                                          </div>
                                        </header>{' '}
                                        <dl className="grid grid-cols-2 border-t border-border sm:grid-cols-4 sm:divide-x sm:divide-border">
                                          <div className="px-5 py-3 max-sm:border-b max-sm:border-r max-sm:border-border">
                                            <dt className="text-xs text-muted-foreground">
                                              {t.value('presets.retention_label')}
                                            </dt>
                                            <dd
                                              data-testid={`preset-${p.id}-retention`}
                                              className="mt-0.5 text-sm font-semibold tabular-nums"
                                            >
                                              {p.desired_retention.toFixed(2)}
                                            </dd>
                                          </div>
                                          <div className="px-5 py-3 max-sm:border-b max-sm:border-border">
                                            <dt className="text-xs text-muted-foreground">
                                              {t.value('presets.max_interval_label')}
                                            </dt>
                                            <dd
                                              data-testid={`preset-${p.id}-max-interval`}
                                              className="mt-0.5 text-sm font-semibold tabular-nums"
                                            >
                                              {p.maximum_interval_days}
                                            </dd>
                                          </div>
                                          <div className="px-5 py-3 max-sm:border-r max-sm:border-border">
                                            <dt className="text-xs text-muted-foreground">
                                              {t.value('presets.fuzz_label')}
                                            </dt>
                                            <dd
                                              data-testid={`preset-${p.id}-fuzz`}
                                              className="mt-0.5 text-sm font-semibold"
                                            >
                                              {t.value(fuzzValueKey(p))}
                                            </dd>
                                          </div>
                                          <div className="px-5 py-3">
                                            <dt className="text-xs text-muted-foreground">
                                              {t.value('presets.weights.heading')}
                                            </dt>
                                            <dd
                                              data-testid={`preset-${p.id}-weights-source`}
                                              className="mt-0.5 text-sm font-semibold"
                                            >
                                              {t.value(weightsSourceKey(p))}
                                            </dd>
                                          </div>
                                        </dl>
                                        {p.weights_optimized_at || p.weights_review_count !== null || p.weights_raw ? (
                                          <div className="space-y-1 border-t border-border px-5 py-3 text-[13px] text-muted-foreground">
                                            <p>
                                              {p.weights_optimized_at ? (
                                                <>
                                                  {t.value('presets.weights.optimized_at', {
                                                    time: formatDateTime(
                                                      p.weights_optimized_at,
                                                      localeStore.value,
                                                      timeZoneStore.value,
                                                    ),
                                                  })}
                                                </>
                                              ) : null}
                                              {p.weights_optimized_at && p.weights_review_count !== null ? (
                                                <span aria-hidden="true">{' · '}</span>
                                              ) : null}
                                              {p.weights_review_count !== null ? (
                                                <>
                                                  {t.value('presets.weights.review_count', {
                                                    count: p.weights_review_count,
                                                  })}
                                                </>
                                              ) : null}
                                            </p>
                                            {p.weights_raw ? (
                                              <details>
                                                <summary className="cursor-pointer text-brand">
                                                  {t.value('presets.weights.raw_label')}
                                                </summary>
                                                <code
                                                  data-testid={`preset-${p.id}-weights-raw`}
                                                  className="mt-2 block max-h-32 overflow-auto rounded-md bg-surface p-3 font-mono text-[11px] break-all text-foreground/80"
                                                >
                                                  {p.weights_raw}
                                                </code>
                                              </details>
                                            ) : null}
                                          </div>
                                        ) : null}{' '}
                                        <div className="space-y-2 border-t border-border bg-surface/60 px-5 py-4">
                                          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[13px]">
                                            <span data-testid={`preset-${p.id}-reviews`} className="text-foreground">
                                              {t.value('presets.reviews.available', { count: p.gate.reviews })}
                                            </span>
                                            <span className="text-muted-foreground">
                                              {t.value('presets.reviews.threshold', { min: p.gate.min })}
                                            </span>
                                          </div>
                                          <div
                                            role="progressbar"
                                            aria-label={t.value('presets.reviews.threshold', { min: p.gate.min })}
                                            aria-valuemin={0}
                                            aria-valuemax={p.gate.min}
                                            aria-valuenow={Math.min(p.gate.reviews, p.gate.min)}
                                            className="h-1.5 overflow-hidden rounded-full bg-muted"
                                          >
                                            <div
                                              className={[
                                                'h-full rounded-full transition-[width] duration-300 ',
                                                p.gate.eligible ? 'bg-success' : 'bg-brand',
                                              ].join('')}
                                              style={{ ...View.style(['width: ', progress * 100, '%'].join('')) }}
                                            />
                                          </div>
                                          <p className="text-xs text-muted-foreground">
                                            {!p.gate.eligible ? (
                                              <span
                                                role="status"
                                                data-testid={`preset-${p.id}-shortfall`}
                                                className="font-medium text-foreground/80"
                                              >
                                                {t.value('presets.optimize.shortfall', { count: p.gate.shortfall })}
                                              </span>
                                            ) : null}{' '}
                                            {t.value('presets.reschedule.note')}
                                          </p>
                                        </div>
                                        {p.job ? (
                                          <section
                                            data-testid={`preset-${p.id}-job`}
                                            className="space-y-2 border-t border-border px-5 py-4"
                                          >
                                            <p data-testid={`preset-${p.id}-status`} className="text-sm font-semibold">
                                              {t.value(jobStatusKey(p.job.status))}
                                            </p>
                                            {p.job.stage ? (
                                              <p
                                                data-testid={`preset-${p.id}-stage`}
                                                className="text-[13px] text-muted-foreground"
                                              >
                                                {t.value(stageKey(p.job.stage))}
                                              </p>
                                            ) : null}
                                            {p.job.error ? (
                                              <p
                                                data-testid={`preset-${p.id}-error`}
                                                className="text-[13px] text-destructive-foreground"
                                              >
                                                {p.job.error}
                                              </p>
                                            ) : null}
                                            {p.job.log_tail ? (
                                              <div>
                                                <p className="text-xs text-muted-foreground">
                                                  {t.value('presets.optimize.log_tail')}
                                                </p>
                                                <pre
                                                  data-testid={`preset-${p.id}-log`}
                                                  className="mt-1.5 max-h-48 overflow-auto rounded-md bg-zinc-950 p-3 font-mono text-[11px] text-zinc-100"
                                                >
                                                  {p.job.log_tail}
                                                </pre>
                                              </div>
                                            ) : null}
                                            {p.job.result && p.job.result.verdict !== 'unavailable' ? (
                                              <div data-testid={`preset-${p.id}-result`} className="space-y-2">
                                                <h3 className="text-xs text-muted-foreground">
                                                  {t.value('presets.optimize.result_title')}
                                                </h3>
                                                <p className="text-[13px] text-muted-foreground">
                                                  {t.value('presets.optimize.result_reviews', {
                                                    count: p.job.result.reviews_used,
                                                  })}
                                                </p>
                                                {showsFit(p.job.result.verdict) ? (
                                                  <>
                                                    <div className="grid grid-cols-1 gap-2 font-mono text-xs sm:grid-cols-2">
                                                      <p
                                                        data-testid={`preset-${p.id}-fit-before`}
                                                        className="rounded-md bg-surface p-2"
                                                      >
                                                        {fit(
                                                          'presets.optimize.result_before',
                                                          p.job.result.fit_before.log_loss,
                                                          p.job.result.fit_before.rmse,
                                                        )}
                                                      </p>
                                                      <p
                                                        data-testid={`preset-${p.id}-fit-after`}
                                                        className="rounded-md bg-surface p-2"
                                                      >
                                                        {fit(
                                                          'presets.optimize.result_after',
                                                          p.job.result.fit_after.log_loss,
                                                          p.job.result.fit_after.rmse,
                                                        )}
                                                      </p>
                                                    </div>
                                                    <p
                                                      data-testid={`preset-${p.id}-verdict`}
                                                      className="text-sm font-medium text-success"
                                                    >
                                                      {t.value(verdictKey(p.job.result.verdict))}
                                                    </p>
                                                  </>
                                                ) : (
                                                  <p
                                                    data-testid={`preset-${p.id}-verdict`}
                                                    className="text-sm font-medium text-warning"
                                                  >
                                                    {t.value(verdictKey(p.job.result.verdict))}
                                                  </p>
                                                )}
                                              </div>
                                            ) : null}
                                          </section>
                                        ) : null}
                                      </article>
                                    </>
                                  );
                                })()}
                              </View.Fragment>
                            ))}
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
      {formOpen.value ? (
        <Dialog
          open={true}
          onOpenChange={(open) => {
            if (!open) closeForm();
          }}
          title={formMode.value === 'create' ? t.value('presets.new.heading') : t.value('presets.edit.heading')}
          size="lg"
          testId="presets-form-dialog"
          children={() => (
            <>
              {formError.value ? (
                <p role="alert" data-testid="presets-form-error" className="text-sm text-destructive-foreground">
                  {t.value(formError.value)}
                </p>
              ) : null}
              <form onSubmit={submitForm} data-testid="presets-form" className="space-y-4">
                <label className="block">
                  <span className="text-sm font-medium text-foreground">{t.value('presets.form.name')}</span>
                  <input
                    type="text"
                    required={true}
                    readOnly={formNameLocked.value}
                    data-testid="presets-form-name"
                    className="field-input text-sm mt-1 block w-full"
                    value={formName.value ?? ''}
                    onInput={(__event) => {
                      formName.value = View.inputValue(__event.currentTarget, formName.value);
                    }}
                  />
                  {formNameLocked.value ? (
                    <span data-testid="presets-form-name-locked" className="mt-1 block text-xs text-muted-foreground">
                      {t.value('presets.form.name_locked')}
                    </span>
                  ) : null}
                </label>{' '}
                <div>
                  <div className="flex items-center gap-1">
                    <label htmlFor="presets-form-retention" className="text-sm font-medium text-foreground">
                      {t.value('presets.form.retention')}
                    </label>
                    <HelpTip
                      testId="presets-form-retention-help"
                      label={t.value('presets.form.retention')}
                      text={t.value('help.presets.retention')}
                    />
                  </div>
                  <input
                    id="presets-form-retention"
                    type="text"
                    inputMode="decimal"
                    required={true}
                    data-testid="presets-form-retention"
                    className="field-input text-sm mt-1 block w-full"
                    value={formRetention.value ?? ''}
                    onInput={(__event) => {
                      formRetention.value = View.inputValue(__event.currentTarget, formRetention.value);
                    }}
                  />
                </div>
                <div>
                  <div className="flex items-center gap-1">
                    <label htmlFor="presets-form-learning-steps" className="text-sm font-medium text-foreground">
                      {t.value('presets.form.learning_steps')}
                    </label>
                    <HelpTip
                      testId="presets-form-learning-steps-help"
                      label={t.value('presets.form.learning_steps')}
                      text={t.value('help.presets.learning_steps')}
                    />
                  </div>
                  <input
                    id="presets-form-learning-steps"
                    type="text"
                    data-testid="presets-form-learning-steps"
                    className="field-input text-sm mt-1 block w-full"
                    value={formLearning.value ?? ''}
                    onInput={(__event) => {
                      formLearning.value = View.inputValue(__event.currentTarget, formLearning.value);
                    }}
                  />
                </div>
                <div>
                  <div className="flex items-center gap-1">
                    <label htmlFor="presets-form-relearning-steps" className="text-sm font-medium text-foreground">
                      {t.value('presets.form.relearning_steps')}
                    </label>
                    <HelpTip
                      testId="presets-form-relearning-steps-help"
                      label={t.value('presets.form.relearning_steps')}
                      text={t.value('help.presets.relearning_steps')}
                    />
                  </div>
                  <input
                    id="presets-form-relearning-steps"
                    type="text"
                    data-testid="presets-form-relearning-steps"
                    className="field-input text-sm mt-1 block w-full"
                    value={formRelearning.value ?? ''}
                    onInput={(__event) => {
                      formRelearning.value = View.inputValue(__event.currentTarget, formRelearning.value);
                    }}
                  />
                </div>
                <div>
                  <div className="flex items-center gap-1">
                    <label htmlFor="presets-form-max-interval" className="text-sm font-medium text-foreground">
                      {t.value('presets.form.max_interval')}
                    </label>
                    <HelpTip
                      testId="presets-form-max-interval-help"
                      label={t.value('presets.form.max_interval')}
                      text={t.value('help.presets.max_interval')}
                    />
                  </div>{' '}
                  <input
                    id="presets-form-max-interval"
                    type="number"
                    min="1"
                    required={true}
                    value={formMaxInterval.value}
                    onInput={(event) => (formMaxInterval.value = event.currentTarget.value)}
                    data-testid="presets-form-max-interval"
                    className="field-input text-sm mt-1 block w-full"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    testId="presets-form-fuzz"
                    label={t.value('presets.form.fuzz')}
                    checked={formFuzz.value}
                    bind_checked={(__next) => {
                      formFuzz.value = __next;
                    }}
                  />
                  <span className="text-sm text-foreground/80">{t.value('presets.form.fuzz')}</span>
                  <HelpTip
                    testId="presets-form-fuzz-help"
                    label={t.value('presets.form.fuzz')}
                    text={t.value('help.presets.fuzz')}
                  />
                </div>
                {formMode.value === 'edit' ? (
                  <p className="text-xs text-muted-foreground">{t.value('presets.form.edit_note')}</p>
                ) : null}
                <div className="flex items-center gap-2 pt-2">
                  <Button
                    type="submit"
                    size="lg"
                    testId="presets-form-submit"
                    loading={formSaving.value}
                    children={() => <>{t.value('presets.form.save')}</>}
                  />
                  <Button
                    variant="outline"
                    size="lg"
                    testId="presets-form-cancel"
                    onclick={closeForm}
                    children={() => <>{t.value('presets.form.cancel')}</>}
                  />
                </div>
              </form>
            </>
          )}
        />
      ) : null}{' '}
      {presetToDelete.value ? (
        <Dialog
          open={true}
          onOpenChange={(open) => {
            if (!open) presetToDelete.value = null;
          }}
          title={t.value('presets.delete.confirm_title')}
          description={t.value('presets.delete.confirm_desc', {
            name: presetToDelete.value
              ? presetDisplayName(presetToDelete.value.name, presetToDelete.value.is_default, t.value)
              : '',
          })}
          testId="preset-delete-dialog"
          children={() => (
            <>
              {deletePresetError.value ? (
                <p role="alert" className="text-sm text-destructive-foreground">
                  {t.value(deletePresetError.value)}
                </p>
              ) : null}
              <div className="pt-2 flex items-center justify-end gap-3">
                <Button
                  variant="outline"
                  size="lg"
                  disabled={deletingPreset.value}
                  onclick={() => (presetToDelete.value = null)}
                  children={() => <>{t.value('presets.delete.cancel_btn')}</>}
                />
                <Button
                  variant="danger"
                  size="lg"
                  loading={deletingPreset.value}
                  onclick={confirmDeletePreset}
                  testId="preset-delete-confirm"
                  children={() => (
                    <>
                      <Trash2 aria-hidden="true" className="size-4" />
                      <span>{t.value('presets.delete.confirm_btn')}</span>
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
});
export default PresetsView;
