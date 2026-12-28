import * as View from '../react/view';
import SettingsNav from './SettingsNav';
import NotificationPrefsView from './NotificationPrefsView';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import SettingsSection from '../components/ui/SettingsSection';
import Badge from '../components/ui/Badge';
import Skeleton from '../components/ui/Skeleton';
import { onMount } from '../react/view';
import { t } from '../i18n';
import { apiClient } from '../api';
import { getAccountErrorMessageKey } from '../api/account-errors';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';
type ViewProps = {};
const EmailSettingsView = View.component<ViewProps>(function EmailSettingsView(__input) {
  // Account and email settings (after the server's GET /settings/email switched to the shell, the client router renders this page; when logged out the server redirects first).
  // Reads and submissions go through /api/v1/settings/email, resending verification through /api/v1/settings/verify-email.
  const email = View.state('');
  const verified = View.state(false);
  const mailReady = View.state(true);
  const testAccount = View.state(false);
  const loaded = View.state(false);
  const loadErrorKey = View.state<string | null>(null);

  const newEmail = View.state('');
  const password = View.state('');
  const submitting = View.state(false);
  const resending = View.state(false);

  onMount(async () => {
    try {
      const res = await apiClient.getEmailSettings();
      email.value = res.email;
      verified.value = res.email_verified;
      mailReady.value = res.mail_ready;
      testAccount.value = res.test_account;
    } catch (err) {
      loadErrorKey.value = getAccountErrorMessageKey(err);
    } finally {
      loaded.value = true;
    }
  });

  async function handleSubmit(e: React.SubmitEvent): Promise<void> {
    e.preventDefault();
    submitting.value = true;
    try {
      await apiClient.requestEmailChange({ email: newEmail.value.trim(), password: password.value });
      password.value = '';
      toast.success(t.value('account.email.change_sent'));
    } catch (err) {
      toast.error(t.value(getAccountErrorMessageKey(err)));
    } finally {
      submitting.value = false;
    }
  }

  async function handleResend(): Promise<void> {
    resending.value = true;
    try {
      await apiClient.resendVerification();
      toast.success(t.value('account.email.resent'));
    } catch (err) {
      toast.error(t.value(getAccountErrorMessageKey(err)));
    } finally {
      resending.value = false;
    }
  }
  return () => (
    <Page
      children={() => (
        <>
          <SettingsNav />
          <PageHeader title={t.value('settings.mail.heading')} description={t.value('settings.mail.intro')} />
          {!loaded.value ? (
            <Skeleton testId="email-loading" label={t.value('account.email.loading')} lines={2} />
          ) : (
            <>
              {loadErrorKey.value ? (
                <p
                  data-testid="email-load-error"
                  role="alert"
                  className="py-16 text-center text-sm text-destructive-foreground"
                >
                  {t.value(loadErrorKey.value)}
                </p>
              ) : (
                <>
                  <SettingsSection
                    title={t.value('account.email.current_label')}
                    description={t.value('account.email.intro')}
                    children={() => (
                      <>
                        <div className="flex flex-wrap items-center gap-3">
                          <span data-testid="email-current" className="break-all text-sm font-medium text-foreground">
                            {email.value}
                          </span>
                          <Badge
                            variant={verified.value ? 'success' : 'warning'}
                            children={() => (
                              <span data-testid="email-status">
                                {verified.value
                                  ? t.value('account.email.verified')
                                  : t.value('account.email.unverified')}
                              </span>
                            )}
                          />
                        </div>
                        {testAccount.value ? (
                          <p data-testid="email-test-account" className="mt-4 text-[13px] text-muted-foreground">
                            {t.value('account.email.test_account_notice')}
                          </p>
                        ) : (
                          <>
                            {!verified.value && mailReady.value ? (
                              <Button
                                variant="outline"
                                size="lg"
                                onclick={handleResend}
                                loading={resending.value}
                                class="mt-4"
                                children={() => <>{t.value('account.email.resend')}</>}
                              />
                            ) : null}
                          </>
                        )}
                      </>
                    )}
                  />
                  {!testAccount.value ? (
                    <SettingsSection
                      title={t.value('account.email.change_heading')}
                      description={t.value('account.email.change_hint')}
                      children={() => (
                        <>
                          {!mailReady.value ? (
                            <p data-testid="email-not-configured" className="mb-4 text-[13px] text-warning">
                              {t.value('account.error.mail_not_configured')}
                            </p>
                          ) : null}
                          <form onSubmit={handleSubmit} className="flex max-w-xl flex-wrap items-end gap-2">
                            <div className="min-w-56 flex-1">
                              <label htmlFor="email-new" className="block text-sm font-medium text-foreground">
                                {t.value('account.email.change_label')}
                              </label>
                              <input
                                id="email-new"
                                name="email"
                                type="email"
                                autoComplete="email"
                                required={true}
                                disabled={submitting.value || !mailReady.value}
                                className="field-input mt-1.5 w-full text-sm disabled:opacity-50"
                                value={newEmail.value ?? ''}
                                onInput={(__event) => {
                                  newEmail.value = View.inputValue(__event.currentTarget, newEmail.value);
                                }}
                              />
                            </div>
                            <div className="min-w-56 flex-1">
                              <label htmlFor="email-password" className="block text-sm font-medium text-foreground">
                                {t.value('account.email.password_label')}
                              </label>
                              <input
                                id="email-password"
                                name="password"
                                type="password"
                                autoComplete="current-password"
                                required={true}
                                disabled={submitting.value || !mailReady.value}
                                className="field-input mt-1.5 w-full text-sm disabled:opacity-50"
                                value={password.value ?? ''}
                                onInput={(__event) => {
                                  password.value = View.inputValue(__event.currentTarget, password.value);
                                }}
                              />
                            </div>
                            <Button
                              type="submit"
                              loading={submitting.value}
                              disabled={!mailReady.value || !newEmail.value.trim() || !password.value}
                              variant="primary"
                              size="lg"
                              children={() => <>{t.value('account.email.change_submit')}</>}
                            />
                          </form>
                        </>
                      )}
                    />
                  ) : null}
                </>
              )}
            </>
          )}{' '}
          <NotificationPrefsView />
        </>
      )}
    />
  );
});
export default EmailSettingsView;
