import * as View from '../react/view';
import Page from '../components/ui/Page';
import { onMount } from '../react/view';
import { t } from '../i18n';
import { apiClient } from '../api';
import { getAccountErrorMessageKey } from '../api/account-errors';
type ViewProps = {};
const ConfirmEmailChangeView = View.component<ViewProps>(function ConfirmEmailChangeView(__input) {
  // SPA view for the email change confirmation result (the server's GET /confirm-email-change returns the app shell; the server no longer renders the page).
  // This view reads the token from ?token= and then consumes it via POST /api/v1/auth/confirm-email-change (one-time, with an expiry).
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
      await apiClient.confirmEmailChange(token);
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
            {t.value('account.confirm_change.heading')}
          </h1>
          {status.value === 'checking' ? (
            <p data-testid="confirm-change-checking" className="text-sm text-muted-foreground">
              {t.value('account.confirm_change.checking')}
            </p>
          ) : (
            <>
              {status.value === 'done' ? (
                <p data-testid="confirm-change-done" className="text-sm text-emerald-600 dark:text-emerald-400">
                  {t.value('account.confirm_change.done')}
                </p>
              ) : (
                <p data-testid="confirm-change-error" className="text-sm text-rose-600 dark:text-rose-400">
                  {errorKey.value ? t.value(errorKey.value) : t.value('account.confirm_change.failed')}
                </p>
              )}
            </>
          )}
          <div className="mt-6 text-sm">
            <a href="/login" className="text-muted-foreground hover:text-foreground transition-colors">
              {t.value('account.confirm_change.back_login')}
            </a>
          </div>
        </div>
      )}
    />
  );
});
export default ConfirmEmailChangeView;
