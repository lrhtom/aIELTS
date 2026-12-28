import * as View from '../../react/view';
import { onMount } from '../../react/view';
import { t, localeStore } from '../../i18n';
import { formatDate } from '../../format';
import { apiClient, ApiClientError } from '../../api';
import type { IdentitiesResponse, IdentityItem } from '../../api';
import { authStore, timeZoneStore } from '../../auth';
import SettingsSection from '../ui/SettingsSection';
import Button from '../ui/Button';
import Skeleton from '../ui/Skeleton';
import { toast } from '../ui/toast';
import { askConfirm } from '../ui/confirm';
import { RefreshCw, Unlink } from 'lucide-react';

/**
 * Linked sign-in identities (security page): lists the OIDC identities bound to the account, starts a new link, and removes one.
 *
 * The bind flow leaves the SPA for the provider's authorize URL, so navigation is an injectable prop: the component has no
 * other reason to touch window.location, and a mount test can observe the destination without a real navigation.
 *
 * `initial` exists for SSR tests: when it is provided the component renders that state and does not fetch; when it is null
 * (the default) the component fetches on mount.
 */
interface Props {
  initial?: IdentitiesResponse | null;
  /** Where a successful bind sends the browser; the default performs the real navigation. */
  navigate?: (url: string) => void;
}
type ViewProps = Props;
const IdentitySection = View.component<ViewProps>(function IdentitySection(__input) {
  const initial = View.prop(__input, 'initial', () => null);
  const navigate = View.prop(__input, 'navigate', () => (url: string) => {
    window.location.assign(url);
  });

  const data = View.state<IdentitiesResponse | null>(initial.value);

  const loading = View.state(initial.value === null);
  const loadError = View.state<Error | null>(null);
  const binding = View.state(false);
  const unlinkingId = View.state<string | null>(null);

  /** Only a passwordless account whose single identity is its last way in cannot remove that identity. */
  const lastCredential = View.computed(
    () => data.value?.identities.length === 1 && authStore.value.user?.has_password === false,
  );

  const hidden = View.computed(
    () => data.value !== null && !data.value.oidc_enabled && data.value.identities.length === 0,
  );

  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getIdentities();
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  /**
   * The provider redirects back to ?identity=..., so the outcome is reported once here and the query is removed from the
   * address: a reload would otherwise repeat a toast about an event that already ended.
   */
  function consumeIdentityQuery(): void {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('identity');
    if (!outcome) return;
    if (outcome === 'linked') {
      toast.success(t.value('settings.identity.toast.linked'));
    } else if (outcome === 'taken') {
      toast.error(t.value('settings.identity.toast.taken'));
    } else if (outcome === 'failed') {
      toast.error(t.value('settings.identity.toast.failed'));
    } else if (outcome === 'session') {
      toast.error(t.value('settings.identity.toast.session'));
    }
    params.delete('identity');
    const query = params.toString();
    const cleaned = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
    history.replaceState(null, '', cleaned);
  }

  async function bind(): Promise<void> {
    binding.value = true;
    try {
      const res = await apiClient.beginIdentityBind();
      // Keep the loading state: the page is about to be replaced by the provider's page.
      navigate.value(res.authorize_url);
    } catch (err) {
      binding.value = false;
      const code = err instanceof ApiClientError ? err.code : '';
      if (code === 'oidc_unavailable') {
        toast.error(t.value('settings.identity.bind_unavailable'));
      } else if (code === 'busy') {
        toast.error(t.value('settings.identity.bind_busy'));
      } else {
        toast.error(t.value('settings.identity.bind_failed'));
      }
    }
  }

  async function unlink(identity: IdentityItem): Promise<void> {
    const confirmed = await askConfirm({
      title: t.value('settings.identity.confirm.unlink_title'),
      description: t.value('settings.identity.confirm.unlink_desc'),
      confirmLabel: t.value('settings.identity.unlink'),
      destructive: true,
    });
    if (!confirmed) return;
    unlinkingId.value = identity.id;
    try {
      await apiClient.unlinkIdentity(identity.id);
      toast.success(t.value('settings.identity.toast.unlinked'));
      await load();
    } catch (err) {
      const code = err instanceof ApiClientError ? err.code : '';
      toast.error(
        t.value(code === 'last_credential' ? 'settings.identity.last_credential' : 'settings.identity.unlink_failed'),
      );
    } finally {
      unlinkingId.value = null;
    }
  }

  onMount(() => {
    consumeIdentityQuery();
    if (initial.value === null) {
      void load();
    }
  });
  return () => (
    <>
      {!hidden.value ? (
        <SettingsSection
          title={t.value('settings.identity.heading')}
          description={t.value('settings.identity.intro')}
          testId="settings-identities"
          children={() => (
            <>
              {loading.value ? (
                <Skeleton testId="identities-loading" label={t.value('common.loading')} />
              ) : (
                <>
                  {loadError.value ? (
                    <>
                      <p role="alert" data-testid="identities-failed" className="text-sm text-warning">
                        {t.value('settings.identity.load_failed')}
                      </p>
                      <Button
                        type="button"
                        testId="identities-retry"
                        variant="outline"
                        size="sm"
                        onclick={() => load()}
                        class="mt-3"
                        children={() => (
                          <>
                            <RefreshCw aria-hidden="true" className="size-4" />
                            <span>{t.value('common.retry')}</span>
                          </>
                        )}
                      />
                    </>
                  ) : (
                    <>
                      {data.value ? (
                        <>
                          {data.value.identities.length === 0 ? (
                            <p data-testid="identities-empty" className="text-sm text-muted-foreground">
                              {t.value('settings.identity.empty')}
                            </p>
                          ) : (
                            <>
                              {' '}
                              <div className="-mx-1 overflow-x-auto px-1">
                                <table className="w-full min-w-[34rem] max-w-2xl text-sm">
                                  <thead>
                                    <tr className="text-left text-xs text-muted-foreground">
                                      <th className="pb-2 pr-4 font-medium">
                                        {t.value('settings.identity.col.provider')}
                                      </th>
                                      <th className="pb-2 pr-4 font-medium">
                                        {t.value('settings.identity.col.email')}
                                      </th>
                                      <th className="pb-2 pr-4 font-medium">
                                        {t.value('settings.identity.col.linked')}
                                      </th>
                                      <th className="pb-2">
                                        <span className="sr-only">{t.value('settings.identity.unlink')}</span>
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {View.items(data.value.identities).map((identity, __index) => (
                                      <View.Fragment key={View.keyFor(identity.id)}>
                                        {
                                          <tr
                                            data-testid={`identity-row-${identity.id}`}
                                            className="border-t border-border align-middle"
                                          >
                                            <td className="min-w-0 break-all py-2.5 pr-4 font-medium text-foreground">
                                              {identity.provider}
                                            </td>
                                            <td className="min-w-0 break-all py-2.5 pr-4 text-muted-foreground">
                                              {identity.email || '—'}
                                            </td>
                                            <td className="whitespace-nowrap py-2.5 pr-4 text-muted-foreground">
                                              {formatDate(identity.linked_at, localeStore.value, timeZoneStore.value)}
                                            </td>
                                            <td className="whitespace-nowrap py-2.5 text-right">
                                              <Button
                                                testId={`identity-unlink-${identity.id}`}
                                                variant="danger-outline"
                                                size="sm"
                                                disabled={lastCredential.value}
                                                loading={unlinkingId.value === identity.id}
                                                onclick={() => unlink(identity)}
                                                children={() => (
                                                  <>
                                                    <Unlink aria-hidden="true" className="size-4" />
                                                    <span>{t.value('settings.identity.unlink')}</span>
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
                            </>
                          )}
                          {lastCredential.value ? (
                            <p
                              data-testid="identity-last-credential"
                              className="mt-3 text-[13px] text-muted-foreground"
                            >
                              {t.value('settings.identity.last_credential')}
                            </p>
                          ) : null}
                          {!data.value.oidc_enabled ? (
                            <p data-testid="identity-oidc-disabled" className="mt-3 text-[13px] text-muted-foreground">
                              {t.value('settings.identity.oidc_disabled')}
                            </p>
                          ) : null}
                          {data.value.oidc_enabled ? (
                            <div className="mt-4">
                              <Button
                                testId="identity-bind"
                                variant="primary"
                                size="lg"
                                loading={binding.value}
                                onclick={() => bind()}
                                children={() => <>{t.value('settings.identity.bind')}</>}
                              />
                            </div>
                          ) : null}
                        </>
                      ) : null}
                    </>
                  )}
                </>
              )}
            </>
          )}
        />
      ) : null}
    </>
  );
});
export default IdentitySection;
