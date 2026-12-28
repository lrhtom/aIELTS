import * as View from '../react/view';
import Page from '../components/ui/Page';
import { onMount } from '../react/view';
import { t } from '../i18n';
import { navigate } from '../router';
import { completeTOTP } from '../auth';
import { homeFor } from '../auth/portal';
import { apiClient, getApiErrorMessageKey, ApiClientError } from '../api';
import type { ApiClient } from '../api';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';

interface Props {
  client?: ApiClient;
  /** Test injection: whether a valid second-step credential is held; when not provided, the server is queried after mount. */
  initialPending?: boolean | null;
}
type ViewProps = Props;
const TOTPLoginView = View.component<ViewProps>(function TOTPLoginView(__input) {
  const client = View.prop(__input, 'client', () => apiClient);
  const initialPending = View.prop(__input, 'initialPending', () => null);

  const checking = View.state(initialPending.value === null);

  const pending = View.state<boolean>(initialPending.value === true);
  const code = View.state('');
  const loading = View.state(false);

  /**
   * Query whether the second step can be submitted. The credential is only issued after the password passes, so pending=false means
   * "there is no second step waiting" (the credential is missing or expired), and the only option then is to go back to the first step and log in again.
   */
  async function loadPending(): Promise<void> {
    checking.value = true;
    try {
      const res = await client.value.getTOTPPending();
      pending.value = res.pending;
    } catch {
      pending.value = false;
    } finally {
      checking.value = false;
    }
  }

  async function handleSubmit(e: React.SubmitEvent): Promise<void> {
    e.preventDefault();
    if (!code.value.trim()) {
      return;
    }
    loading.value = true;
    try {
      const res = await completeTOTP(code.value.trim());
      if (res.authenticated) {
        navigate(homeFor(res.user), true);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        toast.error(t.value(getApiErrorMessageKey(err)));
        // The credential expired/was consumed: the form can no longer be submitted, and the user is guided back to the first step.
        if (err.code === 'totp_challenge_expired') {
          pending.value = false;
        }
      } else {
        toast.error(t.value('error.unknown'));
      }
    } finally {
      loading.value = false;
    }
  }

  onMount(() => {
    if (initialPending.value === null) {
      loadPending();
    }
  });
  return () => (
    <Page
      width="narrow"
      children={() => (
        <div>
          <div className="mb-6 text-center">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t.value('auth.totp.heading')}</h1>
          </div>
          {checking.value ? (
            <div data-testid="totp-login-checking" className="py-8 text-center text-sm text-muted-foreground">
              {t.value('auth.totp.checking')}
            </div>
          ) : (
            <>
              {!pending.value ? (
                <div
                  data-testid="totp-login-expired"
                  className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 text-sm"
                >
                  <p className="font-medium mb-1">{t.value('auth.totp.expired')}</p>
                  <div className="mt-3">
                    <a
                      href="/login"
                      className="inline-block text-xs font-semibold px-3 py-1.5 rounded-md bg-amber-600 text-white hover:bg-amber-700 transition-colors cursor-pointer"
                    >
                      {t.value('auth.totp.back_to_login')}
                    </a>
                  </div>
                </div>
              ) : (
                <>
                  <p className="mb-6 text-sm text-muted-foreground">{t.value('auth.totp.intro')}</p>
                  <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                      <label htmlFor="totp-login-code" className="block text-sm font-medium text-foreground/80 mb-1.5">
                        {t.value('auth.totp.code_label')}
                      </label>
                      <input
                        id="totp-login-code"
                        name="code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        required={true}
                        disabled={loading.value}
                        data-testid="totp-login-code"
                        className="field-input text-sm w-full transition-colors disabled:opacity-50"
                        value={code.value ?? ''}
                        onInput={(__event) => {
                          code.value = View.inputValue(__event.currentTarget, code.value);
                        }}
                      />
                      <p className="mt-2 text-xs text-muted-foreground">{t.value('auth.totp.recovery_hint')}</p>
                    </div>
                    <div className="pt-2">
                      <Button
                        type="submit"
                        testId="totp-login-submit"
                        loading={loading.value}
                        disabled={!code.value.trim()}
                        variant="primary"
                        size="lg"
                        class="w-full"
                        children={() => <>{t.value('auth.totp.submit')}</>}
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
export default TOTPLoginView;
