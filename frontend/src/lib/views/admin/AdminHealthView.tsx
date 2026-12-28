import * as View from '../../react/view';
import Page from '../../components/ui/Page';
import { onMount } from '../../react/view';
import { t, localeStore } from '../../i18n';
import { formatBytes } from '../../format';
import { apiClient, ApiClientError } from '../../api';
import type { AdminHealth } from '../../api';
import AdminNav from './AdminNav';
import PageHeader from '../../components/ui/PageHeader';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import { RefreshCw } from 'lucide-react';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminHealth | null;
}
type ViewProps = Props;
const AdminHealthView = View.component<ViewProps>(function AdminHealthView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminHealth | null>(initialData.value);

  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminHealth();
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  function loadErrorKey(): string {
    if (
      loadError.value instanceof ApiClientError &&
      (loadError.value.isUnauthorized || loadError.value.status === 403)
    ) {
      return 'admin.error.forbidden';
    }
    return 'admin.health.load_failed';
  }

  const rows = View.computed(() =>
    data.value
      ? [
          {
            key: 'database',
            label: t.value('admin.health.database.label'),
            value:
              data.value.database === 'ok'
                ? t.value('admin.health.database.ok')
                : t.value('admin.health.database.error'),
          },
          {
            key: 'schema',
            label: t.value('admin.health.schema.label'),
            value:
              data.value.schema_version === null
                ? t.value('admin.health.schema.unknown')
                : String(data.value.schema_version),
          },
          {
            key: 'media',
            label: t.value('admin.health.media.label'),
            value: data.value.media_truncated
              ? `${formatBytes(data.value.media_bytes, localeStore.value)} ${t.value('admin.health.media.truncated')}`
              : formatBytes(data.value.media_bytes, localeStore.value),
          },
          {
            key: 'due',
            label: t.value('admin.health.due.label'),
            value: data.value.due === null ? t.value('admin.health.due.unknown') : String(data.value.due),
          },
        ]
      : [],
  );

  onMount(() => {
    if (initialData.value === null && initialError.value === null) {
      load();
    }
  });
  return () => (
    <Page
      testId="admin-health"
      children={() => (
        <>
          <AdminNav />
          <PageHeader title={t.value('admin.health.heading')} testId="admin-health-title" />
          {loading.value ? (
            <Skeleton testId="admin-health-loading" label={t.value('common.loading')} lines={3} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="admin-health-failed" className="py-16 text-center">
                  <p role="alert" className="font-medium text-foreground">
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    type="button"
                    testId="admin-health-retry"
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
                  {data.value ? (
                    <dl
                      data-testid="admin-health-rows"
                      className="divide-y divide-border rounded-lg border border-border"
                    >
                      {View.items(rows.value).map((row, __index) => (
                        <View.Fragment key={View.keyFor(row.key)}>
                          {
                            <div
                              data-testid={['admin-health-row-', row.key].join('')}
                              className="flex items-center justify-between gap-4 px-4 py-3"
                            >
                              <dt className="text-sm text-muted-foreground">{row.label}</dt>
                              <dd className="text-sm font-medium tabular-nums text-foreground">{row.value}</dd>
                            </div>
                          }
                        </View.Fragment>
                      ))}
                    </dl>
                  ) : null}
                </>
              )}
            </>
          )}
        </>
      )}
    />
  );
});
export default AdminHealthView;
