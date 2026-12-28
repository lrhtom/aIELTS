import * as View from '../../react/view';
import { onMount } from '../../react/view';
import { t, localeStore } from '../../i18n';
import { timeZoneStore } from '../../auth';
import { formatDateTime } from '../../format';
import { apiClient } from '../../api';
import type { SessionsResponse, SessionInfo } from '../../api';
import SettingsSection from '../ui/SettingsSection';
import Button from '../ui/Button';
import Badge from '../ui/Badge';
import Skeleton from '../ui/Skeleton';
import { toast } from '../ui/toast';
import { askConfirm } from '../ui/confirm';
import { LogOut, Monitor, RefreshCw } from 'lucide-react';
type ViewProps = {};
const SessionsSection = View.component<ViewProps>(function SessionsSection(__input) {
  /**
   * Active browser sessions on the security page: current session first, then the other devices
   * with their last-active time, IP and location. Test accounts arrive read-only with masked IPs.
   */
  const data = View.state<SessionsResponse | null>(null);
  const loading = View.state(true);
  const loadError = View.state<Error | null>(null);
  const revokingId = View.state<string | null>(null);
  const revokingOthers = View.state(false);

  const hasOther = View.computed(() => (data.value?.sessions ?? []).some((s) => !s.current));

  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getSessions();
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  async function revoke(session: SessionInfo): Promise<void> {
    const confirmed = await askConfirm({
      title: t.value('settings.sessions.confirm_revoke_title'),
      description: t.value('settings.sessions.confirm_revoke_desc'),
      confirmLabel: t.value('settings.sessions.revoke'),
      destructive: true,
    });
    if (!confirmed) return;
    revokingId.value = session.id;
    try {
      await apiClient.revokeSession(session.id);
      toast.success(t.value('settings.sessions.revoked'));
      await load();
    } catch {
      toast.error(t.value('settings.sessions.action_failed'));
    } finally {
      revokingId.value = null;
    }
  }

  async function revokeOthers(): Promise<void> {
    const confirmed = await askConfirm({
      title: t.value('settings.sessions.confirm_revoke_others_title'),
      description: t.value('settings.sessions.confirm_revoke_others_desc'),
      confirmLabel: t.value('settings.sessions.revoke_others'),
      destructive: true,
    });
    if (!confirmed) return;
    revokingOthers.value = true;
    try {
      await apiClient.revokeOtherSessions();
      toast.success(t.value('settings.sessions.revoked_others'));
      await load();
    } catch {
      toast.error(t.value('settings.sessions.action_failed'));
    } finally {
      revokingOthers.value = false;
    }
  }

  onMount(() => {
    void load();
  });
  return () => (
    <SettingsSection
      title={t.value('settings.sessions.heading')}
      description={t.value('settings.sessions.intro')}
      testId="settings-sessions"
      children={() => (
        <>
          {loading.value ? (
            <Skeleton testId="sessions-loading" label={t.value('common.loading')} lines={2} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="sessions-failed">
                  <p role="alert" className="text-sm text-warning">
                    {t.value('settings.sessions.load_failed')}
                  </p>
                  <Button
                    type="button"
                    testId="sessions-retry"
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
                </div>
              ) : (
                <>
                  {data.value ? (
                    <>
                      {data.value.test_account ? (
                        <p data-testid="sessions-test-account" className="mb-3 text-[13px] text-muted-foreground">
                          {t.value('settings.sessions.test_account_note')}
                        </p>
                      ) : null}
                      {data.value.sessions.length === 0 ? (
                        <p data-testid="sessions-empty" className="text-sm text-muted-foreground">
                          {t.value('settings.sessions.empty')}
                        </p>
                      ) : (
                        <>
                          <ul className="divide-y divide-border">
                            {View.items(data.value.sessions).map((session, __index) => (
                              <View.Fragment key={View.keyFor(session.id)}>
                                {
                                  <li
                                    data-testid={['session-row-', session.id].join('')}
                                    className="flex flex-col gap-3 py-3 first:pt-0 sm:flex-row sm:items-start sm:justify-between"
                                  >
                                    <div className="min-w-0 space-y-1.5">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <Monitor aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                                        <span className="text-sm font-medium text-foreground">
                                          {session.device || t.value('settings.sessions.unknown_device')}
                                        </span>
                                        {session.current ? (
                                          <Badge
                                            variant="success"
                                            testId={['session-current-', session.id].join('')}
                                            children={() => t.value('settings.sessions.current')}
                                          />
                                        ) : null}
                                      </div>
                                      {session.ip || session.location ? (
                                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-6 text-[13px] text-muted-foreground">
                                          {session.ip ? (
                                            <span className="break-all font-mono">{session.ip}</span>
                                          ) : null}
                                          {session.location ? (
                                            <span className="break-words">{session.location}</span>
                                          ) : null}
                                        </p>
                                      ) : null}
                                      <p className="pl-6 text-xs text-muted-foreground">
                                        {t.value('settings.sessions.last_seen', {
                                          time: formatDateTime(
                                            session.last_seen_at ?? session.created_at,
                                            localeStore.value,
                                            timeZoneStore.value,
                                          ),
                                        })}
                                      </p>
                                    </div>
                                    {session.revocable ? (
                                      <Button
                                        testId={['session-revoke-', session.id].join('')}
                                        variant="outline"
                                        size="sm"
                                        loading={revokingId.value === session.id}
                                        onclick={() => revoke(session)}
                                        children={() => (
                                          <>
                                            <LogOut aria-hidden="true" className="size-4" />
                                            <span>{t.value('settings.sessions.revoke')}</span>
                                          </>
                                        )}
                                      />
                                    ) : null}
                                  </li>
                                }
                              </View.Fragment>
                            ))}
                          </ul>
                          {!data.value.test_account && hasOther.value ? (
                            <div className="mt-4 border-t border-border pt-4">
                              <Button
                                testId="sessions-revoke-others"
                                variant="outline"
                                size="sm"
                                loading={revokingOthers.value}
                                onclick={() => revokeOthers()}
                                children={() => (
                                  <>
                                    <LogOut aria-hidden="true" className="size-4" />
                                    <span>{t.value('settings.sessions.revoke_others')}</span>
                                  </>
                                )}
                              />
                            </div>
                          ) : null}
                        </>
                      )}
                    </>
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
export default SessionsSection;
