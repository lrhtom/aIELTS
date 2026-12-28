import * as View from '../../react/view';
import { askConfirm } from '../../components/ui/confirm';
import Page from '../../components/ui/Page';
import { onMount } from '../../react/view';
import { t, localeStore } from '../../i18n';
import { formatBytes } from '../../format';
import { apiClient, ApiClientError } from '../../api';
import type { AdminUsersResponse, AdminUser } from '../../api';
import AdminNav from './AdminNav';
import Select from '../../components/ui/Select';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Dialog from '../../components/ui/Dialog';
import PageHeader from '../../components/ui/PageHeader';
import Pager from '../../components/ui/Pager';
import { listClasses, menuClasses } from '../../components/ui/variants';
import { toast } from '../../components/ui/toast';
import { DropdownMenu } from '../../react/primitives';
import {
  Ban,
  CheckCircle,
  Copy,
  FlaskConical,
  HardDrive,
  KeyRound,
  LogOut,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import EmptyState from '../../components/ui/EmptyState';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminUsersResponse | null;
}

type QuotaMode = 'default' | 'unlimited' | 'limit';
type ViewProps = Props;
const AdminUsersView = View.component<ViewProps>(function AdminUsersView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminUsersResponse | null>(initialData.value);

  const query = View.state(initialData.value?.query ?? '');
  const notice = View.state('');
  const actionError = View.state('');
  const tempPassword = View.state('');
  const creating = View.state(false);
  const createOpen = View.state(false);

  // Operation results are reported with a toast, not inserted as a banner at the top of the page. Errors from creating a user are shown in the dialog, and only go through toast while the dialog is closed.
  View.watch(() => {
    if (notice.value) {
      toast.success(t.value(notice.value));
      notice.value = '';
    }
  });

  View.watch(() => {
    if (actionError.value && !createOpen.value) {
      toast.error(t.value(actionError.value));
      actionError.value = '';
    }
  });

  async function copyTempPassword(): Promise<void> {
    try {
      await navigator.clipboard.writeText(tempPassword.value);
      toast.success(t.value('admin.users.temp_password_copied'));
    } catch {
      toast.error(t.value('notes.copy_failed'));
    }
  }

  const form = View.state({ username: '', email: '', display_name: '', password: '', role: 'user' });

  /** Stable error code → localized key; unknown codes fall back to the generic hint. */
  function actionErrorKey(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    const map: Record<string, string> = {
      self_forbidden: 'admin.users.notice.self_forbidden',
      last_admin: 'admin.users.notice.last_admin',
      confirm_required: 'admin.users.notice.confirm_required',
      invalid_role: 'admin.users.notice.invalid_role',
      invalid_user: 'admin.users.notice.invalid_user',
      save_failed: 'admin.users.notice.save_failed',
      create_failed: 'admin.users.notice.create_failed',
      invalid_quota: 'admin.users.quota.invalid',
      test_account_admin: 'admin.users.test_account.admin_forbidden',
    };
    return map[code] || 'admin.users.notice.save_failed';
  }

  function roleLabel(role: string): string {
    return t.value(role === 'admin' ? 'admin.users.role.admin' : 'admin.users.role.user');
  }

  function statusLabel(status: string): string {
    return t.value(status === 'disabled' ? 'admin.users.status.disabled' : 'admin.users.status.active');
  }

  async function load(page = 1): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminUsers({ q: query.value, page });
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
    return 'admin.users.load_failed';
  }

  /** Perform one action; reload the list on success, and map the stable code to a localized hint on failure. */
  async function run(fn: () => Promise<void>): Promise<void> {
    notice.value = '';
    actionError.value = '';
    try {
      await fn();
    } catch (err) {
      actionError.value = actionErrorKey(err);
      return;
    }
    await load(data.value?.page ?? 1);
  }

  /** Dangerous actions all go through one confirmation step; the server also refuses when confirm is missing. */
  async function confirmThen(messageKey: string, fn: () => Promise<void>): Promise<void> {
    if (!(await askConfirm({ title: t.value(messageKey), destructive: true }))) return;
    await run(fn);
  }

  async function create(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    notice.value = '';
    actionError.value = '';
    creating.value = true;
    try {
      await apiClient.createAdminUser(form.value);
      form.value = { username: '', email: '', display_name: '', password: '', role: 'user' };
      createOpen.value = false;
      notice.value = 'admin.users.notice.created';
      await load(1);
    } catch (err) {
      // The create validation error is a stable code from registerInputErrorCode, reusing the registration language pack's hints.
      const code = err instanceof ApiClientError ? err.code : '';
      actionError.value = [
        'username_required',
        'email_required',
        'email_invalid',
        'password_required',
        'password_too_short',
        'password_too_long',
        'password_too_common',
      ].includes(code)
        ? 'auth.error.' + code
        : 'admin.users.notice.create_failed';
    } finally {
      creating.value = false;
    }
  }

  async function toggleStatus(u: AdminUser): Promise<void> {
    if (u.status === 'disabled') {
      await run(async () => {
        await apiClient.setAdminUserStatus(u.id, 'enable');
        notice.value = 'admin.users.notice.updated';
      });
      return;
    }
    await confirmThen('admin.users.confirm_disable', async () => {
      await apiClient.setAdminUserStatus(u.id, 'disable');
      notice.value = 'admin.users.notice.updated';
    });
  }

  async function changeRole(u: AdminUser, role: string): Promise<void> {
    await confirmThen('admin.users.confirm_role', async () => {
      await apiClient.setAdminUserRole(u.id, role);
      notice.value = 'admin.users.notice.updated';
    });
  }

  async function toggleTestAccount(u: AdminUser): Promise<void> {
    const enabling = !u.test_account;
    const confirmed = await askConfirm({
      title: t.value(enabling ? 'admin.users.test_account.confirm_set' : 'admin.users.test_account.confirm_unset'),
      description: t.value(
        enabling ? 'admin.users.test_account.confirm_set_desc' : 'admin.users.test_account.confirm_unset_desc',
      ),
      destructive: enabling,
    });
    if (!confirmed) return;
    await run(async () => {
      await apiClient.setAdminUserTestAccount(u.id, enabling);
      notice.value = 'admin.users.notice.updated';
    });
  }

  async function resetPassword(u: AdminUser): Promise<void> {
    notice.value = '';
    actionError.value = '';
    tempPassword.value = '';
    if (!(await askConfirm({ title: t.value('admin.users.confirm_reset') }))) return;
    try {
      const res = await apiClient.resetAdminUserPassword(u.id);
      tempPassword.value = res.temp_password;
    } catch (err) {
      actionError.value = actionErrorKey(err);
    }
  }

  async function forceLogout(u: AdminUser): Promise<void> {
    await confirmThen('admin.users.confirm_logout', async () => {
      await apiClient.forceLogoutAdminUser(u.id);
      notice.value = 'admin.users.notice.updated';
    });
  }

  async function remove(u: AdminUser): Promise<void> {
    await confirmThen('admin.users.confirm_delete', async () => {
      await apiClient.deleteAdminUser(u.id);
      notice.value = 'admin.users.notice.deleted';
    });
  }

  // Per-user media quota dialog. The limit is typed in MiB, the unit an administrator thinks in, and sent in bytes.
  const MIB = 1024 * 1024;
  const quotaUser = View.state<AdminUser | null>(null);
  const quotaOpen = View.state(false);
  const quotaMode = View.state<QuotaMode>('default');
  const quotaMiB = View.state('');
  const quotaError = View.state('');
  const quotaSaving = View.state(false);

  /** The quota that applies to the user, in bytes; 0 is unlimited. */
  function effectiveQuota(u: AdminUser): number {
    return u.media_quota_bytes ?? data.value?.default_media_quota_bytes ?? 0;
  }

  /** "used / limit" for the list; an unlimited quota shows the usage with the word for unlimited. */
  function quotaSummary(u: AdminUser): string {
    const used = formatBytes(u.media_used_bytes, localeStore.value);
    const limit = effectiveQuota(u);
    return limit > 0
      ? `${used} / ${formatBytes(limit, localeStore.value)}`
      : `${used} / ${t.value('admin.users.quota.unlimited_short')}`;
  }

  function defaultQuotaLabel(): string {
    const bytes = data.value?.default_media_quota_bytes ?? 0;
    return bytes > 0 ? formatBytes(bytes, localeStore.value) : t.value('admin.users.quota.unlimited_short');
  }

  function openQuota(u: AdminUser): void {
    quotaUser.value = u;
    quotaError.value = '';
    if (u.media_quota_bytes === null) {
      quotaMode.value = 'default';
      quotaMiB.value = '';
    } else if (u.media_quota_bytes === 0) {
      quotaMode.value = 'unlimited';
      quotaMiB.value = '';
    } else {
      quotaMode.value = 'limit';
      quotaMiB.value = String(Math.round((u.media_quota_bytes / MIB) * 100) / 100);
    }
    quotaOpen.value = true;
  }

  async function saveQuota(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    const target = quotaUser.value;
    if (!target || quotaSaving.value) return;
    let body: { mode: 'default' } | { mode: 'unlimited' } | { mode: 'limit'; bytes: number };
    if (quotaMode.value === 'limit') {
      const mib = Number(quotaMiB.value);
      const bytes = Math.round(mib * MIB);
      if (!Number.isFinite(mib) || bytes <= 0) {
        quotaError.value = 'admin.users.quota.invalid';
        return;
      }
      body = { mode: 'limit', bytes };
    } else {
      body = { mode: quotaMode.value };
    }
    quotaSaving.value = true;
    quotaError.value = '';
    try {
      await apiClient.setAdminUserMediaQuota(target.id, body);
      quotaOpen.value = false;
      notice.value = 'admin.users.notice.updated';
      await load(data.value?.page ?? 1);
    } catch (err) {
      quotaError.value = actionErrorKey(err);
    } finally {
      quotaSaving.value = false;
    }
  }

  onMount(() => {
    if (initialData.value === null && initialError.value === null) {
      load(1);
    }
  });
  return () => (
    <>
      <Page
        testId="admin-users"
        children={() => (
          <>
            <AdminNav />
            <PageHeader
              title={t.value('admin.users.heading')}
              testId="admin-users-title"
              actions={() => (
                <Button
                  testId="admin-users-create-open"
                  variant="primary"
                  size="lg"
                  onclick={() => {
                    actionError.value = '';
                    createOpen.value = true;
                  }}
                  children={() => (
                    <>
                      <Plus aria-hidden="true" className="size-4" /> {t.value('admin.users.create_heading')}
                    </>
                  )}
                />
              )}
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                load(1);
              }}
              data-testid="admin-users-search"
              className="mb-3 flex items-center gap-2"
            >
              <label className="relative flex w-full items-center sm:w-80">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
                />
                <input
                  type="search"
                  data-testid="admin-users-search-input"
                  aria-label={t.value('admin.users.search_label')}
                  placeholder={t.value('admin.users.search_placeholder')}
                  className="field-input w-full pl-8 text-sm"
                  value={query.value ?? ''}
                  onInput={(__event) => {
                    query.value = View.inputValue(__event.currentTarget, query.value);
                  }}
                />
              </label>
              <Button
                type="submit"
                testId="admin-users-search-submit"
                variant="outline"
                size="lg"
                children={() => (
                  <>
                    <Search aria-hidden="true" className="size-4" />
                    <span>{t.value('admin.users.search_submit')}</span>
                  </>
                )}
              />
            </form>
            {tempPassword.value ? (
              <>
                {' '}
                <div
                  data-testid="admin-users-temp-password"
                  role="status"
                  className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/5 px-4 py-2.5 text-sm animate-in fade-in-0 slide-in-from-top-1 duration-200"
                >
                  <span className="text-muted-foreground">{t.value('admin.users.temp_password_label')}</span>
                  <span className="select-all font-mono font-semibold text-foreground">{tempPassword.value}</span>
                  <span className="flex-1" />
                  <Button
                    variant="outline"
                    size="sm"
                    onclick={copyTempPassword}
                    children={() => (
                      <>
                        <Copy aria-hidden="true" className="size-3.5" />
                        {t.value('deck.sharing.copy')}
                      </>
                    )}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    label={t.value('deck.sharing.dismiss')}
                    onclick={() => (tempPassword.value = '')}
                    children={() => <X aria-hidden="true" className="size-4" />}
                  />
                </div>
              </>
            ) : null}
            {loading.value ? (
              <Skeleton testId="admin-users-loading" label={t.value('common.loading')} lines={3} />
            ) : (
              <>
                {loadError.value ? (
                  <div data-testid="admin-users-failed" className="py-16 text-center">
                    <p role="alert" className="font-medium text-foreground">
                      {t.value(loadErrorKey())}
                    </p>
                    <Button
                      type="button"
                      testId="admin-users-retry"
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
                              {view.users.length === 0 ? (
                                <EmptyState
                                  testId="admin-users-empty"
                                  icon={Users}
                                  text={t.value('admin.users.empty')}
                                />
                              ) : (
                                <>
                                  <div className={[listClasses.root, ' overflow-x-auto'].join('')}>
                                    <table className="w-full min-w-[860px] text-left text-sm">
                                      <thead className="border-b border-border bg-surface text-xs text-muted-foreground">
                                        <tr>
                                          <th className="px-4 py-2.5 font-medium">{t.value('admin.users.col.user')}</th>
                                          <th className="px-4 py-2.5 font-medium">{t.value('admin.users.col.role')}</th>
                                          <th className="px-4 py-2.5 font-medium">
                                            {t.value('admin.users.col.status')}
                                          </th>
                                          <th className="px-4 py-2.5 text-right font-medium">
                                            {t.value('admin.users.col.decks')}
                                          </th>
                                          <th className="px-4 py-2.5 text-right font-medium">
                                            {t.value('admin.users.col.cards')}
                                          </th>
                                          <th className="px-4 py-2.5 text-right font-medium">
                                            {t.value('admin.users.col.reviews')}
                                          </th>
                                          <th className="px-4 py-2.5 text-right font-medium">
                                            {t.value('admin.users.col.media')}
                                          </th>
                                          <th className="w-14 px-4 py-2.5">
                                            <span className="sr-only">{t.value('admin.users.col.actions')}</span>
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border">
                                        {View.items(view.users).map((u, __index) => (
                                          <View.Fragment key={View.keyFor(u.id)}>
                                            {
                                              <tr
                                                data-testid={['admin-users-row-', u.id].join('')}
                                                className="transition-colors hover:bg-muted/40"
                                              >
                                                <td className="px-4 py-2.5">
                                                  <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-medium text-foreground">{u.username}</span>
                                                    {u.test_account ? (
                                                      <Badge
                                                        variant="warning"
                                                        testId={['admin-users-test-badge-', u.id].join('')}
                                                        children={() => t.value('admin.users.test_account.badge')}
                                                      />
                                                    ) : null}
                                                  </div>
                                                  <div className="text-[13px] text-muted-foreground">{u.email}</div>
                                                </td>
                                                <td className="px-4 py-2.5">
                                                  <Badge
                                                    variant={u.role === 'admin' ? 'info' : 'neutral'}
                                                    children={() => roleLabel(u.role)}
                                                  />
                                                </td>
                                                <td className="px-4 py-2.5">
                                                  <Badge
                                                    variant={u.status === 'disabled' ? 'danger' : 'success'}
                                                    children={() => statusLabel(u.status)}
                                                  />
                                                </td>
                                                <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                  {u.decks}
                                                </td>
                                                <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                  {u.cards}
                                                </td>
                                                <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                  {u.reviews}
                                                </td>
                                                <td
                                                  data-testid={['admin-users-media-', u.id].join('')}
                                                  className="px-4 py-2.5 text-right tabular-nums text-muted-foreground"
                                                >
                                                  <div className="whitespace-nowrap">{quotaSummary(u)}</div>
                                                  {u.media_quota_bytes !== null ? (
                                                    <div className="text-[11px] text-brand">
                                                      {t.value('admin.users.quota.custom_badge')}
                                                    </div>
                                                  ) : null}
                                                </td>
                                                <td className="px-4 py-2.5 text-right">
                                                  <DropdownMenu.Root>
                                                    <DropdownMenu.Trigger
                                                      data-testid={['admin-users-menu-', u.id].join('')}
                                                      aria-label={t.value('admin.users.col.actions')}
                                                      className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground data-[state=open]:bg-muted cursor-pointer"
                                                    >
                                                      <MoreHorizontal aria-hidden="true" className="size-4" />
                                                    </DropdownMenu.Trigger>
                                                    <DropdownMenu.Portal>
                                                      <DropdownMenu.Content
                                                        align="end"
                                                        sideOffset={4}
                                                        className={menuClasses.content}
                                                      >
                                                        <DropdownMenu.Item
                                                          data-testid={['admin-users-status-', u.id].join('')}
                                                          onSelect={() => toggleStatus(u)}
                                                          className={menuClasses.item}
                                                        >
                                                          {u.status === 'disabled' ? (
                                                            <>
                                                              <CheckCircle aria-hidden="true" />
                                                              {t.value('admin.users.enable')}
                                                            </>
                                                          ) : (
                                                            <>
                                                              <Ban aria-hidden="true" />
                                                              {t.value('admin.users.disable')}
                                                            </>
                                                          )}
                                                        </DropdownMenu.Item>
                                                        {u.role === 'admin' || !u.test_account ? (
                                                          <DropdownMenu.Item
                                                            data-testid={['admin-users-role-', u.id].join('')}
                                                            onSelect={() =>
                                                              changeRole(u, u.role === 'admin' ? 'user' : 'admin')
                                                            }
                                                            className={menuClasses.item}
                                                          >
                                                            {u.role === 'admin' ? (
                                                              <>
                                                                <User aria-hidden="true" />
                                                                {t.value('admin.users.make_user')}
                                                              </>
                                                            ) : (
                                                              <>
                                                                <Shield aria-hidden="true" />
                                                                {t.value('admin.users.make_admin')}
                                                              </>
                                                            )}
                                                          </DropdownMenu.Item>
                                                        ) : null}
                                                        {u.role !== 'admin' ? (
                                                          <DropdownMenu.Item
                                                            data-testid={['admin-users-test-account-', u.id].join('')}
                                                            onSelect={() => toggleTestAccount(u)}
                                                            className={menuClasses.item}
                                                          >
                                                            <FlaskConical aria-hidden="true" />
                                                            {u.test_account ? (
                                                              <>{t.value('admin.users.test_account.unset')}</>
                                                            ) : (
                                                              <>{t.value('admin.users.test_account.set')}</>
                                                            )}
                                                          </DropdownMenu.Item>
                                                        ) : null}
                                                        <DropdownMenu.Item
                                                          data-testid={['admin-users-password-', u.id].join('')}
                                                          onSelect={() => resetPassword(u)}
                                                          className={menuClasses.item}
                                                        >
                                                          <KeyRound aria-hidden="true" />
                                                          {t.value('admin.users.reset_password')}
                                                        </DropdownMenu.Item>
                                                        <DropdownMenu.Item
                                                          data-testid={['admin-users-quota-', u.id].join('')}
                                                          onSelect={() => openQuota(u)}
                                                          className={menuClasses.item}
                                                        >
                                                          <HardDrive aria-hidden="true" />
                                                          {t.value('admin.users.quota.open')}
                                                          {'… '}
                                                        </DropdownMenu.Item>
                                                        <DropdownMenu.Item
                                                          data-testid={['admin-users-logout-', u.id].join('')}
                                                          onSelect={() => forceLogout(u)}
                                                          className={menuClasses.item}
                                                        >
                                                          <LogOut aria-hidden="true" />
                                                          {t.value('admin.users.force_logout')}
                                                        </DropdownMenu.Item>
                                                        <DropdownMenu.Separator className={menuClasses.separator} />
                                                        <DropdownMenu.Item
                                                          data-testid={['admin-users-delete-', u.id].join('')}
                                                          onSelect={() => remove(u)}
                                                          className={menuClasses.destructiveItem}
                                                        >
                                                          <Trash2 aria-hidden="true" />
                                                          {t.value('admin.users.delete')}
                                                          {'… '}
                                                        </DropdownMenu.Item>
                                                      </DropdownMenu.Content>
                                                    </DropdownMenu.Portal>
                                                  </DropdownMenu.Root>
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
                                    testIdPrefix="admin-users"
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
      <Dialog
        title={t.value('admin.users.create_heading')}
        size="lg"
        testId="admin-users-create-dialog"
        open={createOpen.value}
        bind_open={(__next) => {
          createOpen.value = __next;
        }}
        children={() => (
          <form onSubmit={create} data-testid="admin-users-create" className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium text-foreground">
              {t.value('admin.users.field.username')}{' '}
              <input
                data-testid="admin-users-create-username"
                className="field-input mt-1.5 w-full text-sm font-normal"
                value={form.value.username ?? ''}
                onInput={(__event) => {
                  form.value.username = View.inputValue(__event.currentTarget, form.value.username);
                }}
              />
            </label>
            <label className="block text-sm font-medium text-foreground">
              {t.value('admin.users.field.display_name')}{' '}
              <input
                data-testid="admin-users-create-display"
                className="field-input mt-1.5 w-full text-sm font-normal"
                value={form.value.display_name ?? ''}
                onInput={(__event) => {
                  form.value.display_name = View.inputValue(__event.currentTarget, form.value.display_name);
                }}
              />
            </label>
            <label className="block text-sm font-medium text-foreground sm:col-span-2">
              {t.value('admin.users.field.email')}{' '}
              <input
                data-testid="admin-users-create-email"
                type="email"
                className="field-input mt-1.5 w-full text-sm font-normal"
                value={form.value.email ?? ''}
                onInput={(__event) => {
                  form.value.email = View.inputValue(__event.currentTarget, form.value.email);
                }}
              />
            </label>
            <label className="block text-sm font-medium text-foreground">
              {t.value('admin.users.field.password')}{' '}
              <input
                data-testid="admin-users-create-password"
                type="password"
                className="field-input mt-1.5 w-full text-sm font-normal"
                value={form.value.password ?? ''}
                onInput={(__event) => {
                  form.value.password = View.inputValue(__event.currentTarget, form.value.password);
                }}
              />
            </label>
            <div>
              <span className="block text-sm font-medium text-foreground">{t.value('admin.users.field.role')}</span>
              <Select
                testId="admin-users-create-role"
                ariaLabel={t.value('admin.users.field.role')}
                options={[
                  { value: 'user', label: t.value('admin.users.role.user') },
                  { value: 'admin', label: t.value('admin.users.role.admin') },
                ]}
                class="mt-1.5"
                value={form.value.role}
                bind_value={(__next) => {
                  form.value.role = __next;
                }}
              />
            </div>
            {actionError.value ? (
              <p
                data-testid="admin-users-error"
                role="alert"
                className="text-sm text-destructive-foreground sm:col-span-2"
              >
                {t.value(actionError.value)}
              </p>
            ) : null}
            <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
              <Button
                variant="outline"
                size="lg"
                onclick={() => (createOpen.value = false)}
                children={() => t.value('common.cancel')}
              />
              <Button
                type="submit"
                testId="admin-users-create-submit"
                loading={creating.value}
                variant="primary"
                size="lg"
                children={() => <>{t.value('admin.users.create_submit')}</>}
              />
            </div>
          </form>
        )}
      />
      <Dialog
        title={t.value('admin.users.quota.title', { name: quotaUser.value?.username ?? '' })}
        description={t.value('admin.users.quota.description')}
        testId="admin-users-quota-dialog"
        open={quotaOpen.value}
        bind_open={(__next) => {
          quotaOpen.value = __next;
        }}
        children={() => (
          <form onSubmit={saveQuota} data-testid="admin-users-quota-form" className="space-y-4">
            {quotaUser.value ? (
              <p data-testid="admin-users-quota-usage" className="text-sm text-muted-foreground">
                {t.value('admin.users.quota.used', {
                  used: formatBytes(quotaUser.value.media_used_bytes, localeStore.value),
                })}
              </p>
            ) : null}
            <div>
              <span className="block text-sm font-medium text-foreground">{t.value('admin.users.quota.mode')}</span>
              <Select
                value={quotaMode.value}
                onValueChange={(next) => {
                  quotaMode.value = next as QuotaMode;
                  quotaError.value = '';
                }}
                testId="admin-users-quota-mode"
                ariaLabel={t.value('admin.users.quota.mode')}
                options={[
                  {
                    value: 'default',
                    label: t.value('admin.users.quota.mode.default', { quota: defaultQuotaLabel() }),
                  },
                  { value: 'unlimited', label: t.value('admin.users.quota.mode.unlimited') },
                  { value: 'limit', label: t.value('admin.users.quota.mode.limit') },
                ]}
                class="mt-1.5 w-full"
              />
            </div>
            {quotaMode.value === 'limit' ? (
              <>
                <label className="block text-sm font-medium text-foreground">
                  {t.value('admin.users.quota.limit_mib')}{' '}
                  <input
                    data-testid="admin-users-quota-mib"
                    type="number"
                    min="0.01"
                    step="any"
                    inputMode="decimal"
                    className="field-input mt-1.5 w-full text-sm font-normal"
                    value={quotaMiB.value ?? ''}
                    onInput={(__event) => {
                      quotaMiB.value = View.inputValue(__event.currentTarget, quotaMiB.value);
                    }}
                  />
                </label>
                <p className="text-xs text-muted-foreground">{t.value('admin.users.quota.limit_hint')}</p>
              </>
            ) : null}
            {quotaError.value ? (
              <p data-testid="admin-users-quota-error" role="alert" className="text-sm text-destructive-foreground">
                {t.value(quotaError.value)}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="lg"
                onclick={() => (quotaOpen.value = false)}
                children={() => t.value('common.cancel')}
              />
              <Button
                type="submit"
                testId="admin-users-quota-submit"
                loading={quotaSaving.value}
                variant="primary"
                size="lg"
                children={() => <>{t.value('admin.users.quota.save')}</>}
              />
            </div>
          </form>
        )}
      />
    </>
  );
});
export default AdminUsersView;
