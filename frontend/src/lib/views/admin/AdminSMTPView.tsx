import * as View from '../../react/view';
import Page from '../../components/ui/Page';
import { onMount } from '../../react/view';
import { t } from '../../i18n';
import { apiClient, ApiClientError } from '../../api';
import type { AdminSMTPResponse } from '../../api';
import AdminNav from './AdminNav';
import PageHeader from '../../components/ui/PageHeader';
import SettingsSection from '../../components/ui/SettingsSection';
import { toast } from '../../components/ui/toast';
import AdminMailTemplatesView from './AdminMailTemplatesView';
import Select from '../../components/ui/Select';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import { RefreshCw, Send } from 'lucide-react';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminSMTPResponse | null;
}
type ViewProps = Props;
const AdminSMTPView = View.component<ViewProps>(function AdminSMTPView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminSMTPResponse | null>(initialData.value);

  const host = View.state(initialData.value?.host ?? '');

  const port = View.state(initialData.value?.port ?? '');

  const username = View.state(initialData.value?.username ?? '');

  const from = View.state(initialData.value?.from ?? '');

  const tlsMode = View.state(initialData.value?.tls_mode ?? 'starttls');
  const password = View.state('');
  const notice = View.state('');
  const actionError = View.state('');
  const saving = View.state(false);
  const testing = View.state(false);

  const tlsModes = ['none', 'starttls', 'implicit'];

  function sourceLabel(source: string): string {
    return t.value('admin.settings.source.' + source);
  }

  function configuredLabel(configured: boolean): string {
    return t.value(configured ? 'admin.smtp.configured' : 'admin.smtp.not_configured');
  }

  function applyDefaults(resp: AdminSMTPResponse): void {
    host.value = resp.host;
    port.value = resp.port;
    username.value = resp.username;
    from.value = resp.from;
    tlsMode.value = resp.tls_mode;
    password.value = '';
  }

  function loadErrorKey(): string {
    if (
      loadError.value instanceof ApiClientError &&
      (loadError.value.isUnauthorized || loadError.value.status === 403)
    ) {
      return 'admin.error.forbidden';
    }
    return 'admin.smtp.load_failed';
  }

  function actionErrorKey(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    const map: Record<string, string> = {
      invalid_port: 'admin.smtp.notice.invalid_port',
      invalid_tls_mode: 'admin.smtp.notice.invalid_tls_mode',
      save_failed: 'admin.smtp.notice.save_failed',
    };
    return map[code] || 'admin.smtp.notice.save_failed';
  }

  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminSMTP();
      applyDefaults(data.value);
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
    try {
      await apiClient.saveAdminSMTP({
        host: host.value,
        port: port.value,
        username: username.value,
        from: from.value,
        tls_mode: tlsMode.value,
        password: password.value,
      });
      notice.value = 'admin.smtp.notice.saved';
      await load();
    } catch (err) {
      actionError.value = actionErrorKey(err);
    } finally {
      saving.value = false;
    }
  }

  // The connectivity test's conclusion is also a request outcome and goes through toast as well; on failure the diagnostic text from the server is attached.
  async function test(): Promise<void> {
    testing.value = true;
    try {
      const result = await apiClient.testAdminSMTP({
        host: host.value,
        port: port.value,
        username: username.value,
        from: from.value,
        tls_mode: tlsMode.value,
        password: password.value,
      });
      if (result.ok) toast.success(t.value('admin.smtp.test.ok'));
      else if (result.code === 'no_host') toast.error(t.value('admin.smtp.test.no_host'));
      else toast.error(`${t.value('admin.smtp.test.failed_prefix')} ${result.message}`);
    } catch (err) {
      toast.error(t.value(actionErrorKey(err)));
    } finally {
      testing.value = false;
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
      testId="admin-smtp"
      children={() => (
        <>
          <AdminNav />
          <PageHeader title={t.value('admin.smtp.heading')} testId="admin-smtp-title" />
          {loading.value ? (
            <Skeleton testId="admin-smtp-loading" label={t.value('common.loading')} lines={3} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="admin-smtp-failed" className="py-16 text-center">
                  <p role="alert" className="font-medium text-foreground">
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    type="button"
                    testId="admin-smtp-retry"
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
                            <SettingsSection
                              title={t.value('admin.smtp.section.server')}
                              description={t.value('admin.smtp.intro')}
                              children={() => (
                                <form onSubmit={save} data-testid="admin-smtp-form" className="space-y-5">
                                  <div className="grid max-w-2xl gap-5 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.smtp.host')}{' '}
                                      <input
                                        data-testid="admin-smtp-host"
                                        className="field-input mt-1.5 w-full text-sm font-normal"
                                        value={host.value ?? ''}
                                        onInput={(__event) => {
                                          host.value = View.inputValue(__event.currentTarget, host.value);
                                        }}
                                      />
                                      <span className="mt-1.5 block text-xs font-normal text-muted-foreground">
                                        {t.value('admin.settings.source_label')}
                                        {': '}
                                        {sourceLabel(view.host_source)}
                                      </span>
                                    </label>
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.smtp.port')}{' '}
                                      <input
                                        data-testid="admin-smtp-port"
                                        inputMode="numeric"
                                        className="field-input mt-1.5 w-full text-sm font-normal"
                                        value={port.value ?? ''}
                                        onInput={(__event) => {
                                          port.value = View.inputValue(__event.currentTarget, port.value);
                                        }}
                                      />
                                    </label>
                                  </div>
                                  <div className="grid max-w-2xl gap-5 sm:grid-cols-2">
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.smtp.username')}{' '}
                                      <input
                                        data-testid="admin-smtp-username"
                                        className="field-input mt-1.5 w-full text-sm font-normal"
                                        value={username.value ?? ''}
                                        onInput={(__event) => {
                                          username.value = View.inputValue(__event.currentTarget, username.value);
                                        }}
                                      />
                                    </label>
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.smtp.password')}{' '}
                                      <input
                                        type="password"
                                        data-testid="admin-smtp-password"
                                        placeholder={configuredLabel(view.password_configured)}
                                        className="field-input mt-1.5 w-full text-sm font-normal"
                                        value={password.value ?? ''}
                                        onInput={(__event) => {
                                          password.value = View.inputValue(__event.currentTarget, password.value);
                                        }}
                                      />
                                      <span className="mt-1.5 block text-xs font-normal text-muted-foreground">
                                        {t.value('admin.smtp.password.hint')}
                                      </span>
                                    </label>
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.smtp.from')}{' '}
                                      <input
                                        data-testid="admin-smtp-from"
                                        className="field-input mt-1.5 w-full text-sm font-normal"
                                        value={from.value ?? ''}
                                        onInput={(__event) => {
                                          from.value = View.inputValue(__event.currentTarget, from.value);
                                        }}
                                      />
                                    </label>
                                    <div>
                                      <span className="block text-sm font-medium text-foreground">
                                        {t.value('admin.smtp.tls_mode')}
                                      </span>
                                      <Select
                                        testId="admin-smtp-tls"
                                        ariaLabel={t.value('admin.smtp.tls_mode')}
                                        options={tlsModes.map((mode) => ({
                                          value: mode,
                                          label: t.value('admin.smtp.tls.' + mode),
                                        }))}
                                        class="mt-1.5"
                                        value={tlsMode.value}
                                        bind_value={(__next) => {
                                          tlsMode.value = __next;
                                        }}
                                      />
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-3">
                                    <Button
                                      type="submit"
                                      testId="admin-smtp-save"
                                      loading={saving.value}
                                      variant="primary"
                                      size="lg"
                                      children={() => t.value('admin.smtp.save')}
                                    />
                                    <Button
                                      type="button"
                                      testId="admin-smtp-test"
                                      variant="outline"
                                      size="lg"
                                      loading={testing.value}
                                      onclick={test}
                                      children={() => (
                                        <>
                                          <Send aria-hidden="true" className="size-4" />
                                          <span>{t.value('admin.smtp.test')}</span>
                                        </>
                                      )}
                                    />
                                  </div>
                                </form>
                              )}
                            />
                            <SettingsSection
                              title={t.value('admin.smtp.outbox.heading')}
                              testId="admin-smtp-outbox"
                              children={() => (
                                <>
                                  <dl className="grid max-w-2xl grid-cols-2 border-y border-border sm:grid-cols-4 sm:divide-x sm:divide-border">
                                    <div className="px-4 py-3 first:pl-0">
                                      <dt className="text-xs text-muted-foreground">
                                        {t.value('admin.smtp.outbox.configured')}
                                      </dt>
                                      <dd className="mt-0.5 text-sm font-semibold text-foreground">
                                        {configuredLabel(view.configured)}
                                      </dd>
                                    </div>
                                    <div className="px-4 py-3">
                                      <dt className="text-xs text-muted-foreground">
                                        {t.value('admin.smtp.outbox.pending')}
                                      </dt>
                                      <dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                                        {view.outbox.pending}
                                      </dd>
                                    </div>
                                    <div className="px-4 py-3 max-sm:pl-0">
                                      <dt className="text-xs text-muted-foreground">
                                        {t.value('admin.smtp.outbox.failed')}
                                      </dt>
                                      <dd
                                        className={[
                                          'mt-0.5 text-sm font-semibold tabular-nums ',
                                          view.outbox.failed > 0 ? 'text-destructive-foreground' : 'text-foreground',
                                        ].join('')}
                                      >
                                        {view.outbox.failed}
                                      </dd>
                                    </div>
                                    <div className="px-4 py-3">
                                      <dt className="text-xs text-muted-foreground">
                                        {t.value('admin.smtp.outbox.attempts')}
                                      </dt>
                                      <dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                                        {view.outbox.last_attempts}
                                      </dd>
                                    </div>
                                  </dl>
                                  <p className="mt-3 text-[13px] text-muted-foreground">
                                    {t.value('admin.smtp.outbox.last_error')}
                                    {': '}
                                    <span className="break-all font-mono text-xs text-foreground/80">
                                      {view.outbox.last_error || t.value('admin.smtp.outbox.no_error')}
                                    </span>
                                  </p>
                                  <p className="mt-1 text-[13px] text-muted-foreground">
                                    {t.value('admin.smtp.admin_notify.label')}
                                    {': '}
                                    {configuredLabel(view.admin_notify_ready)}
                                  </p>
                                </>
                              )}
                            />
                          </>
                        );
                      })()
                    : null}
                </>
              )}
            </>
          )}{' '}
          <SettingsSection
            title={t.value('admin.mail.heading')}
            description={t.value('admin.mail.intro')}
            testId="admin-smtp-templates"
            children={() => <AdminMailTemplatesView embedded={true} />}
          />
        </>
      )}
    />
  );
});
export default AdminSMTPView;
