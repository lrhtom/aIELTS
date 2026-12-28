import * as View from '../react/view';
import SettingsSection from '../components/ui/SettingsSection';
import { onMount } from '../react/view';
import { t } from '../i18n';
import { apiClient, ApiClientError } from '../api';
import type { TOTPStatus } from '../api';
import Skeleton from '../components/ui/Skeleton';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';
import Badge from '../components/ui/Badge';
import { RefreshCw } from 'lucide-react';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialStatus?: TOTPStatus | null;
  initialSecret?: string;
  initialOtpauthUrl?: string;
  initialRecoveryCodes?: string[];
}
type ViewProps = Props;
const TOTPView = View.component<ViewProps>(function TOTPView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialStatus = View.prop(__input, 'initialStatus', () => null);
  const initialSecret = View.prop(__input, 'initialSecret', () => '' as const);
  const initialOtpauthUrl = View.prop(__input, 'initialOtpauthUrl', () => '' as const);
  const initialRecoveryCodes = View.prop(__input, 'initialRecoveryCodes', () => []);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const status = View.state<TOTPStatus | null>(initialStatus.value);

  // The pending confirmation material for this session after begin: GET does not return the secret, so a refresh loses it (you have to start over).
  const secret = View.state(initialSecret.value);

  const otpauthUrl = View.state(initialOtpauthUrl.value);

  // The plaintext recovery codes returned once by confirm / recovery, kept in memory only until the next operation.
  const recoveryCodes = View.state<string[]>(initialRecoveryCodes.value);

  const confirmCode = View.state('');
  const disablePassword = View.state('');
  const recoveryPassword = View.state('');

  const beginning = View.state(false);
  const confirming = View.state(false);
  const disabling = View.state(false);
  const regenerating = View.state(false);

  /** Read the status; being logged out is decided by the server's 401, the frontend does not guess. */
  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      status.value = await apiClient.getTOTPStatus();
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  /** Stable error code → localized key; unknown codes fall back to the generic failure message. */
  function actionErrorKey(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    const map: Record<string, string> = {
      invalid_code: 'settings.totp.error.invalid_code',
      already_enabled: 'settings.totp.error.already_enabled',
      no_pending_setup: 'settings.totp.error.no_pending',
      not_enabled: 'settings.totp.error.not_enabled',
      invalid_password: 'settings.totp.error.password_wrong',
      invalid_request: 'settings.totp.error.invalid_request',
    };
    return map[code] || 'settings.totp.error.failed';
  }

  function loadErrorKey(): string {
    if (loadError.value instanceof ApiClientError && loadError.value.isUnauthorized) return 'error.unauthorized';
    return 'settings.totp.failed';
  }

  /** Start enrollment: the response carries the secret and the otpauth link in one go. */
  async function begin(): Promise<void> {
    beginning.value = true;
    try {
      const res = await apiClient.beginTOTP();
      secret.value = res.secret;
      otpauthUrl.value = res.otpauth_url;
      recoveryCodes.value = [];
    } catch (err) {
      toast.error(t.value(actionErrorKey(err)));
    } finally {
      beginning.value = false;
    }
  }

  /** Confirm enrollment: on success it is enabled and the recovery codes are shown once. */
  async function confirm(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    confirming.value = true;
    try {
      const res = await apiClient.confirmTOTP(confirmCode.value.trim());
      status.value = { enabled: true, pending: false, recovery_remaining: res.recovery_remaining };
      recoveryCodes.value = res.recovery_codes;
      secret.value = '';
      otpauthUrl.value = '';
      confirmCode.value = '';
      toast.success(t.value('settings.totp.saved.enabled'));
    } catch (err) {
      toast.error(t.value(actionErrorKey(err)));
    } finally {
      confirming.value = false;
    }
  }

  /** Turn TOTP off: requires password confirmation. */
  async function disable(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    disabling.value = true;
    try {
      await apiClient.disableTOTP(disablePassword.value);
      status.value = { enabled: false, pending: false, recovery_remaining: 0 };
      recoveryCodes.value = [];
      disablePassword.value = '';
      toast.success(t.value('settings.totp.saved.disabled'));
    } catch (err) {
      toast.error(t.value(actionErrorKey(err)));
    } finally {
      disabling.value = false;
    }
  }

  /** Regenerate the recovery codes: requires password confirmation, and the old codes are invalidated immediately. */
  async function regenerate(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    regenerating.value = true;
    try {
      const res = await apiClient.regenerateTOTPRecovery(recoveryPassword.value);
      recoveryCodes.value = res.recovery_codes;
      if (status.value) {
        status.value = { ...status.value, recovery_remaining: res.recovery_remaining };
      }
      recoveryPassword.value = '';
      toast.success(t.value('settings.totp.saved.recovery'));
    } catch (err) {
      toast.error(t.value(actionErrorKey(err)));
    } finally {
      regenerating.value = false;
    }
  }

  onMount(() => {
    if (initialStatus.value === null && initialError.value === null) {
      load();
    }
  });
  return () => {
    const visibleStatus = status.value;
    return (
      <>
        {' '}
        <div data-testid="totp-view">
          {loading.value ? (
            <Skeleton testId="totp-loading" label={t.value('common.loading')} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="totp-failed" className="py-16 text-center">
                  <p role="alert" className="text-base font-medium text-foreground">
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    type="button"
                    testId="totp-retry"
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
                  {visibleStatus ? (
                    <>
                      <SettingsSection
                        title={t.value('settings.totp.heading')}
                        description={t.value('settings.totp.intro')}
                        testId="totp-status-section"
                        class="first-of-type:border-t first-of-type:pt-8"
                        children={() => (
                          <Badge
                            testId="totp-status"
                            variant={visibleStatus.enabled ? 'success' : 'neutral'}
                            children={() => (
                              <>
                                {visibleStatus.enabled
                                  ? t.value('settings.totp.status.enabled')
                                  : t.value('settings.totp.status.disabled')}
                              </>
                            )}
                          />
                        )}
                      />
                      {!visibleStatus.enabled ? (
                        <SettingsSection
                          title={t.value('settings.totp.begin.heading')}
                          description={t.value('settings.totp.begin.hint')}
                          testId="totp-begin-section"
                          children={() => (
                            <>
                              {visibleStatus.pending && !secret.value ? (
                                <p data-testid="totp-pending-hint" className="mb-3 text-[13px] text-warning">
                                  {t.value('settings.totp.begin.restart_hint')}
                                </p>
                              ) : null}
                              <Button
                                type="button"
                                testId="totp-begin"
                                loading={beginning.value}
                                onclick={() => begin()}
                                variant={secret.value ? 'outline' : 'primary'}
                                size="lg"
                                children={() => <>{t.value('settings.totp.begin.submit')}</>}
                              />
                            </>
                          )}
                        />
                      ) : null}
                      {secret.value ? (
                        <SettingsSection
                          title={t.value('settings.totp.pending.heading')}
                          description={t.value('settings.totp.pending.confirm_hint')}
                          testId="totp-pending"
                          children={() => (
                            <>
                              <dl className="max-w-xl space-y-3 rounded-lg bg-surface p-4">
                                <div>
                                  <dt className="text-xs text-muted-foreground">
                                    {t.value('settings.totp.pending.secret_label')}
                                  </dt>
                                  <dd
                                    data-testid="totp-secret"
                                    className="mt-1 select-all break-all font-mono text-sm font-semibold text-foreground"
                                  >
                                    {secret.value}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-xs text-muted-foreground">
                                    {t.value('settings.totp.pending.otpauth_label')}
                                  </dt>
                                  <dd
                                    data-testid="totp-otpauth"
                                    className="mt-1 select-all break-all font-mono text-xs text-muted-foreground"
                                  >
                                    {otpauthUrl.value}
                                  </dd>
                                </div>
                              </dl>
                              <form
                                onSubmit={confirm}
                                data-testid="totp-confirm-form"
                                className="mt-5 flex flex-wrap items-end gap-2"
                              >
                                <label className="block text-sm font-medium text-foreground">
                                  {t.value('settings.totp.pending.code_label')}{' '}
                                  <input
                                    data-testid="totp-confirm-code"
                                    type="text"
                                    inputMode="numeric"
                                    autoComplete="one-time-code"
                                    required={true}
                                    className="field-input mt-1.5 block w-40 font-mono text-sm font-normal tracking-widest"
                                    value={confirmCode.value ?? ''}
                                    onInput={(__event) => {
                                      confirmCode.value = View.inputValue(__event.currentTarget, confirmCode.value);
                                    }}
                                  />
                                </label>
                                <Button
                                  type="submit"
                                  testId="totp-confirm-submit"
                                  loading={confirming.value}
                                  variant="primary"
                                  size="lg"
                                  children={() => <>{t.value('settings.totp.pending.confirm_submit')}</>}
                                />
                              </form>
                            </>
                          )}
                        />
                      ) : null}
                      {visibleStatus.enabled ? (
                        <>
                          <SettingsSection
                            title={t.value('settings.totp.recovery.heading')}
                            description={t.value('settings.totp.recovery.warning')}
                            testId="totp-recovery"
                            children={() => (
                              <>
                                <p data-testid="totp-recovery-remaining" className="text-sm text-foreground">
                                  {t.value('settings.totp.recovery.remaining', {
                                    count: visibleStatus.recovery_remaining,
                                  })}
                                </p>
                                {recoveryCodes.value.length > 0 ? (
                                  <div className="mt-4 max-w-xl">
                                    <p className="text-xs text-muted-foreground">
                                      {t.value('settings.totp.recovery.list_label')}
                                    </p>
                                    <ul
                                      data-testid="totp-recovery-codes"
                                      className="mt-1.5 grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg bg-surface p-4 font-mono text-sm sm:grid-cols-3"
                                    >
                                      {View.items(recoveryCodes.value).map((code, __index) => (
                                        <View.Fragment key={View.keyFor(__index)}>
                                          {<li className="select-all text-foreground">{code}</li>}
                                        </View.Fragment>
                                      ))}
                                    </ul>
                                  </div>
                                ) : null}
                                <form onSubmit={regenerate} className="mt-5 flex flex-wrap items-end gap-2">
                                  <label className="block text-sm font-medium text-foreground">
                                    {t.value('settings.totp.recovery.password_label')}{' '}
                                    <input
                                      data-testid="totp-recovery-password"
                                      type="password"
                                      autoComplete="current-password"
                                      required={true}
                                      className="field-input mt-1.5 block w-64 text-sm font-normal"
                                      value={recoveryPassword.value ?? ''}
                                      onInput={(__event) => {
                                        recoveryPassword.value = View.inputValue(
                                          __event.currentTarget,
                                          recoveryPassword.value,
                                        );
                                      }}
                                    />
                                  </label>
                                  <Button
                                    type="submit"
                                    testId="totp-recovery-submit"
                                    loading={regenerating.value}
                                    variant="outline"
                                    size="lg"
                                    children={() => <>{t.value('settings.totp.recovery.regenerate_submit')}</>}
                                  />
                                </form>
                              </>
                            )}
                          />{' '}
                          <SettingsSection
                            title={t.value('settings.totp.disable.heading')}
                            description={t.value('settings.totp.disable.hint')}
                            testId="totp-disable"
                            children={() => (
                              <form onSubmit={disable} className="flex flex-wrap items-end gap-2">
                                <label className="block text-sm font-medium text-foreground">
                                  {t.value('settings.totp.disable.password_label')}{' '}
                                  <input
                                    data-testid="totp-disable-password"
                                    type="password"
                                    autoComplete="current-password"
                                    required={true}
                                    className="field-input mt-1.5 block w-64 text-sm font-normal"
                                    value={disablePassword.value ?? ''}
                                    onInput={(__event) => {
                                      disablePassword.value = View.inputValue(
                                        __event.currentTarget,
                                        disablePassword.value,
                                      );
                                    }}
                                  />
                                </label>
                                <Button
                                  type="submit"
                                  testId="totp-disable-submit"
                                  loading={disabling.value}
                                  variant="danger-outline"
                                  size="lg"
                                  children={() => <>{t.value('settings.totp.disable.submit')}</>}
                                />
                              </form>
                            )}
                          />
                        </>
                      ) : null}
                    </>
                  ) : null}
                </>
              )}
            </>
          )}
        </div>
      </>
    );
  };
});
export default TOTPView;
