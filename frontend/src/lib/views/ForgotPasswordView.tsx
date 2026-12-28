import * as View from '../react/view';
import { entry } from '../i18n/entry';
import Page from '../components/ui/Page';
import { t } from '../i18n';
import { apiClient } from '../api';
import { getAccountErrorMessageKey } from '../api/account-errors';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';
type ViewProps = {};
const ForgotPasswordView = View.component<ViewProps>(function ForgotPasswordView(__input) {
  // Password reset request (after the server's GET /forgot-password switched to the shell, the client router renders this page).
  // The protocol is POST /api/v1/auth/forgot-password: it returns a same-shaped response whether or not the account exists, avoiding account enumeration.
  const email = View.state('');
  const loading = View.state(false);
  const done = View.state(false);
  const mailReady = View.state(true);

  async function handleSubmit(e: React.SubmitEvent): Promise<void> {
    e.preventDefault();
    loading.value = true;
    try {
      const res = await apiClient.requestPasswordReset({ email: email.value.trim() });
      mailReady.value = res.mail_ready;
      done.value = true;
    } catch (err) {
      toast.error(t.value(getAccountErrorMessageKey(err)));
    } finally {
      loading.value = false;
    }
  }
  return () => (
    <Page
      width="narrow"
      children={() => (
        <div>
          <div className="mb-6 text-center">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {t.value('account.forgot.heading')}
            </h1>
          </div>
          {done.value ? (
            <>
              <div
                data-testid="forgot-done"
                className="mb-6 p-4 rounded-lg bg-muted border border-input text-foreground/80 text-sm"
              >
                <span>
                  {mailReady.value ? t.value('account.forgot.sent') : t.value('account.error.mail_not_configured')}
                </span>
              </div>
              <a
                href="/login"
                className="block text-center text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                {t.value('account.forgot.back_login')}
              </a>
            </>
          ) : (
            <>
              <p className="mb-6 text-sm text-muted-foreground">{entry.value.reset}</p>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label htmlFor="forgot-email" className="block text-sm font-medium text-foreground/80 mb-1.5">
                    {entry.value.identifier}
                  </label>
                  <input
                    id="forgot-email"
                    data-testid="forgot-email"
                    name="email"
                    type="text"
                    autoComplete="username"
                    required={true}
                    disabled={loading.value}
                    className="field-input text-sm w-full transition-colors disabled:opacity-50"
                    value={email.value ?? ''}
                    onInput={(__event) => {
                      email.value = View.inputValue(__event.currentTarget, email.value);
                    }}
                  />
                </div>
                <div className="pt-2">
                  <Button
                    type="submit"
                    loading={loading.value}
                    disabled={!email.value.trim()}
                    variant="primary"
                    size="lg"
                    testId="forgot-submit"
                    class="w-full"
                    children={() => <>{t.value('account.forgot.submit')}</>}
                  />
                </div>
              </form>
              <div className="mt-6 text-center text-sm">
                <a href="/login" className="text-muted-foreground hover:text-foreground transition-colors">
                  {t.value('account.forgot.back_login')}
                </a>
              </div>
            </>
          )}
        </div>
      )}
    />
  );
});
export default ForgotPasswordView;
