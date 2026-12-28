import * as View from '../react/view';
import Page from '../components/ui/Page';
import { onMount } from '../react/view';
import { t } from '../i18n';
import { apiClient, ApiClientError } from '../api';
import Skeleton from '../components/ui/Skeleton';
import Button from '../components/ui/Button';
type ViewProps = {};
const UnsubscribeView = View.component<ViewProps>(function UnsubscribeView(__input) {
  // SPA view for one-click unsubscribe: the server's GET /unsubscribe only returns the app shell and issues
  // a pre-session double-submit cookie; the confirmation page is rendered by this view. The view reads ?token= and first
  // reads the named type via GET /api/v1/unsubscribe (without consuming it), and after the user confirms consumes it via POST /api/v1/unsubscribe
  // (one-time).
  const token = typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('token') ?? '') : '';

  const status = View.state<'loading' | 'ready' | 'confirming' | 'done' | 'error'>('loading');
  const typeCode = View.state('');
  const errorKey = View.state('unsubscribe.error.invalid');

  // errorKeyFor maps the server's stable error codes to localized keys; unknown codes fall back to the generic failure message.
  // The frontend does not parse the backend's English message, nor render any backend copy as HTML.
  function errorKeyFor(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    switch (code) {
      case 'token_expired':
        return 'unsubscribe.error.expired';
      case 'token_used':
        return 'unsubscribe.error.used';
      case 'token_invalid':
      case 'unsubscribe_type_invalid':
        return 'unsubscribe.error.invalid';
      case 'rate_limited':
        return 'error.rate_limited';
      case 'network_error':
        return 'error.network';
      default:
        return 'error.unknown';
    }
  }

  onMount(async () => {
    if (!token) {
      status.value = 'error';
      errorKey.value = 'unsubscribe.error.invalid';
      return;
    }
    try {
      const res = await apiClient.readUnsubscribe(token);
      typeCode.value = res.type;
      status.value = 'ready';
    } catch (err) {
      status.value = 'error';
      errorKey.value = errorKeyFor(err);
    }
  });

  async function confirm(): Promise<void> {
    status.value = 'confirming';
    try {
      const res = await apiClient.confirmUnsubscribe(token);
      typeCode.value = res.type;
      status.value = 'done';
    } catch (err) {
      status.value = 'error';
      errorKey.value = errorKeyFor(err);
    }
  }
  return () => (
    <Page
      width="narrow"
      children={() => (
        <div className="text-center">
          <h1 className="mb-4 text-2xl font-semibold tracking-tight text-foreground">
            {t.value('unsubscribe.heading')}
          </h1>
          {status.value === 'loading' ? (
            <Skeleton testId="unsubscribe-loading" label={t.value('unsubscribe.loading')} lines={2} />
          ) : (
            <>
              {status.value === 'ready' || status.value === 'confirming' ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    {t.value('unsubscribe.intro', { type: t.value('settings.notifications.type.' + typeCode.value) })}
                  </p>
                  <Button
                    testId="unsubscribe-confirm"
                    type="button"
                    onclick={confirm}
                    disabled={status.value === 'confirming'}
                    variant="primary"
                    size="lg"
                    class="w-full mt-6"
                    children={() => (
                      <>
                        {status.value === 'confirming'
                          ? t.value('unsubscribe.confirming')
                          : t.value('unsubscribe.submit')}
                      </>
                    )}
                  />
                </>
              ) : (
                <>
                  {status.value === 'done' ? (
                    <p data-testid="unsubscribe-done" className="text-sm text-emerald-600 dark:text-emerald-400">
                      {t.value('unsubscribe.done', { type: t.value('settings.notifications.type.' + typeCode.value) })}
                    </p>
                  ) : (
                    <p data-testid="unsubscribe-error" className="text-sm text-rose-600 dark:text-rose-400">
                      {t.value(errorKey.value)}
                    </p>
                  )}
                </>
              )}
            </>
          )}
          <div className="mt-6 text-sm">
            <a href="/settings/notifications" className="text-muted-foreground hover:text-foreground transition-colors">
              {t.value('unsubscribe.back')}
            </a>
          </div>
        </div>
      )}
    />
  );
});
export default UnsubscribeView;
