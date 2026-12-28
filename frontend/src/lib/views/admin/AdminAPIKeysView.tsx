import * as View from '../../react/view';
import { askConfirm } from '../../components/ui/confirm';
import Page from '../../components/ui/Page';
import { onMount } from '../../react/view';
import { t } from '../../i18n';
import { apiClient, ApiClientError } from '../../api';
import type { AdminAPIKeysResponse, AdminAPIKey } from '../../api';
import AdminNav from './AdminNav';
import PageHeader from '../../components/ui/PageHeader';
import Pager from '../../components/ui/Pager';
import Badge from '../../components/ui/Badge';
import { toast } from '../../components/ui/toast';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import { Ban, KeyRound, RefreshCw } from 'lucide-react';
import EmptyState from '../../components/ui/EmptyState';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminAPIKeysResponse | null;
}
type ViewProps = Props;
const AdminAPIKeysView = View.component<ViewProps>(function AdminAPIKeysView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminAPIKeysResponse | null>(initialData.value);
  const notice = View.state('');
  const actionError = View.state('');

  function stateLabel(state: string): string {
    return t.value('admin.keys.state.' + state);
  }

  function ownerLabel(k: AdminAPIKey): string {
    return k.owner || '#' + k.user_id;
  }

  function loadErrorKey(): string {
    if (
      loadError.value instanceof ApiClientError &&
      (loadError.value.isUnauthorized || loadError.value.status === 403)
    ) {
      return 'admin.error.forbidden';
    }
    return 'admin.keys.load_failed';
  }

  function actionErrorKey(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    const map: Record<string, string> = {
      invalid_key: 'admin.keys.notice.invalid_key',
      revoke_failed: 'admin.keys.notice.revoke_failed',
    };
    return map[code] || 'admin.keys.notice.revoke_failed';
  }

  async function load(page = 1): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminAPIKeys({ page });
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  async function revoke(k: AdminAPIKey): Promise<void> {
    notice.value = '';
    actionError.value = '';
    if (!(await askConfirm({ title: t.value('admin.keys.confirm_revoke'), destructive: true }))) return;
    try {
      await apiClient.revokeAdminAPIKey(k.id);
      notice.value = 'admin.keys.notice.revoked';
      await load(data.value?.page ?? 1);
    } catch (err) {
      actionError.value = actionErrorKey(err);
    }
  }

  onMount(() => {
    if (initialData.value === null && initialError.value === null) {
      load(1);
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
      testId="admin-api-keys"
      children={() => (
        <>
          <AdminNav />
          <PageHeader
            title={t.value('admin.keys.heading')}
            testId="admin-api-keys-title"
            description={t.value('admin.keys.intro')}
          />
          {loading.value ? (
            <Skeleton testId="admin-api-keys-loading" label={t.value('common.loading')} lines={3} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="admin-api-keys-failed" className="py-16 text-center">
                  <p role="alert" className="font-medium text-foreground">
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    type="button"
                    testId="admin-api-keys-retry"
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
                            {view.keys.length === 0 ? (
                              <EmptyState
                                testId="admin-api-keys-empty"
                                icon={KeyRound}
                                text={t.value('admin.keys.empty')}
                              />
                            ) : (
                              <>
                                <div className="overflow-x-auto rounded-lg border border-border">
                                  <table className="w-full min-w-[760px] text-left text-sm">
                                    <thead className="border-b border-border bg-surface text-xs text-muted-foreground">
                                      <tr>
                                        <th className="px-4 py-2.5 font-medium">{t.value('admin.keys.col.name')}</th>
                                        <th className="px-4 py-2.5 font-medium">{t.value('admin.keys.col.owner')}</th>
                                        <th className="px-4 py-2.5 font-medium">{t.value('admin.keys.col.scopes')}</th>
                                        <th className="px-4 py-2.5 font-medium">
                                          {t.value('admin.keys.col.last_used')}
                                        </th>
                                        <th className="px-4 py-2.5 font-medium">{t.value('admin.keys.col.expires')}</th>
                                        <th className="px-4 py-2.5 font-medium">{t.value('admin.keys.col.state')}</th>
                                        <th className="w-20 px-4 py-2.5">
                                          <span className="sr-only">{t.value('admin.keys.col.actions')}</span>
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                      {View.items(view.keys).map((k, __index) => (
                                        <View.Fragment key={View.keyFor(k.id)}>
                                          {
                                            <tr data-testid={['admin-api-keys-row-', k.id].join('')}>
                                              <td className="px-4 py-2.5">
                                                <div className="text-foreground">{k.name}</div>
                                                <div className="font-mono text-xs text-muted-foreground">
                                                  {k.prefix}
                                                </div>
                                              </td>
                                              <td className="px-4 py-2.5 text-muted-foreground">{ownerLabel(k)}</td>
                                              <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                                                {k.scopes.join(', ')}
                                              </td>
                                              <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-muted-foreground">
                                                {k.last_used_at || t.value('admin.keys.last_used_never')}
                                              </td>
                                              <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-muted-foreground">
                                                {k.expires_at || t.value('admin.keys.expires_never')}
                                              </td>
                                              <td className="px-4 py-2.5">
                                                <Badge
                                                  variant={k.state === 'active' ? 'success' : 'neutral'}
                                                  children={() => stateLabel(k.state)}
                                                />
                                              </td>
                                              <td className="px-4 py-2.5 text-right">
                                                {k.state === 'active' ? (
                                                  <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    testId={['admin-api-keys-revoke-', k.id].join('')}
                                                    onclick={() => revoke(k)}
                                                    class="hover:bg-destructive-soft hover:text-destructive-foreground"
                                                    children={() => (
                                                      <>
                                                        <Ban aria-hidden="true" className="size-4" />
                                                        <span>{t.value('admin.keys.revoke')}</span>
                                                      </>
                                                    )}
                                                  />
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
                                  testIdPrefix="admin-api-keys"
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
export default AdminAPIKeysView;
