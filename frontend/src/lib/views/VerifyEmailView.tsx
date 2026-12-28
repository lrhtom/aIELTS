import * as View from '../react/view';
import Page from '../components/ui/Page';
import { onMount } from '../react/view';
import { t } from '../i18n';
import { apiClient } from '../api';
import { getAccountErrorMessageKey } from '../api/account-errors';
type ViewProps = {};
const VerifyEmailView = View.component<ViewProps>(function VerifyEmailView(__input) {
  // SPA view for the email verification result (the server's GET /verify-email returns the app shell; the server no longer renders the page).
  // This view reads the token from ?token= and then consumes it via POST /api/v1/auth/verify-email (one-time, with an expiry).
  const token = typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('token') ?? '') : '';

  const status = View.state<'checking' | 'done' | 'error'>('checking');
  const errorKey = View.state<string | null>(null);

  onMount(async () => {
    if (!token) {
      status.value = 'error';
      errorKey.value = 'account.error.token_invalid';
      return;
    }
    try {
      await apiClient.verifyEmail(token);
      status.value = 'done';
    } catch (err) {
      status.value = 'error';
      errorKey.value = getAccountErrorMessageKey(err);
    }
  });
  return () => (
    <Page
      width="narrow"
      children={() => (
        <div className="text-center">
          <h1 className="mb-4 text-2xl font-semibold tracking-tight text-foreground">
            {t.value('account.verify.heading')}
          </h1>
          {status.value === 'checking' ? (
            <p data-testid="verify-checking" className="text-sm text-muted-foreground">
              {t.value('account.verify.checking')}
            </p>
          ) : (
            <>
              {status.value === 'done' ? (
                <p data-testid="verify-done" className="text-sm text-emerald-600 dark:text-emerald-400">
                  {t.value('account.verify.done')}
                </p>
              ) : (
                <p data-testid="verify-error" className="text-sm text-rose-600 dark:text-rose-400">
                  {errorKey.value ? t.value(errorKey.value) : t.value('account.verify.failed')}
                </p>
              )}
            </>
          )}
          <div className="mt-6 text-sm">
            <a href="/login" className="text-muted-foreground hover:text-foreground transition-colors">
              {t.value('account.verify.back_login')}
            </a>
          </div>
        </div>
      )}
    />
  );
});
export default VerifyEmailView;
