import * as View from '../../react/view';
import Page from '../../components/ui/Page';
import { onMount } from '../../react/view';
import { t } from '../../i18n';
import { apiClient, ApiClientError } from '../../api';
import type { AdminAuditResponse, AdminAuditQuery } from '../../api';
import { routeStore } from '../../router';
import AdminNav from './AdminNav';
import PageHeader from '../../components/ui/PageHeader';
import Pager from '../../components/ui/Pager';
import Select from '../../components/ui/Select';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import { RefreshCw, ScrollText, Search, X } from 'lucide-react';
import EmptyState from '../../components/ui/EmptyState';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminAuditResponse | null;
}
type ViewProps = Props;
const AdminAuditView = View.component<ViewProps>(function AdminAuditView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  /** Initialize the filter criteria from the current URL's query string (the server-side SSR page accepts the same parameters too). */
  function initialQuery(): Required<
    Pick<AdminAuditQuery, 'user' | 'action' | 'target_type' | 'target_id' | 'from' | 'to'>
  > {
    const q = routeStore.value.query ?? {};
    return {
      user: q.user ?? '',
      action: q.action ?? '',
      target_type: q.target_type ?? '',
      target_id: q.target_id ?? '',
      from: q.from ?? '',
      to: q.to ?? '',
    };
  }

  const filters = View.state(initialQuery());

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminAuditResponse | null>(initialData.value);

  const noticeKeys: Record<string, string> = {
    user_not_found: 'admin.audit.notice.user_not_found',
    invalid_target: 'admin.audit.notice.invalid_target',
    invalid_date: 'admin.audit.notice.invalid_date',
  };

  async function load(page = 1): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminAudit({ ...filters.value, page });
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  function submit(event: React.SubmitEvent): void {
    event.preventDefault();
    load(1);
  }

  function clearFilters(): void {
    filters.value = { user: '', action: '', target_type: '', target_id: '', from: '', to: '' };
    load(1);
  }

  function loadErrorKey(): string {
    if (
      loadError.value instanceof ApiClientError &&
      (loadError.value.isUnauthorized || loadError.value.status === 403)
    ) {
      return 'admin.error.forbidden';
    }
    return 'admin.audit.load_failed';
  }

  function actorLabel(row: AdminAuditResponse['rows'][number]): string {
    if (row.actor === null) return t.value('admin.audit.user_system');
    return row.actor.username || `#${row.actor.user_id}`;
  }

  function targetLabel(row: AdminAuditResponse['rows'][number]): string {
    if (row.target === null) return t.value('admin.audit.target_empty');
    return row.target.id === null ? row.target.type : `${row.target.type}#${row.target.id}`;
  }

  onMount(() => {
    if (initialData.value === null && initialError.value === null) {
      load(1);
    }
  });
  return () => (
    <Page
      testId="admin-audit"
      children={() => (
        <>
          <AdminNav />
          <PageHeader
            title={t.value('admin.audit.heading')}
            testId="admin-audit-title"
            description={t.value('admin.audit.intro')}
          />{' '}
          <form
            onSubmit={submit}
            data-testid="admin-audit-filter"
            aria-label={t.value('admin.audit.filter.heading')}
            className="mb-5 space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <label className="block text-sm font-medium text-foreground">
                {t.value('admin.audit.filter.user')}{' '}
                <input
                  data-testid="admin-audit-filter-user"
                  className="field-input mt-1.5 w-full text-sm font-normal"
                  value={filters.value.user ?? ''}
                  onInput={(__event) => {
                    filters.value.user = View.inputValue(__event.currentTarget, filters.value.user);
                  }}
                />
              </label>
              <div>
                <span className="block text-sm font-medium text-foreground">
                  {t.value('admin.audit.filter.action')}
                </span>
                <Select
                  testId="admin-audit-filter-action"
                  ariaLabel={t.value('admin.audit.filter.action')}
                  options={[
                    { value: '', label: t.value('admin.audit.filter.any') },
                    ...(data.value?.actions ?? []).map((action) => ({ value: action, label: action })),
                  ]}
                  class="mt-1.5"
                  value={filters.value.action}
                  bind_value={(__next) => {
                    filters.value.action = __next;
                  }}
                />
              </div>
              <label className="block text-sm font-medium text-foreground">
                {t.value('admin.audit.filter.target_type')}{' '}
                <input
                  data-testid="admin-audit-filter-target-type"
                  className="field-input mt-1.5 w-full text-sm font-normal"
                  value={filters.value.target_type ?? ''}
                  onInput={(__event) => {
                    filters.value.target_type = View.inputValue(__event.currentTarget, filters.value.target_type);
                  }}
                />
              </label>
              <label className="block text-sm font-medium text-foreground">
                {t.value('admin.audit.filter.target_id')}{' '}
                <input
                  data-testid="admin-audit-filter-target-id"
                  className="field-input mt-1.5 w-full text-sm font-normal"
                  value={filters.value.target_id ?? ''}
                  onInput={(__event) => {
                    filters.value.target_id = View.inputValue(__event.currentTarget, filters.value.target_id);
                  }}
                />
              </label>
              <label className="block text-sm font-medium text-foreground">
                {t.value('admin.audit.filter.from')}{' '}
                <input
                  data-testid="admin-audit-filter-from"
                  type="date"
                  className="field-input mt-1.5 w-full text-sm font-normal"
                  value={filters.value.from ?? ''}
                  onInput={(__event) => {
                    filters.value.from = View.inputValue(__event.currentTarget, filters.value.from);
                  }}
                />
              </label>
              <label className="block text-sm font-medium text-foreground">
                {t.value('admin.audit.filter.to')}{' '}
                <input
                  data-testid="admin-audit-filter-to"
                  type="date"
                  className="field-input mt-1.5 w-full text-sm font-normal"
                  value={filters.value.to ?? ''}
                  onInput={(__event) => {
                    filters.value.to = View.inputValue(__event.currentTarget, filters.value.to);
                  }}
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                testId="admin-audit-filter-submit"
                variant="primary"
                size="lg"
                children={() => (
                  <>
                    <Search aria-hidden="true" className="size-4" />
                    <span>{t.value('admin.audit.filter.submit')}</span>
                  </>
                )}
              />
              <Button
                type="button"
                testId="admin-audit-filter-clear"
                variant="ghost"
                size="lg"
                onclick={clearFilters}
                children={() => (
                  <>
                    <X aria-hidden="true" className="size-4" />
                    <span>{t.value('admin.audit.filter.clear')}</span>
                  </>
                )}
              />
              <p className="text-xs text-muted-foreground">{t.value('admin.audit.filter.range_hint')}</p>
            </div>
          </form>
          {loading.value ? (
            <Skeleton testId="admin-audit-loading" label={t.value('common.loading')} lines={3} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="admin-audit-failed" className="py-16 text-center">
                  <p role="alert" className="font-medium text-foreground">
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    type="button"
                    testId="admin-audit-retry"
                    onclick={() => load(data.value?.page ?? 1)}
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
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                              <p data-testid="admin-audit-total" className="text-[13px] text-muted-foreground">
                                {t.value('admin.audit.total_label', { total: view.total })}
                              </p>
                              {view.notice && noticeKeys[view.notice] ? (
                                <p data-testid="admin-audit-notice" role="status" className="text-[13px] text-warning">
                                  {t.value(noticeKeys[view.notice] ?? '')}
                                </p>
                              ) : null}
                            </div>
                            {view.rows.length === 0 ? (
                              <EmptyState
                                testId="admin-audit-empty"
                                icon={ScrollText}
                                text={t.value('admin.audit.empty')}
                              />
                            ) : (
                              <>
                                <div className="overflow-x-auto rounded-lg border border-border">
                                  <table className="w-full min-w-[760px] text-left text-sm">
                                    <thead className="border-b border-border bg-surface text-xs text-muted-foreground">
                                      <tr>
                                        <th className="px-4 py-2.5 font-medium">{t.value('admin.audit.col.time')}</th>
                                        <th className="px-4 py-2.5 font-medium">{t.value('admin.audit.col.user')}</th>
                                        <th className="px-4 py-2.5 font-medium">{t.value('admin.audit.col.action')}</th>
                                        <th className="px-4 py-2.5 font-medium">{t.value('admin.audit.col.target')}</th>
                                        <th className="px-4 py-2.5 font-medium">{t.value('admin.audit.col.detail')}</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                      {View.items(view.rows).map((row, i) => (
                                        <View.Fragment key={View.keyFor(i)}>
                                          {
                                            <tr data-testid={['admin-audit-row-', i].join('')}>
                                              <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-muted-foreground">
                                                {row.time}
                                              </td>
                                              <td className="px-4 py-2.5 text-foreground">{actorLabel(row)}</td>
                                              <td className="px-4 py-2.5">
                                                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                                                  {row.action}
                                                </code>
                                              </td>
                                              <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                                                {targetLabel(row)}
                                              </td>
                                              <td className="max-w-sm px-4 py-2.5">
                                                <p
                                                  title={row.detail}
                                                  className="line-clamp-2 break-all font-mono text-xs text-muted-foreground"
                                                >
                                                  {row.detail || t.value('admin.audit.detail_empty')}
                                                </p>
                                                {row.location ? (
                                                  <p
                                                    data-testid={['admin-audit-location-', i].join('')}
                                                    className="mt-1 break-words text-xs text-muted-foreground"
                                                  >
                                                    {t.value('admin.audit.location', { location: row.location })}
                                                  </p>
                                                ) : null}
                                              </td>
                                            </tr>
                                          }
                                        </View.Fragment>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                <Pager
                                  page={view.page}
                                  pages={view.pages}
                                  onPage={(n) => load(n)}
                                  testIdPrefix="admin-audit"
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
        </>
      )}
    />
  );
});
export default AdminAuditView;
