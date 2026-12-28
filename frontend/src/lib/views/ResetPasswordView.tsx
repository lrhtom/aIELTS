import * as View from '../react/view';
import Page from '../components/ui/Page';
import { t } from '../i18n';
import { apiClient } from '../api';
import { getAccountErrorMessageKey } from '../api/account-errors';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';
type ViewProps = {};
const ResetPasswordView = View.component<ViewProps>(function ResetPasswordView(__input) {
  // Set a new password (after the server's GET /reset-password switched to the shell, the client router renders this page).
  // The token comes in the query string from the email's reset link, and submission goes through POST /api/v1/auth/reset-password.
  const token = typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('token') ?? '') : '';

  const password = View.state('');
  const loading = View.state(false);
  const done = View.state(false);

  async function handleSubmit(e: React.SubmitEvent): Promise<void> {
    e.preventDefault();
    loading.value = true;
    try {
      await apiClient.resetPassword({ token, password: password.value });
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
              {t.value('account.reset.heading')}
            </h1>
          </div>
          {done.value ? (
            <>
              <div
                data-testid="reset-done"
                className="mb-6 p-4 rounded-lg bg-muted border border-input text-foreground/80 text-sm"
              >
                <span>{t.value('account.reset.done')}</span>
              </div>
              <a
                href="/login"
                className="block text-center text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                {t.value('account.reset.back_login')}
              </a>
            </>
          ) : (
            <>
              {!token ? (
                <>
                  <div
                    data-testid="reset-invalid"
                    className="mb-6 p-4 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-sm"
                  >
                    <span>{t.value('account.error.token_invalid')}</span>
                  </div>
                  <a
                    href="/login"
                    className="block text-center text-sm text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {t.value('account.reset.back_login')}
                  </a>
                </>
              ) : (
                <>
                  <p className="mb-6 text-sm text-muted-foreground">{t.value('account.reset.intro')}</p>
                  <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                      <label htmlFor="reset-password" className="block text-sm font-medium text-foreground/80 mb-1.5">
                        {t.value('account.reset.new_password_label')}
                      </label>
                      <input
                        id="reset-password"
                        data-testid="reset-password"
                        name="password"
                        type="password"
                        autoComplete="new-password"
                        required={true}
                        disabled={loading.value}
                        className="field-input text-sm w-full transition-colors disabled:opacity-50"
                        value={password.value ?? ''}
                        onInput={(__event) => {
                          password.value = View.inputValue(__event.currentTarget, password.value);
                        }}
                      />
                    </div>
                    <div className="pt-2">
                      <Button
                        type="submit"
                        loading={loading.value}
                        disabled={!password.value}
                        variant="primary"
                        size="lg"
                        testId="reset-submit"
                        class="w-full"
                        children={() => <>{t.value('account.reset.submit')}</>}
                      />
                    </div>
                  </form>
                </>
              )}
            </>
          )}
        </div>
      )}
    />
  );
});
export default ResetPasswordView;
