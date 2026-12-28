import * as View from '../../react/view';
import { askConfirm } from '../../components/ui/confirm';
import Page from '../../components/ui/Page';
import { onMount } from '../../react/view';
import { t } from '../../i18n';
import { apiClient, ApiClientError } from '../../api';
import type { AdminOIDCResponse, AdminOIDCIdentity } from '../../api';
import AdminNav from './AdminNav';
import PageHeader from '../../components/ui/PageHeader';
import SettingsSection from '../../components/ui/SettingsSection';
import { listClasses } from '../../components/ui/variants';
import { toast } from '../../components/ui/toast';
import Checkbox from '../../components/ui/Checkbox';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import { PlugZap, RefreshCw, Unlink } from 'lucide-react';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminOIDCResponse | null;
}
type ViewProps = Props;
const AdminOIDCView = View.component<ViewProps>(function AdminOIDCView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminOIDCResponse | null>(initialData.value);

  const enabled = View.state(initialData.value?.enabled ?? false);

  const issuer = View.state(initialData.value?.issuer ?? '');

  const clientId = View.state(initialData.value?.client_id ?? '');

  const scopes = View.state(initialData.value?.scopes ?? '');

  const claimSubject = View.state(initialData.value?.claim_subject ?? '');

  const claimEmail = View.state(initialData.value?.claim_email ?? '');

  const claimName = View.state(initialData.value?.claim_name ?? '');

  const claimEmailVerified = View.state(initialData.value?.claim_email_verified ?? '');
  const clientSecret = View.state('');
  const notice = View.state('');
  const actionError = View.state('');
  const saving = View.state(false);
  const testing = View.state(false);

  function configuredLabel(configured: boolean): string {
    return t.value(configured ? 'admin.oidc.configured' : 'admin.oidc.not_configured');
  }

  function applyDefaults(resp: AdminOIDCResponse): void {
    enabled.value = resp.enabled;
    issuer.value = resp.issuer;
    clientId.value = resp.client_id;
    scopes.value = resp.scopes;
    claimSubject.value = resp.claim_subject;
    claimEmail.value = resp.claim_email;
    claimName.value = resp.claim_name;
    claimEmailVerified.value = resp.claim_email_verified;
    clientSecret.value = '';
  }

  function loadErrorKey(): string {
    if (
      loadError.value instanceof ApiClientError &&
      (loadError.value.isUnauthorized || loadError.value.status === 403)
    ) {
      return 'admin.error.forbidden';
    }
    return 'admin.oidc.load_failed';
  }

  function actionErrorKey(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    const map: Record<string, string> = {
      invalid_issuer: 'admin.oidc.notice.invalid_issuer',
      save_failed: 'admin.oidc.notice.failed',
      unlink_failed: 'admin.oidc.notice.failed',
      // The identity is the user's only way to sign in, so retrying the same request cannot succeed: the admin must change something else first.
      last_credential: 'admin.oidc.notice.last_credential',
    };
    return map[code] || 'admin.oidc.notice.failed';
  }

  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminOIDC();
      applyDefaults(data.value);
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  function payload() {
    return {
      enabled: enabled.value,
      issuer: issuer.value,
      client_id: clientId.value,
      scopes: scopes.value,
      claim_subject: claimSubject.value,
      claim_email: claimEmail.value,
      claim_name: claimName.value,
      claim_email_verified: claimEmailVerified.value,
      client_secret: clientSecret.value,
    };
  }

  async function save(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    notice.value = '';
    actionError.value = '';
    saving.value = true;
    try {
      await apiClient.saveAdminOIDC(payload());
      notice.value = 'admin.oidc.notice.saved';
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
      const result = await apiClient.testAdminOIDC(payload());
      if (result.ok) toast.success(t.value('admin.oidc.test.ok'));
      else if (result.code === 'no_issuer') toast.error(t.value('admin.oidc.test.no_issuer'));
      else toast.error(`${t.value('admin.oidc.test.failed_prefix')} ${result.message}`);
    } catch (err) {
      toast.error(t.value(actionErrorKey(err)));
    } finally {
      testing.value = false;
    }
  }

  async function unlink(row: AdminOIDCIdentity): Promise<void> {
    notice.value = '';
    actionError.value = '';
    if (!(await askConfirm({ title: t.value('admin.oidc.confirm_unlink'), destructive: true }))) return;
    try {
      await apiClient.unlinkAdminOIDCIdentity(row.id);
      notice.value = 'admin.oidc.notice.unlinked';
      await load();
    } catch (err) {
      actionError.value = actionErrorKey(err);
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
      testId="admin-oidc"
      children={() => (
        <>
          <AdminNav />
          <PageHeader
            title={t.value('admin.oidc.heading')}
            testId="admin-oidc-title"
            description={t.value('admin.oidc.intro')}
          />
          {loading.value ? (
            <Skeleton testId="admin-oidc-loading" label={t.value('common.loading')} lines={3} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="admin-oidc-failed" className="py-16 text-center">
                  <p role="alert" className="font-medium text-foreground">
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    type="button"
                    testId="admin-oidc-retry"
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
                            <form onSubmit={save} data-testid="admin-oidc-form">
                              <SettingsSection
                                title={t.value('admin.oidc.section.provider')}
                                description={t.value('admin.oidc.redirect_uri.hint')}
                                children={() => (
                                  <div className="grid max-w-2xl gap-5 sm:grid-cols-2">
                                    <label className="flex items-center gap-2 text-sm text-foreground sm:col-span-2">
                                      <Checkbox
                                        testId="admin-oidc-enabled"
                                        label={t.value('admin.oidc.enabled')}
                                        checked={enabled.value}
                                        bind_checked={(__next) => {
                                          enabled.value = __next;
                                        }}
                                      />{' '}
                                      {t.value('admin.oidc.enabled')}
                                    </label>
                                    <label className="block text-sm font-medium text-foreground sm:col-span-2">
                                      {t.value('admin.oidc.issuer')}{' '}
                                      <input
                                        data-testid="admin-oidc-issuer"
                                        className="field-input mt-1.5 w-full text-sm font-normal"
                                        value={issuer.value ?? ''}
                                        onInput={(__event) => {
                                          issuer.value = View.inputValue(__event.currentTarget, issuer.value);
                                        }}
                                      />
                                    </label>
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.oidc.client_id')}{' '}
                                      <input
                                        data-testid="admin-oidc-client-id"
                                        className="field-input mt-1.5 w-full text-sm font-normal"
                                        value={clientId.value ?? ''}
                                        onInput={(__event) => {
                                          clientId.value = View.inputValue(__event.currentTarget, clientId.value);
                                        }}
                                      />
                                    </label>
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.oidc.scopes')}{' '}
                                      <input
                                        data-testid="admin-oidc-scopes"
                                        className="field-input mt-1.5 w-full text-sm font-normal"
                                        value={scopes.value ?? ''}
                                        onInput={(__event) => {
                                          scopes.value = View.inputValue(__event.currentTarget, scopes.value);
                                        }}
                                      />
                                    </label>
                                    <label className="block text-sm font-medium text-foreground sm:col-span-2">
                                      {t.value('admin.oidc.client_secret')}{' '}
                                      <input
                                        type="password"
                                        data-testid="admin-oidc-secret"
                                        placeholder={configuredLabel(view.secret_configured)}
                                        className="field-input mt-1.5 w-full text-sm font-normal"
                                        value={clientSecret.value ?? ''}
                                        onInput={(__event) => {
                                          clientSecret.value = View.inputValue(
                                            __event.currentTarget,
                                            clientSecret.value,
                                          );
                                        }}
                                      />
                                      <span className="mt-1.5 block text-xs font-normal text-muted-foreground">
                                        {t.value('admin.oidc.client_secret.hint')}
                                      </span>
                                    </label>
                                    <div className="sm:col-span-2">
                                      <span className="block text-sm font-medium text-foreground">
                                        {t.value('admin.oidc.redirect_uri')}
                                      </span>
                                      <p
                                        data-testid="admin-oidc-redirect-uri"
                                        className="mt-1.5 select-all break-all rounded-md bg-surface px-3 py-2 font-mono text-[13px] text-foreground"
                                      >
                                        {view.redirect_uri}
                                      </p>
                                    </div>
                                  </div>
                                )}
                              />
                              <SettingsSection
                                title={t.value('admin.oidc.claims')}
                                description={t.value('admin.oidc.claims_hint')}
                                children={() => (
                                  <div className="grid max-w-2xl gap-5 sm:grid-cols-2">
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.oidc.claim.subject')}{' '}
                                      <input
                                        data-testid="admin-oidc-claim-subject"
                                        className="field-input mt-1.5 w-full font-mono text-sm font-normal"
                                        value={claimSubject.value ?? ''}
                                        onInput={(__event) => {
                                          claimSubject.value = View.inputValue(
                                            __event.currentTarget,
                                            claimSubject.value,
                                          );
                                        }}
                                      />
                                    </label>
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.oidc.claim.email')}{' '}
                                      <input
                                        data-testid="admin-oidc-claim-email"
                                        className="field-input mt-1.5 w-full font-mono text-sm font-normal"
                                        value={claimEmail.value ?? ''}
                                        onInput={(__event) => {
                                          claimEmail.value = View.inputValue(__event.currentTarget, claimEmail.value);
                                        }}
                                      />
                                    </label>
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.oidc.claim.name')}{' '}
                                      <input
                                        data-testid="admin-oidc-claim-name"
                                        className="field-input mt-1.5 w-full font-mono text-sm font-normal"
                                        value={claimName.value ?? ''}
                                        onInput={(__event) => {
                                          claimName.value = View.inputValue(__event.currentTarget, claimName.value);
                                        }}
                                      />
                                    </label>
                                    <label className="block text-sm font-medium text-foreground">
                                      {t.value('admin.oidc.claim.email_verified')}{' '}
                                      <input
                                        data-testid="admin-oidc-claim-email-verified"
                                        className="field-input mt-1.5 w-full font-mono text-sm font-normal"
                                        value={claimEmailVerified.value ?? ''}
                                        onInput={(__event) => {
                                          claimEmailVerified.value = View.inputValue(
                                            __event.currentTarget,
                                            claimEmailVerified.value,
                                          );
                                        }}
                                      />
                                    </label>
                                  </div>
                                )}
                              />
                              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border py-5">
                                <Button
                                  type="button"
                                  testId="admin-oidc-test"
                                  variant="outline"
                                  size="lg"
                                  loading={testing.value}
                                  onclick={test}
                                  children={() => (
                                    <>
                                      <PlugZap aria-hidden="true" className="size-4" />
                                      <span>{t.value('admin.oidc.test')}</span>
                                    </>
                                  )}
                                />
                                <Button
                                  type="submit"
                                  testId="admin-oidc-save"
                                  loading={saving.value}
                                  variant="primary"
                                  size="lg"
                                  children={() => t.value('admin.oidc.save')}
                                />
                              </div>
                            </form>
                            <SettingsSection
                              title={t.value('admin.oidc.identities.heading')}
                              testId="admin-oidc-identities"
                              class="first-of-type:border-t first-of-type:pt-8"
                              children={() => (
                                <>
                                  {view.identities.length === 0 ? (
                                    <p
                                      data-testid="admin-oidc-identities-empty"
                                      className="text-sm text-muted-foreground"
                                    >
                                      {t.value('admin.oidc.identities.empty')}
                                    </p>
                                  ) : (
                                    <div className={[listClasses.root, ' overflow-x-auto'].join('')}>
                                      <table className="w-full min-w-[560px] text-left text-sm">
                                        <thead className="border-b border-border bg-surface text-xs text-muted-foreground">
                                          <tr>
                                            <th className="px-4 py-2.5 font-medium">
                                              {t.value('admin.oidc.col.user')}
                                            </th>
                                            <th className="px-4 py-2.5 font-medium">
                                              {t.value('admin.oidc.col.subject')}
                                            </th>
                                            <th className="px-4 py-2.5 font-medium">
                                              {t.value('admin.oidc.col.linked')}
                                            </th>
                                            <th className="w-20 px-4 py-2.5">
                                              <span className="sr-only">{t.value('admin.oidc.col.actions')}</span>
                                            </th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border">
                                          {View.items(view.identities).map((row, __index) => (
                                            <View.Fragment key={View.keyFor(row.id)}>
                                              {
                                                <tr data-testid={['admin-oidc-identity-', row.id].join('')}>
                                                  <td className="px-4 py-2.5">
                                                    <div className="text-foreground">{row.username || '—'}</div>
                                                    <div className="text-[13px] text-muted-foreground">
                                                      {row.email || '—'}
                                                      {' · '}
                                                      {row.provider}
                                                    </div>
                                                  </td>
                                                  <td
                                                    title={row.subject}
                                                    className="max-w-56 truncate px-4 py-2.5 font-mono text-xs text-muted-foreground"
                                                  >
                                                    {row.subject}
                                                  </td>
                                                  <td className="px-4 py-2.5 tabular-nums text-muted-foreground">
                                                    {row.linked_at}
                                                  </td>
                                                  <td className="px-4 py-2.5 text-right">
                                                    <Button
                                                      variant="ghost"
                                                      size="sm"
                                                      testId={['admin-oidc-unlink-', row.id].join('')}
                                                      onclick={() => unlink(row)}
                                                      class="hover:bg-destructive-soft hover:text-destructive-foreground"
                                                      children={() => (
                                                        <>
                                                          <Unlink aria-hidden="true" className="size-4" />
                                                          <span>{t.value('admin.oidc.unlink')}</span>
                                                        </>
                                                      )}
                                                    />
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
                              )}
                            />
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
export default AdminOIDCView;
