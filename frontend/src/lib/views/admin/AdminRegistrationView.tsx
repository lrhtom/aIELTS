import * as View from '../../react/view';
import { entry } from '../../i18n/entry';
import { askConfirm } from '../../components/ui/confirm';
import Page from '../../components/ui/Page';
import { onMount } from '../../react/view';
import { t } from '../../i18n';
import { apiClient, ApiClientError } from '../../api';
import type { AdminRegistrationResponse, AdminInvite } from '../../api';
import AdminNav from './AdminNav';
import PageHeader from '../../components/ui/PageHeader';
import SettingsSection from '../../components/ui/SettingsSection';
import SegmentedControl from '../../components/ui/SegmentedControl';
import Badge from '../../components/ui/Badge';
import { listClasses } from '../../components/ui/variants';
import { toast } from '../../components/ui/toast';
import { Link2, RefreshCw, X } from 'lucide-react';
import Select from '../../components/ui/Select';
import Checkbox from '../../components/ui/Checkbox';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminRegistrationResponse | null;
}
type ViewProps = Props;
const AdminRegistrationView = View.component<ViewProps>(function AdminRegistrationView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminRegistrationResponse | null>(initialData.value);

  const policy = View.state(initialData.value?.policy ?? 'closed');

  const emailDomains = View.state(initialData.value?.email_domains ?? '');
  const notice = View.state('');
  const actionError = View.state('');
  const saving = View.state(false);
  const form = View.state<{ email: string; role: string; expires_days: string; send_email: boolean }>({
    email: '',
    role: 'user',
    expires_days: '',
    send_email: true,
  });

  const policies = ['open', 'invite', 'closed'];

  /** Mail-send result code → localized key; an empty code means no send was requested, falling back to "invitation created". */
  function mailNoticeKey(code: string): string {
    const map: Record<string, string> = {
      invite_mail_queued: 'admin.registration.notice.mail_queued',
      invite_mail_unconfigured: 'admin.registration.notice.mail_unconfigured',
      invite_mail_failed: 'admin.registration.notice.mail_failed',
      invite_mail_opted_out: 'admin.registration.notice.mail_opted_out',
    };
    return map[code] || 'admin.registration.notice.invite_created';
  }

  function actionErrorKey(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    const map: Record<string, string> = {
      invalid_policy: 'admin.registration.notice.invalid_policy',
      invite_invalid: 'admin.registration.notice.invite_invalid',
      invite_create_failed: 'admin.registration.notice.invite_create_failed',
      save_failed: 'admin.registration.notice.save_failed',
    };
    return map[code] || 'admin.registration.notice.save_failed';
  }

  function statusLabel(status: string): string {
    return t.value('admin.registration.status.' + status);
  }

  function inviteRoleLabel(role: string): string {
    return role === 'admin' ? entry.value.admin : role === 'teacher' ? entry.value.teacher : entry.value.student;
  }

  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminRegistration();
      policy.value = data.value.policy;
      emailDomains.value = data.value.email_domains;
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
    return 'admin.registration.load_failed';
  }

  async function savePolicy(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    notice.value = '';
    actionError.value = '';
    saving.value = true;
    try {
      await apiClient.saveAdminRegistration({ policy: policy.value, email_domains: emailDomains.value });
      notice.value = 'admin.registration.notice.saved';
    } catch (err) {
      actionError.value = actionErrorKey(err);
    } finally {
      saving.value = false;
    }
  }

  async function createInvite(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    notice.value = '';
    actionError.value = '';
    const days = form.value.expires_days.trim() === '' ? null : Number(form.value.expires_days);
    if (days !== null && (!Number.isInteger(days) || days < 0)) {
      actionError.value = 'admin.registration.notice.invite_create_failed';
      return;
    }
    try {
      const res = await apiClient.createAdminInvite({
        email: form.value.email,
        role: form.value.role,
        expires_days: days,
        send_email: form.value.send_email,
      });
      notice.value = mailNoticeKey(res.mail_notice);
      form.value = { email: '', role: 'user', expires_days: '', send_email: true };
      await load();
    } catch (err) {
      actionError.value = actionErrorKey(err);
    }
  }

  async function revoke(inv: AdminInvite): Promise<void> {
    notice.value = '';
    actionError.value = '';
    if (!(await askConfirm({ title: t.value('admin.registration.revoke'), destructive: true }))) return;
    try {
      await apiClient.revokeAdminInvite(inv.id);
      notice.value = 'admin.registration.notice.invite_revoked';
      await load();
    } catch (err) {
      actionError.value = actionErrorKey(err);
    }
  }

  async function copyLink(inv: AdminInvite): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(inv.link);
      notice.value = inv.link;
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
      testId="admin-registration"
      children={() => (
        <>
          <AdminNav />
          <PageHeader
            title={t.value('admin.registration.heading')}
            testId="admin-registration-title"
            description={t.value('admin.registration.intro')}
          />
          {loading.value ? (
            <Skeleton testId="admin-registration-loading" label={t.value('common.loading')} lines={3} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="admin-registration-failed" className="py-16 text-center">
                  <p role="alert" className="font-medium text-foreground">
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    type="button"
                    testId="admin-registration-retry"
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
                              title={t.value('admin.registration.policy_heading')}
                              children={() => (
                                <form
                                  onSubmit={savePolicy}
                                  data-testid="admin-registration-policy"
                                  className="max-w-xl space-y-5"
                                >
                                  <SegmentedControl
                                    value={policy.value}
                                    onValueChange={(next) => (policy.value = next as typeof policy.value)}
                                    ariaLabel={t.value('admin.registration.policy_heading')}
                                    itemTestIdPrefix="admin-registration-policy-"
                                    options={policies.map((p) => ({
                                      value: p,
                                      label: t.value('admin.registration.policy.' + p),
                                    }))}
                                  />
                                  <label className="block text-sm font-medium text-foreground">
                                    {t.value('admin.registration.allowlist_label')}{' '}
                                    <input
                                      data-testid="admin-registration-domains"
                                      className="field-input mt-1.5 w-full text-sm font-normal"
                                      value={emailDomains.value ?? ''}
                                      onInput={(__event) => {
                                        emailDomains.value = View.inputValue(__event.currentTarget, emailDomains.value);
                                      }}
                                    />
                                    <span className="mt-1.5 block text-xs font-normal text-muted-foreground">
                                      {t.value('admin.registration.allowlist_hint')}
                                    </span>
                                  </label>
                                  <Button
                                    type="submit"
                                    testId="admin-registration-save"
                                    loading={saving.value}
                                    variant="primary"
                                    size="lg"
                                    children={() => t.value('admin.registration.save')}
                                  />
                                </form>
                              )}
                            />
                            <SettingsSection
                              title={t.value('admin.registration.invites_heading')}
                              description={t.value('admin.registration.invites_hint')}
                              children={() => (
                                <>
                                  <form
                                    onSubmit={createInvite}
                                    data-testid="admin-registration-invite-create"
                                    className="space-y-3"
                                  >
                                    {' '}
                                    <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                                      <label className="block text-sm font-medium text-foreground">
                                        {t.value('admin.registration.field.email')}{' '}
                                        <input
                                          data-testid="admin-registration-invite-email"
                                          type="email"
                                          className="field-input mt-1.5 w-full text-sm font-normal"
                                          value={form.value.email ?? ''}
                                          onInput={(__event) => {
                                            form.value.email = View.inputValue(__event.currentTarget, form.value.email);
                                          }}
                                        />
                                      </label>
                                      <div>
                                        <span className="block text-sm font-medium text-foreground">
                                          {t.value('admin.registration.field.role')}
                                        </span>
                                        <Select
                                          testId="admin-registration-invite-role"
                                          ariaLabel={t.value('admin.registration.field.role')}
                                          options={[
                                            { value: 'user', label: entry.value.student },
                                            { value: 'teacher', label: entry.value.teacher },
                                            { value: 'admin', label: entry.value.admin },
                                          ]}
                                          class="mt-1.5"
                                          value={form.value.role}
                                          bind_value={(__next) => {
                                            form.value.role = __next;
                                          }}
                                        />
                                      </div>
                                      <label className="block text-sm font-medium text-foreground">
                                        {t.value('admin.registration.field.expires_days')}{' '}
                                        <input
                                          data-testid="admin-registration-invite-expires"
                                          inputMode="numeric"
                                          placeholder={t.value('admin.registration.field.expires_placeholder')}
                                          className="field-input mt-1.5 w-full text-sm font-normal"
                                          value={form.value.expires_days ?? ''}
                                          onInput={(__event) => {
                                            form.value.expires_days = View.inputValue(
                                              __event.currentTarget,
                                              form.value.expires_days,
                                            );
                                          }}
                                        />
                                      </label>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                      <label className="flex items-center gap-2 text-sm text-foreground">
                                        <Checkbox
                                          testId="admin-registration-invite-send"
                                          label={t.value('admin.registration.field.send_email')}
                                          checked={form.value.send_email}
                                          bind_checked={(__next) => {
                                            form.value.send_email = __next;
                                          }}
                                        />{' '}
                                        {t.value('admin.registration.field.send_email')}
                                      </label>
                                      <Button
                                        type="submit"
                                        testId="admin-registration-invite-submit"
                                        variant="outline"
                                        size="lg"
                                        children={() => (
                                          <>
                                            <Link2 aria-hidden="true" className="size-4" />
                                            <span>{t.value('admin.registration.invite_submit')}</span>
                                          </>
                                        )}
                                      />
                                    </div>
                                  </form>
                                  {view.invites.length === 0 ? (
                                    <p
                                      data-testid="admin-registration-invites-empty"
                                      className="mt-5 text-sm text-muted-foreground"
                                    >
                                      {t.value('admin.registration.invites_empty')}
                                    </p>
                                  ) : (
                                    <div className={[listClasses.root, ' mt-5 overflow-x-auto'].join('')}>
                                      <table className="w-full min-w-[640px] text-left text-sm">
                                        <thead className="border-b border-border bg-surface text-xs text-muted-foreground">
                                          <tr>
                                            <th className="px-4 py-2.5 font-medium">
                                              {t.value('admin.registration.col.email')}
                                            </th>
                                            <th className="px-4 py-2.5 font-medium">
                                              {t.value('admin.registration.col.status')}
                                            </th>
                                            <th className="px-4 py-2.5 font-medium">
                                              {t.value('admin.registration.col.expires')}
                                            </th>
                                            <th className="px-4 py-2.5 font-medium">
                                              {t.value('admin.registration.col.used_by')}
                                            </th>
                                            <th className="w-24 px-4 py-2.5">
                                              <span className="sr-only">
                                                {t.value('admin.registration.col.actions')}
                                              </span>
                                            </th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border">
                                          {View.items(view.invites).map((inv, __index) => (
                                            <View.Fragment key={View.keyFor(inv.id)}>
                                              {
                                                <tr data-testid={['admin-registration-invite-', inv.id].join('')}>
                                                  <td className="px-4 py-2.5">
                                                    <div className="text-foreground">{inv.email || '—'}</div>
                                                    <div className="text-[13px] text-muted-foreground">
                                                      {inviteRoleLabel(inv.role)}
                                                      {' · '}
                                                      {inv.created_at}
                                                    </div>
                                                  </td>
                                                  <td className="px-4 py-2.5">
                                                    <Badge
                                                      variant={inv.status === 'active' ? 'success' : 'neutral'}
                                                      children={() => statusLabel(inv.status)}
                                                    />
                                                  </td>
                                                  <td className="px-4 py-2.5 tabular-nums text-muted-foreground">
                                                    {inv.expires_at || '—'}
                                                  </td>
                                                  <td className="px-4 py-2.5 text-muted-foreground">
                                                    {inv.used_by || '—'}
                                                  </td>
                                                  <td className="px-4 py-2.5">
                                                    <div className="flex justify-end gap-0.5">
                                                      <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        testId={['admin-registration-copy-', inv.id].join('')}
                                                        label={t.value('admin.registration.copy_link')}
                                                        title={t.value('admin.registration.copy_link')}
                                                        onclick={() => copyLink(inv)}
                                                        children={() => <Link2 aria-hidden="true" className="size-4" />}
                                                      />
                                                      {inv.status === 'active' ? (
                                                        <Button
                                                          variant="ghost"
                                                          size="icon"
                                                          testId={['admin-registration-revoke-', inv.id].join('')}
                                                          label={t.value('admin.registration.revoke')}
                                                          title={t.value('admin.registration.revoke')}
                                                          onclick={() => revoke(inv)}
                                                          class="hover:bg-destructive-soft hover:text-destructive-foreground"
                                                          children={() => <X aria-hidden="true" className="size-4" />}
                                                        />
                                                      ) : null}
                                                    </div>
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
export default AdminRegistrationView;
