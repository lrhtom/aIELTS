import * as View from '../react/view';
import Page from '../components/ui/Page';
import { t } from '../i18n';
import { navigate } from '../router';
import { setup } from '../auth';
import { getApiErrorMessageKey, validatePasswordConfirmation, ApiClientError } from '../api';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';
type ViewProps = {};
const SetupView = View.component<ViewProps>(function SetupView(__input) {
  const username = View.state('');
  const email = View.state('');
  const displayName = View.state('');
  const password = View.state('');
  const confirmPassword = View.state('');
  const loading = View.state(false);

  // Only holds local validation errors from before submission (the two passwords do not match); request failures go through toast.
  const errorKey = View.state<string | null>(null);

  async function handleSubmit(e: React.SubmitEvent): Promise<void> {
    e.preventDefault();
    if (!username.value.trim() || !password.value || !confirmPassword.value) {
      return;
    }
    // The two entries not matching is purely a frontend convention: the server takes only one password, so no request is submitted here.
    const confirmation = validatePasswordConfirmation(password.value, confirmPassword.value);
    if (!confirmation.valid) {
      errorKey.value = confirmation.errorKey ?? 'error.unknown';
      return;
    }
    errorKey.value = null;
    loading.value = true;
    try {
      await setup({
        username: username.value.trim(),
        email: email.value.trim(),
        display_name: displayName.value.trim(),
        password: password.value,
      });
      // Setup does not establish a session: consistent with SSR, it returns to the login page on success.
      navigate('/login?role=admin');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) {
        // An active admin already exists: the setup window is closed (GET /setup 404s as well).
        toast.error(t.value('auth.setup.unavailable'));
      } else {
        toast.error(t.value(err instanceof ApiClientError ? getApiErrorMessageKey(err) : 'error.unknown'));
      }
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
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t.value('auth.setup.heading')}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{t.value('auth.setup.intro')}</p>
          </div>
          {errorKey.value ? (
            <div
              data-testid="setup-error"
              className="mb-6 p-4 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-sm"
            >
              <span>{t.value(errorKey.value)}</span>
            </div>
          ) : null}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="setup-username" className="block text-sm font-medium text-foreground/80 mb-1.5">
                {t.value('auth.field.username')}
              </label>
              <input
                id="setup-username"
                data-testid="setup-username"
                name="username"
                type="text"
                autoComplete="username"
                required={true}
                disabled={loading.value}
                className="field-input text-sm w-full transition-colors disabled:opacity-50"
                value={username.value ?? ''}
                onInput={(__event) => {
                  username.value = View.inputValue(__event.currentTarget, username.value);
                }}
              />
            </div>
            <div>
              <label htmlFor="setup-email" className="block text-sm font-medium text-foreground/80 mb-1.5">
                {t.value('auth.field.email')}
              </label>
              <input
                id="setup-email"
                data-testid="setup-email"
                name="email"
                type="email"
                autoComplete="email"
                disabled={loading.value}
                className="field-input text-sm w-full transition-colors disabled:opacity-50"
                value={email.value ?? ''}
                onInput={(__event) => {
                  email.value = View.inputValue(__event.currentTarget, email.value);
                }}
              />
            </div>
            <div>
              <label htmlFor="setup-display-name" className="block text-sm font-medium text-foreground/80 mb-1.5">
                {t.value('auth.field.display_name')}
              </label>
              <input
                id="setup-display-name"
                data-testid="setup-display-name"
                name="display_name"
                type="text"
                autoComplete="name"
                disabled={loading.value}
                className="field-input text-sm w-full transition-colors disabled:opacity-50"
                value={displayName.value ?? ''}
                onInput={(__event) => {
                  displayName.value = View.inputValue(__event.currentTarget, displayName.value);
                }}
              />
            </div>
            <div>
              <label htmlFor="setup-password" className="block text-sm font-medium text-foreground/80 mb-1.5">
                {t.value('auth.field.password')}
              </label>
              <input
                id="setup-password"
                data-testid="setup-password"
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
            <div>
              <label htmlFor="setup-password-confirm" className="block text-sm font-medium text-foreground/80 mb-1.5">
                {t.value('auth.field.password_confirm')}
              </label>
              <input
                id="setup-password-confirm"
                data-testid="setup-password-confirm"
                name="password_confirm"
                type="password"
                autoComplete="new-password"
                required={true}
                disabled={loading.value}
                className="field-input text-sm w-full transition-colors disabled:opacity-50"
                value={confirmPassword.value ?? ''}
                onInput={(__event) => {
                  confirmPassword.value = View.inputValue(__event.currentTarget, confirmPassword.value);
                }}
              />
            </div>
            <div className="pt-2">
              <Button
                type="submit"
                loading={loading.value}
                disabled={!username.value.trim() || !password.value || !confirmPassword.value}
                variant="primary"
                size="lg"
                testId="setup-submit"
                class="w-full"
                children={() => <>{t.value('auth.setup.submit')}</>}
              />
            </div>
          </form>
        </div>
      )}
    />
  );
});
export default SetupView;
