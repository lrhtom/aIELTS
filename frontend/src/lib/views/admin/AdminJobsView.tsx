import * as View from '../../react/view';
import { askConfirm } from '../../components/ui/confirm';
import Page from '../../components/ui/Page';
import { onDestroy, onMount, untrack } from '../../react/view';
import { t, localeStore } from '../../i18n';
import { apiClient, ApiClientError } from '../../api';
import type { AdminJobsResponse, AdminJob, AdminTask, AdminTasksResponse } from '../../api';
import AdminNav from './AdminNav';
import PageHeader from '../../components/ui/PageHeader';
import Pager from '../../components/ui/Pager';
import Badge from '../../components/ui/Badge';
import Select from '../../components/ui/Select';
import { toast } from '../../components/ui/toast';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import { CircleStop, ListChecks, Play, RefreshCw, Timer } from 'lucide-react';
import EmptyState from '../../components/ui/EmptyState';
import { formatDuration, formatNumber } from '../../format';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminJobsResponse | null;
  initialTasks?: AdminTasksResponse | null;
  initialTasksError?: ApiClientError | Error | null;
}
type ViewProps = Props;
const AdminJobsView = View.component<ViewProps>(function AdminJobsView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);
  const initialTasks = View.prop(__input, 'initialTasks', () => null);
  const initialTasksError = View.prop(__input, 'initialTasksError', () => null);

  /** The periodic task kinds the server knows, in its order; the history filter offers them after `optimize`. */
  const taskKinds = ['retention', 'media_gc', 'reminder', 'digest', 'mail_delivery'];

  /** While a task runs or waits to start, the overview is reloaded this often, so its finished round shows up. */
  const pollMs = 3000;

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminJobsResponse | null>(initialData.value);

  const tasks = View.state<AdminTask[] | null>(initialTasks.value?.tasks ?? null);

  const tasksError = View.state<ApiClientError | Error | null>(initialTasksError.value);
  const kindFilter = View.state('');
  const notice = View.state('');
  const actionError = View.state('');
  const starting = View.state<string | null>(null);

  const busy = View.computed(() => (tasks.value ?? []).some((task) => task.running || task.pending));

  function statusLabel(status: string): string {
    return t.value('admin.jobs.status.' + status);
  }

  function kindLabel(kind: string): string {
    return t.value('admin.jobs.kind.' + kind);
  }

  function triggerLabel(trigger: string): string {
    return t.value('admin.jobs.trigger.' + trigger);
  }

  function stageLabel(stage: string | null): string {
    return stage ? t.value('admin.jobs.stage.' + stage) : t.value('admin.jobs.stage.unknown');
  }

  function statusVariant(status: string): 'danger' | 'success' | 'info' | 'neutral' {
    if (status === 'failed') return 'danger';
    if (status === 'succeeded') return 'success';
    if (status === 'running') return 'info';
    return 'neutral';
  }

  function intervalLabel(seconds: number): string {
    return t.value('admin.jobs.interval', { duration: formatDuration(seconds * 1000, localeStore.value, 'long') });
  }

  /**
   * The action counts of a round as labelled numbers, in the server's key order and without zeros; null when the
   * round did nothing, which the page shows as "nothing to do" rather than as an empty cell.
   */
  function summaryText(summary: Record<string, number> | null): string | null {
    const parts = Object.entries(summary ?? {})
      .filter(([, value]) => value > 0)
      .map(([key, value]) =>
        t.value('admin.jobs.summary.item', {
          label: t.value('admin.jobs.summary.' + key),
          value: formatNumber(value, localeStore.value),
        }),
      );
    return parts.length > 0 ? parts.join(' · ') : null;
  }

  function loadErrorKey(err: ApiClientError | Error | null, fallback: string): string {
    if (err instanceof ApiClientError && (err.isUnauthorized || err.status === 403)) {
      return 'admin.error.forbidden';
    }
    return fallback;
  }

  function cancelErrorKey(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    const map: Record<string, string> = {
      not_running: 'admin.jobs.notice.not_running',
      invalid_job: 'admin.jobs.notice.invalid_job',
      unavailable: 'admin.jobs.notice.unavailable',
      failed: 'admin.jobs.notice.failed',
    };
    return map[code] || 'admin.jobs.notice.failed';
  }

  function runErrorKey(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    const map: Record<string, string> = {
      already_running: 'admin.jobs.notice.already_running',
      invalid_task: 'admin.jobs.notice.invalid_task',
      unavailable: 'admin.jobs.notice.run_unavailable',
    };
    return map[code] || 'admin.jobs.notice.run_failed';
  }

  async function load(page = 1): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminJobs({ page, kind: kindFilter.value || undefined });
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  async function loadTasks(): Promise<void> {
    try {
      tasks.value = (await apiClient.getAdminTasks()).tasks;
      tasksError.value = null;
    } catch (err) {
      tasksError.value = err instanceof Error ? err : new Error(String(err));
    }
  }

  async function cancel(job: AdminJob): Promise<void> {
    notice.value = '';
    actionError.value = '';
    if (!(await askConfirm({ title: t.value('admin.jobs.confirm_cancel'), destructive: true }))) return;
    try {
      await apiClient.cancelAdminJob(job.id);
      notice.value = 'admin.jobs.notice.cancelled';
      await load(data.value?.page ?? 1);
    } catch (err) {
      actionError.value = cancelErrorKey(err);
    }
  }

  async function runNow(task: AdminTask): Promise<void> {
    starting.value = task.kind;
    try {
      const accepted = await apiClient.runAdminTask(task.kind);
      tasks.value = (tasks.value ?? []).map((item) => (item.kind === accepted.kind ? accepted : item));
      toast.success(t.value('admin.jobs.notice.run_started', { task: kindLabel(task.kind) }));
    } catch (err) {
      toast.error(t.value(runErrorKey(err)));
      await loadTasks();
    } finally {
      starting.value = null;
    }
  }

  function changeKind(next: string): void {
    kindFilter.value = next;
    load(1);
  }

  // Polling runs only while some task is busy. When the last busy task finishes, the history is reloaded too,
  // because the finished round may have added a row.
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let wasBusy = false;

  View.watch(() => {
    const active = busy.value;
    if (active && pollTimer === null) {
      pollTimer = setInterval(() => {
        loadTasks();
      }, pollMs);
    } else if (!active && pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (wasBusy && !active) {
      untrack(() => load(data.value?.page ?? 1));
    }
    wasBusy = active;
  });

  onDestroy(() => {
    if (pollTimer !== null) clearInterval(pollTimer);
  });

  onMount(() => {
    if (initialData.value === null && initialError.value === null) {
      load(1);
    }
    if (initialTasks.value === null && initialTasksError.value === null) {
      loadTasks();
    }
  });

  // Operation results are reported with a toast, not inserted as a banner at the top of the page.
  View.watch(() => {
    if (notice.value) {
      toast.success(t.value(notice.value));
      notice.value = '';
    }
  });

  View.watch(() => {
    if (actionError.value) {
      toast.error(t.value(actionError.value));
      actionError.value = '';
    }
  });
  return () => (
    <Page
      testId="admin-jobs"
      children={() => (
        <>
          <AdminNav />
          <PageHeader title={t.value('admin.jobs.heading')} testId="admin-jobs-title" />
          <section data-testid="admin-jobs-tasks" aria-labelledby="admin-jobs-tasks-heading" className="mb-10">
            <h2 id="admin-jobs-tasks-heading" className="text-base font-semibold text-foreground">
              {t.value('admin.jobs.tasks.heading')}
            </h2>
            <p className="mt-1 mb-4 text-sm text-muted-foreground">{t.value('admin.jobs.tasks.intro')}</p>
            {tasksError.value ? (
              <div data-testid="admin-jobs-tasks-failed" className="py-10 text-center">
                <p role="alert" className="font-medium text-foreground">
                  {t.value(loadErrorKey(tasksError.value, 'admin.jobs.tasks.load_failed'))}
                </p>
                <Button
                  type="button"
                  testId="admin-jobs-tasks-retry"
                  onclick={() => loadTasks()}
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
                {tasks.value === null ? (
                  <Skeleton testId="admin-jobs-tasks-loading" label={t.value('common.loading')} lines={3} />
                ) : (
                  <>
                    {tasks.value.length === 0 ? (
                      <EmptyState
                        testId="admin-jobs-tasks-empty"
                        icon={Timer}
                        text={t.value('admin.jobs.tasks.empty')}
                      />
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-border">
                        <table className="w-full min-w-[860px] text-left text-sm">
                          <thead className="border-b border-border bg-surface text-xs text-muted-foreground">
                            <tr>
                              <th className="px-4 py-2.5 font-medium">{t.value('admin.jobs.col.task')}</th>
                              <th className="px-4 py-2.5 font-medium">{t.value('admin.jobs.col.interval')}</th>
                              <th className="px-4 py-2.5 font-medium">{t.value('admin.jobs.col.last_run')}</th>
                              <th className="px-4 py-2.5 font-medium">{t.value('admin.jobs.col.next_run')}</th>
                              <th className="w-32 px-4 py-2.5">
                                <span className="sr-only">{t.value('admin.jobs.col.actions')}</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {View.items(tasks.value).map((task, __index) => (
                              <View.Fragment key={View.keyFor(task.kind)}>
                                {(() => {
                                  const last = task.last;
                                  const lastSummary = last ? summaryText(last.summary) : null;
                                  return (
                                    <tr data-testid={['admin-jobs-task-', task.kind].join('')}>
                                      <td className="max-w-sm px-4 py-2.5 align-top">
                                        <div className="font-medium text-foreground">{kindLabel(task.kind)}</div>
                                        <div className="mt-0.5 text-xs text-muted-foreground">
                                          {t.value('admin.jobs.task_desc.' + task.kind)}
                                        </div>
                                      </td>
                                      <td className="whitespace-nowrap px-4 py-2.5 align-top text-muted-foreground">
                                        {intervalLabel(task.interval_seconds)}
                                      </td>
                                      <td
                                        data-testid={['admin-jobs-task-last-', task.kind].join('')}
                                        className="max-w-xs px-4 py-2.5 align-top"
                                      >
                                        {last ? (
                                          <>
                                            <div className="flex flex-wrap items-center gap-2">
                                              <Badge
                                                variant={statusVariant(last.status)}
                                                children={() => statusLabel(last.status)}
                                              />
                                              <span className="tabular-nums text-xs text-muted-foreground">
                                                {last.finished_at}
                                              </span>
                                              {last.trigger === 'manual' ? (
                                                <span className="text-xs text-muted-foreground">
                                                  {triggerLabel(last.trigger)}
                                                </span>
                                              ) : null}
                                            </div>
                                            {last.error ? (
                                              <p
                                                title={last.error}
                                                className="mt-1 line-clamp-2 break-all font-mono text-xs text-destructive-foreground"
                                              >
                                                {last.error}
                                              </p>
                                            ) : (
                                              <p className="mt-1 text-xs text-muted-foreground">
                                                {lastSummary ?? t.value('admin.jobs.nothing_to_do')}
                                              </p>
                                            )}
                                          </>
                                        ) : (
                                          <span className="text-xs text-muted-foreground">
                                            {t.value('admin.jobs.never_run')}
                                          </span>
                                        )}
                                      </td>
                                      <td className="whitespace-nowrap px-4 py-2.5 align-top tabular-nums text-muted-foreground">
                                        {task.next_run_at || t.value('admin.jobs.not_scheduled')}
                                      </td>
                                      <td className="px-4 py-2.5 text-right align-top">
                                        {task.running || task.pending ? (
                                          <span
                                            data-testid={['admin-jobs-task-busy-', task.kind].join('')}
                                            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                                          >
                                            <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />
                                            {task.running
                                              ? t.value('admin.jobs.run_running')
                                              : t.value('admin.jobs.run_pending')}
                                          </span>
                                        ) : (
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            testId={['admin-jobs-run-', task.kind].join('')}
                                            loading={starting.value === task.kind}
                                            disabled={starting.value !== null}
                                            onclick={() => runNow(task)}
                                            children={() => (
                                              <>
                                                <Play aria-hidden="true" className="size-4" />
                                                <span>{t.value('admin.jobs.run_now')}</span>
                                              </>
                                            )}
                                          />
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })()}
                              </View.Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </section>
          <section data-testid="admin-jobs-history" aria-labelledby="admin-jobs-history-heading">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="admin-jobs-history-heading" className="text-base font-semibold text-foreground">
                  {t.value('admin.jobs.history.heading')}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">{t.value('admin.jobs.history.intro')}</p>
              </div>
              <Select
                size="sm"
                value={kindFilter.value}
                allowDeselect={false}
                testId="admin-jobs-filter-kind"
                ariaLabel={t.value('admin.jobs.filter.kind')}
                options={[
                  { value: '', label: t.value('admin.jobs.filter.all') },
                  { value: 'optimize', label: kindLabel('optimize') },
                  ...taskKinds.map((kind) => ({ value: kind, label: kindLabel(kind) })),
                ]}
                onValueChange={changeKind}
                class="w-56"
              />
            </div>
            {loading.value ? (
              <Skeleton testId="admin-jobs-loading" label={t.value('common.loading')} lines={3} />
            ) : (
              <>
                {loadError.value ? (
                  <div data-testid="admin-jobs-failed" className="py-16 text-center">
                    <p role="alert" className="font-medium text-foreground">
                      {t.value(loadErrorKey(loadError.value, 'admin.jobs.load_failed'))}
                    </p>
                    <Button
                      type="button"
                      testId="admin-jobs-retry"
                      onclick={() => load(1)}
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
                    {data.value
                      ? (() => {
                          const view = data.value;
                          return (
                            <>
                              {view.jobs.length === 0 ? (
                                <EmptyState
                                  testId="admin-jobs-empty"
                                  icon={ListChecks}
                                  text={t.value('admin.jobs.empty')}
                                />
                              ) : (
                                <>
                                  <div className="overflow-x-auto rounded-lg border border-border">
                                    <table className="w-full min-w-[900px] text-left text-sm">
                                      <thead className="border-b border-border bg-surface text-xs text-muted-foreground">
                                        <tr>
                                          <th className="px-4 py-2.5 font-medium">{t.value('admin.jobs.col.kind')}</th>
                                          <th className="px-4 py-2.5 font-medium">
                                            {t.value('admin.jobs.col.trigger')}
                                          </th>
                                          <th className="px-4 py-2.5 font-medium">
                                            {t.value('admin.jobs.col.status')}
                                          </th>
                                          <th className="px-4 py-2.5 font-medium">
                                            {t.value('admin.jobs.col.started')}
                                          </th>
                                          <th className="px-4 py-2.5 font-medium">
                                            {t.value('admin.jobs.col.duration')}
                                          </th>
                                          <th className="px-4 py-2.5 font-medium">
                                            {t.value('admin.jobs.col.result')}
                                          </th>
                                          <th className="w-20 px-4 py-2.5">
                                            <span className="sr-only">{t.value('admin.jobs.col.actions')}</span>
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border">
                                        {View.items(view.jobs).map((job, __index) => (
                                          <View.Fragment key={View.keyFor(job.id)}>
                                            {(() => {
                                              const jobSummary = job.summary ? summaryText(job.summary) : null;
                                              return (
                                                <tr data-testid={['admin-jobs-row-', job.id].join('')}>
                                                  <td className="px-4 py-2.5">
                                                    <div className="text-foreground">{kindLabel(job.kind)}</div>
                                                    <div className="font-mono text-xs text-muted-foreground">
                                                      {'#'}
                                                      {job.id}
                                                    </div>
                                                  </td>
                                                  <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                                                    {triggerLabel(job.trigger)}
                                                  </td>
                                                  <td className="px-4 py-2.5">
                                                    <Badge
                                                      variant={statusVariant(job.status)}
                                                      children={() => statusLabel(job.status)}
                                                    />
                                                    {job.stage ? (
                                                      <div className="mt-1 text-xs text-muted-foreground">
                                                        {stageLabel(job.stage)}
                                                      </div>
                                                    ) : null}
                                                  </td>
                                                  <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-muted-foreground">
                                                    {job.started_at || job.created_at}
                                                  </td>
                                                  <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-muted-foreground">
                                                    {job.duration_ms === null
                                                      ? t.value('admin.jobs.not_scheduled')
                                                      : formatDuration(job.duration_ms, localeStore.value)}
                                                  </td>
                                                  <td
                                                    data-testid={['admin-jobs-result-', job.id].join('')}
                                                    className="max-w-md px-4 py-2.5"
                                                  >
                                                    {job.error ? (
                                                      <p
                                                        title={job.error}
                                                        className="line-clamp-2 break-all font-mono text-xs text-destructive-foreground"
                                                      >
                                                        {job.error}
                                                      </p>
                                                    ) : (
                                                      <>
                                                        {job.summary ? (
                                                          <p className="text-xs text-muted-foreground">
                                                            {jobSummary ?? t.value('admin.jobs.nothing_to_do')}
                                                          </p>
                                                        ) : (
                                                          <p
                                                            title={job.log_tail}
                                                            className="line-clamp-2 break-all font-mono text-xs text-muted-foreground"
                                                          >
                                                            {job.log_tail || t.value('admin.jobs.log_empty')}
                                                          </p>
                                                        )}
                                                      </>
                                                    )}
                                                  </td>
                                                  <td className="px-4 py-2.5 text-right">
                                                    {job.can_cancel ? (
                                                      <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        testId={['admin-jobs-cancel-', job.id].join('')}
                                                        onclick={() => cancel(job)}
                                                        class="hover:bg-destructive-soft hover:text-destructive-foreground"
                                                        children={() => (
                                                          <>
                                                            <CircleStop aria-hidden="true" className="size-4" />
                                                            <span>{t.value('admin.jobs.cancel')}</span>
                                                          </>
                                                        )}
                                                      />
                                                    ) : null}
                                                  </td>
                                                </tr>
                                              );
                                            })()}
                                          </View.Fragment>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                  <Pager
                                    page={view.page}
                                    pages={view.pages}
                                    onPage={(n) => load(n)}
                                    testIdPrefix="admin-jobs"
                                  />
                                </>
                              )}
                            </>
                          );
                        })()
                      : null}
                  </>
                )}
              </>
            )}
          </section>
        </>
      )}
    />
  );
});
export default AdminJobsView;
