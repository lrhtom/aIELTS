import * as View from '../../react/view';
import Page from '../../components/ui/Page';
import { onMount } from '../../react/view';
import { t, localeStore } from '../../i18n';
import { formatBytes } from '../../format';
import { apiClient, ApiClientError } from '../../api';
import type { AdminSettingsResponse } from '../../api';
import AdminNav from './AdminNav';
import PageHeader from '../../components/ui/PageHeader';
import SettingsSection from '../../components/ui/SettingsSection';
import { toast } from '../../components/ui/toast';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import { RefreshCw } from 'lucide-react';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminSettingsResponse | null;
}
type ViewProps = Props;
const AdminSettingsView = View.component<ViewProps>(function AdminSettingsView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminSettingsResponse | null>(initialData.value);

  const values = View.state<Record<string, string>>(seedValues(initialData.value));
  const secrets = View.state<Record<string, string>>({});
  const notice = View.state('');
  const actionError = View.state('');
  const saving = View.state(false);

  /** Extract the current values of the editable (non-sensitive) fields from the response as the form's initial values. */
  function seedValues(resp: AdminSettingsResponse | null): Record<string, string> {
    const out: Record<string, string> = {};
    for (const sec of resp?.sections ?? []) {
      for (const row of sec.rows) {
        if (row.editable && !row.sensitive) out[row.key] = row.value;
      }
    }
    return out;
  }

  // Settings key → frontend language pack key; an unknown key shows the key name directly (consistent with how SSR handles sensitive keys).
  const labelKeys: Record<string, string> = {
    'site.name': 'admin.settings.setting.site_name',
    'site.default_locale': 'admin.settings.setting.site_default_locale',
    media_max_bytes: 'admin.settings.setting.media_max_bytes',
    media_user_quota_bytes: 'admin.settings.setting.media_user_quota_bytes',
    optimize_min_reviews: 'admin.settings.setting.optimize_min_reviews',
    media_dir: 'admin.settings.setting.media_dir',
    media_usage: 'admin.settings.setting.media_usage',
  };
  const hintKeys: Record<string, string> = {
    'site.name': 'admin.settings.setting.site_name.hint',
    'site.default_locale': 'admin.settings.setting.site_default_locale.hint',
    media_max_bytes: 'admin.settings.setting.media_max_bytes.hint',
    media_user_quota_bytes: 'admin.settings.setting.media_user_quota_bytes.hint',
    optimize_min_reviews: 'admin.settings.setting.optimize_min_reviews.hint',
    media_dir: 'admin.settings.setting.media_dir.hint',
  };

  function labelFor(key: string): string {
    return labelKeys[key] ? t.value(labelKeys[key]) : key;
  }

  function hintFor(key: string): string {
    return hintKeys[key] ? t.value(hintKeys[key]) : '';
  }

  function sectionLabel(name: string): string {
    return t.value('admin.settings.section.' + name);
  }

  function sourceLabel(source: string): string {
    return t.value('admin.settings.source.' + source);
  }

  function displayValue(row: { key: string; value: string; unit?: string }): string {
    return row.unit === 'bytes' ? formatBytes(Number(row.value) || 0, localeStore.value) : row.value;
  }

  function loadErrorKey(): string {
    if (
      loadError.value instanceof ApiClientError &&
      (loadError.value.isUnauthorized || loadError.value.status === 403)
    ) {
      return 'admin.error.forbidden';
    }
    return 'admin.settings.load_failed';
  }

  function actionErrorKey(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    const map: Record<string, string> = {
      invalid_locale: 'admin.settings.notice.invalid_locale',
      invalid_number: 'admin.settings.notice.invalid_number',
      optimize_min_reviews_too_low: 'admin.settings.notice.optimize_min_reviews_too_low',
      save_failed: 'admin.settings.notice.save_failed',
    };
    return map[code] || 'admin.settings.notice.save_failed';
  }

  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminSettings();
      values.value = seedValues(data.value);
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  async function save(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    notice.value = '';
    actionError.value = '';
    saving.value = true;
    // Collect the non-empty editable values and the non-empty new sensitive values; an empty string makes the server treat it as "do not modify".
    const payload: Record<string, string> = {};
    for (const [key, value] of Object.entries(values.value)) if (value !== '') payload[key] = value;
    for (const [key, value] of Object.entries(secrets.value)) if (value !== '') payload[key] = value;
    try {
      await apiClient.saveAdminSettings(payload);
      notice.value = 'admin.settings.notice.saved';
      secrets.value = {};
      await load();
    } catch (err) {
      actionError.value = actionErrorKey(err);
    } finally {
      saving.value = false;
    }
  }

  onMount(() => {
    if (initialData.value === null && initialError.value === null) {
      load();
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
      testId="admin-settings"
      children={() => (
        <>
          <AdminNav />
          <PageHeader
            title={t.value('admin.settings.heading')}
            testId="admin-settings-title"
            description={t.value('admin.settings.intro')}
          />
          {loading.value ? (
            <Skeleton testId="admin-settings-loading" label={t.value('common.loading')} lines={3} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="admin-settings-failed" className="py-16 text-center">
                  <p role="alert" className="font-medium text-foreground">
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    type="button"
                    testId="admin-settings-retry"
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
                    <form onSubmit={save} data-testid="admin-settings-form">
                      {View.items(data.value.sections).map((section, __index) => (
                        <View.Fragment key={View.keyFor(section.name)}>
                          {
                            <SettingsSection
                              title={sectionLabel(section.name)}
                              testId={['admin-settings-section-', section.name].join('')}
                              children={() => (
                                <div className="max-w-2xl space-y-5">
                                  {View.items(section.rows).map((row, __index) => (
                                    <View.Fragment key={View.keyFor(row.key)}>
                                      {
                                        <div data-testid={['admin-settings-row-', row.key].join('')}>
                                          <p className="block text-sm font-medium text-foreground">
                                            {labelFor(row.key)}
                                          </p>
                                          {hintFor(row.key) ? (
                                            <p className="mt-0.5 text-xs text-muted-foreground">{hintFor(row.key)}</p>
                                          ) : null}
                                          <div className="mt-1.5">
                                            {!row.editable ? (
                                              <p className="rounded-md bg-surface px-3 py-2 font-mono text-[13px] text-foreground/80">
                                                {displayValue(row)}
                                              </p>
                                            ) : (
                                              <>
                                                {row.sensitive ? (
                                                  <input
                                                    type="password"
                                                    data-testid={['admin-settings-secret-', row.key].join('')}
                                                    aria-label={labelFor(row.key)}
                                                    placeholder={
                                                      row.configured
                                                        ? t.value('admin.settings.sensitive.configured')
                                                        : t.value('admin.settings.sensitive.not_configured')
                                                    }
                                                    className="field-input w-full text-sm"
                                                    value={secrets.value[row.key] ?? ''}
                                                    onInput={(__event) => {
                                                      secrets.value[row.key] = __event.currentTarget.value;
                                                    }}
                                                  />
                                                ) : (
                                                  <input
                                                    data-testid={['admin-settings-value-', row.key].join('')}
                                                    aria-label={labelFor(row.key)}
                                                    className="field-input w-full text-sm"
                                                    value={values.value[row.key] ?? ''}
                                                    onInput={(__event) => {
                                                      values.value[row.key] = __event.currentTarget.value;
                                                    }}
                                                  />
                                                )}
                                              </>
                                            )}
                                          </div>
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            {t.value('admin.settings.source_label')}
                                            {': '}
                                            {sourceLabel(row.source)}
                                          </p>
                                        </div>
                                      }
                                    </View.Fragment>
                                  ))}
                                </div>
                              )}
                            />
                          }
                        </View.Fragment>
                      ))}
                      <div className="flex justify-end border-t border-border pt-5">
                        <Button
                          type="submit"
                          testId="admin-settings-submit"
                          loading={saving.value}
                          variant="primary"
                          size="lg"
                          children={() => <>{t.value('admin.settings.save')}</>}
                        />
                      </div>
                    </form>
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
export default AdminSettingsView;
