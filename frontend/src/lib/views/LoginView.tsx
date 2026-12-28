import * as View from '../react/view';
import Page from '../components/ui/Page';
import { onMount } from '../react/view';
import { t } from '../i18n';
import { entry } from '../i18n/entry';
import { Eye, EyeOff } from 'lucide-react';
import { navigate } from '../router';
import { login, authStore } from '../auth';
import { selectedPortal, accountPath, homeFor } from '../auth/portal';
import RoleSelector from '../components/shell/RoleSelector';
import { apiClient, getApiErrorMessageKey, ApiClientError } from '../api';
import type { RegistrationPolicy } from '../api';
import OIDCLoginEntry from '../components/OIDCLoginEntry';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';

// Whether the login page can offer a link to self-service registration is decided by the site policy, so the link must not render
// before the probe settles: otherwise a closed site would flash a link that leads to a blocked page.
// 'probing' = probe in flight; 'unknown' = the probe failed, and the link is offered because the server decides at submission time.
type RegistrationState = 'probing' | 'unknown' | RegistrationPolicy;

// The optional props.initialPolicy lets server-side rendering and tests inject a known state, avoiding a first-frame flash; in production it is driven by the probe result.
interface Props {
  initialPolicy?: RegistrationState;
}
type ViewProps = Props;
const LoginView = View.component<ViewProps>(function LoginView(__input) {
  const role = View.state(selectedPortal());
  const initialPolicy = View.prop(__input, 'initialPolicy', () => 'probing' as const);

  // The initial policy is only read once to seed state; later updates come from the probe.
  const registrationState = View.state<RegistrationState>(initialPolicy.value);

  const username = View.state('');
  const password = View.state('');
  const loading = View.state(false);
  const revealed = View.state(false);
  const setupRequired = View.state(false);

  // A logged-in user visiting the login page is sent straight to the dashboard: this is a UX matter, not a security fallback —
  // the CSRF layer already grades by "does this request carry a valid session", and validates with a session-bound token when logged in, so it no longer 403s.
  // Uses $effect rather than onMount: on a full page load initAuth() is async, so the auth state is not ready yet at onMount time.
  View.watch(() => {
    if (authStore.value.initialized && authStore.value.authenticated) {
      navigate(homeFor(authStore.value.user), true);
    }
  });

  // Policy probe: read-only, callable anonymously.
  onMount(async () => {
    if (registrationState.value !== 'probing') {
      return;
    }
    try {
      const info = await apiClient.registrationInfo();
      registrationState.value = info.policy;
      setupRequired.value = !!info.setup_required;
    } catch {
      // A failed probe equals "policy unknown": offer the link, because the server still decides at submission time.
      registrationState.value = 'unknown';
    }
  });

  // 'open' is the only policy that lets an anonymous visitor create an account, so only then is a generic register link useful.
  // 'unknown' also shows it: hiding a working path is worse than leading one visitor to a page that explains why it is blocked.
  // 'probing' shows nothing, so a closed site never flashes a link that immediately disappears; 'invite' shows nothing because
  // the only way in is an invite token carried by a link the visitor already has.
  const showRegisterLink = View.computed(
    () => registrationState.value === 'open' || registrationState.value === 'unknown',
  );

  async function handleSubmit(e: React.SubmitEvent): Promise<void> {
    e.preventDefault();
    if (!username.value.trim() || !password.value) {
      return;
    }
    loading.value = true;

    try {
      const res = await login(username.value.trim(), password.value, role.value);
      if (res.requires_totp) {
        // First factor passed, second factor required: enter the SPA's second step (protocol GET/POST /api/v1/auth/totp).
        // The second-step credential is an HttpOnly cookie the server issues in this response, so navigation must happen right away.
        navigate('/login/totp');
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        toast.error(err.code === 'wrong_portal' ? entry.value.wrongRole : t.value(getApiErrorMessageKey(err)));
      } else {
        toast.error(t.value('error.unknown'));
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
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{entry.value.title}</h1>
          </div>
          <RoleSelector
            disabled={loading.value}
            role={role.value}
            bind_role={(__next) => {
              role.value = __next;
            }}
          />
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-username" className="block text-sm font-medium text-foreground/80 mb-1.5">
                {t.value('auth.field.username')}
              </label>
              <input
                id="login-username"
                data-testid="login-username"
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
              <label htmlFor="login-password" className="block text-sm font-medium text-foreground/80 mb-1.5">
                {t.value('auth.field.password')}
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  data-testid="login-password"
                  name="password"
                  type={revealed.value ? 'text' : 'password'}
                  autoComplete="current-password"
                  required={true}
                  disabled={loading.value}
                  className="field-input text-sm w-full transition-colors disabled:opacity-50"
                  style={View.style('padding-right: 46px')}
                  value={password.value ?? ''}
                  onInput={(__event) => {
                    password.value = View.inputValue(__event.currentTarget, password.value);
                  }}
                />
                <button
                  type="button"
                  aria-label={revealed.value ? entry.value.hide : entry.value.show}
                  onClick={() => (revealed.value = !revealed.value)}
                  className="absolute right-0 inset-y-0 px-3 text-slate-500"
                >
                  {revealed.value ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            <div className="text-right text-sm">
              <a href="/forgot-password">{entry.value.forgot}</a>
            </div>
            <div className="pt-2">
              <Button
                type="submit"
                loading={loading.value}
                disabled={!username.value.trim() || !password.value}
                variant="primary"
                size="lg"
                testId="login-submit"
                class="w-full"
                children={() => <>{t.value('auth.login.submit')}</>}
              />
            </div>
          </form>
          {setupRequired.value ? (
            <div className="mt-6 text-center text-sm">
              <a href="/setup">{entry.value.setup}</a>
            </div>
          ) : (
            <>
              {showRegisterLink.value || role.value !== 'student' ? (
                <div className="mt-6 text-center text-sm">
                  <a
                    href={accountPath('/register', role.value)}
                    data-testid="login-to-register"
                    className="text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {t.value('auth.login.to_register')}
                  </a>
                </div>
              ) : null}
            </>
          )}{' '}
          <OIDCLoginEntry />
        </div>
      )}
    />
  );
});
export default LoginView;
