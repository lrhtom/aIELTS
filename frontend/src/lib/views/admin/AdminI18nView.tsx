import * as View from '../../react/view';
import Page from '../../components/ui/Page';
import { onMount } from '../../react/view';
import { t } from '../../i18n';
import { apiClient, ApiClientError } from '../../api';
import type { AdminI18nResponse } from '../../api';
import AdminNav from './AdminNav';
import PageHeader from '../../components/ui/PageHeader';
import Badge from '../../components/ui/Badge';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import { Languages, RefreshCw } from 'lucide-react';
import EmptyState from '../../components/ui/EmptyState';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminI18nResponse | null;
}
type ViewProps = Props;
const AdminI18nView = View.component<ViewProps>(function AdminI18nView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminI18nResponse | null>(initialData.value);

  function loadErrorKey(): string {
    if (
      loadError.value instanceof ApiClientError &&
      (loadError.value.isUnauthorized || loadError.value.status === 403)
    ) {
      return 'admin.error.forbidden';
    }
    return 'admin.i18n.load_failed';
  }

  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminI18n();
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  onMount(() => {
    if (initialData.value === null && initialError.value === null) {
      load();
    }
  });
  return () => (
    <Page
      testId="admin-i18n"
      children={() => (
        <>
          <AdminNav />
          <PageHeader
            title={t.value('admin.i18n.heading')}
            testId="admin-i18n-title"
            meta={() => (
              <>
                {data.value?.all_complete ? (
                  <span data-testid="admin-i18n-all-complete" role="status">
                    <Badge variant="success" children={() => t.value('admin.i18n.all_complete')} />
                  </span>
                ) : null}
              </>
            )}
          />
          {loading.value ? (
            <Skeleton testId="admin-i18n-loading" label={t.value('common.loading')} lines={3} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="admin-i18n-failed" className="py-16 text-center">
                  <p role="alert" className="font-medium text-foreground">
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    type="button"
                    testId="admin-i18n-retry"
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
                  {data.value
                    ? (() => {
                        const view = data.value;
                        return (
                          <>
                            {view.locales.length === 0 ? (
                              <EmptyState
                                testId="admin-i18n-empty"
                                icon={Languages}
                                text={t.value('admin.i18n.empty')}
                              />
                            ) : (
                              <div className="overflow-x-auto rounded-lg border border-border">
                                <table className="w-full min-w-[560px] text-left text-sm">
                                  <thead className="border-b border-border bg-surface text-xs text-muted-foreground">
                                    <tr>
                                      <th className="px-4 py-2.5 font-medium">{t.value('admin.i18n.col.locale')}</th>
                                      <th className="px-4 py-2.5 font-medium">{t.value('admin.i18n.col.coverage')}</th>
                                      <th className="px-4 py-2.5 font-medium">{t.value('admin.i18n.col.status')}</th>
                                      <th className="px-4 py-2.5 font-medium">{t.value('admin.i18n.col.missing')}</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border">
                                    {View.items(view.locales).map((cov, __index) => (
                                      <View.Fragment key={View.keyFor(cov.code)}>
                                        {
                                          <tr data-testid={['admin-i18n-row-', cov.code].join('')}>
                                            <td className="px-4 py-2.5 font-medium text-foreground">{cov.code}</td>
                                            <td className="px-4 py-2.5">
                                              <div className="flex items-center gap-3">
                                                <div
                                                  aria-hidden="true"
                                                  className="h-1.5 w-24 overflow-hidden rounded-full bg-muted"
                                                >
                                                  <div
                                                    className={[
                                                      'h-full rounded-full ',
                                                      cov.complete ? 'bg-success' : 'bg-brand',
                                                    ].join('')}
                                                    style={{ ...View.style(['width: ', cov.percent, '%'].join('')) }}
                                                  />
                                                </div>
                                                <span className="tabular-nums text-muted-foreground">
                                                  {t.value('admin.i18n.percent', { percent: cov.percent })}
                                                  {' ('}
                                                  {t.value('admin.i18n.counts', {
                                                    present: cov.present,
                                                    total: cov.total,
                                                  })}
                                                  {')'}
                                                </span>
                                              </div>
                                            </td>
                                            <td className="px-4 py-2.5">
                                              <Badge
                                                variant={cov.complete ? 'success' : 'warning'}
                                                children={() =>
                                                  cov.complete
                                                    ? t.value('admin.i18n.status.complete')
                                                    : t.value('admin.i18n.status.incomplete', {
                                                        count: cov.missing.length,
                                                      })
                                                }
                                              />
                                            </td>
                                            <td className="max-w-80 px-4 py-2.5 font-mono text-xs break-words text-muted-foreground">
                                              {cov.missing.join(', ') || '—'}
                                            </td>
                                          </tr>
                                        }
                                      </View.Fragment>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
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
export default AdminI18nView;
