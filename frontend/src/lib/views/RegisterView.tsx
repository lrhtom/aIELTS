import * as View from '../react/view';
import Page from '../components/ui/Page';
import { entry } from '../i18n/entry';
import { onMount } from '../react/view';
import { t } from '../i18n';
import RoleSelector from '../components/shell/RoleSelector';
import { selectedPortal, accountPath, homeFor } from '../auth/portal';
import { navigate } from '../router';
import { register, authStore } from '../auth';
import { apiClient, getApiErrorMessageKey, validatePasswordConfirmation, ApiClientError } from '../api';
import type { RegistrationPolicy } from '../api';
import OIDCLoginEntry from '../components/OIDCLoginEntry';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';

// The registration page's first-frame shape is decided by the site policy, so the form must not render before the probe settles: otherwise a closed site would flash the
// form first and then have it replaced by the blocked panel. 'probing' = probing; 'unknown' = the probe failed, or this visit is not subject to the policy
// (it carries an invite token) — both fall through to the form, and whether it is allowed is ultimately decided by the server at submission time.
type RegistrationState = 'probing' | 'unknown' | RegistrationPolicy;

// The optional props.initialPolicy lets server-side rendering and tests inject a known state, avoiding a first-frame flash; in production it is driven by the probe result.
interface Props {
  initialPolicy?: RegistrationState;
}
type ViewProps = Props;
const RegisterView = View.component<ViewProps>(function RegisterView(__input) {
  const initialPolicy = View.prop(__input, 'initialPolicy', () => 'probing' as const);

  const query = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
  const linkToken = query.get('invite') ?? '';
  const role = View.state(selectedPortal());
  const inviteInput = View.state(linkToken);
  const requiresInvite = View.computed(() => role.value !== 'student' || Boolean(linkToken));
  const invite = View.computed(() => {
    if (!requiresInvite.value) return '';
    const value = inviteInput.value.trim();
    if (!value.includes('?')) return value;
    return new URLSearchParams(value.slice(value.indexOf('?') + 1)).get('invite') ?? '';
  });
  const emailRequired = View.computed(
    () =>
      (invite.value === linkToken && query.get('email_required') === '1') ||
      /[?&]email_required=1(&|$)/.test(inviteInput.value),
  );

  const username = View.state('');
  const email = View.state('');
  const displayName = View.state('');
  const password = View.state('');
  const confirmPassword = View.state('');
  const loading = View.state(false);

  // Only holds local validation errors from before submission (the two passwords do not match); request failures go through toast.
  const code = View.state('');
  const sending = View.state(false);
  const sentTo = View.state('');
  const cooldown = View.state(0);
  const codeEnabled = View.state(false);
  const emailOptional = View.state(false);
  const optional = View.computed(() => emailOptional.value && !emailRequired.value);
  const mailReady = View.state(false);
  const setupRequired = View.state(false);
  const warning = View.state('');
  const needsCode = View.computed(() => codeEnabled.value && Boolean(email.value.trim()));
  const recipient = View.computed(() => JSON.stringify([username.value.trim(), email.value.trim().toLowerCase()]));
  const canSubmit = View.computed(() =>
    Boolean(
      (!requiresInvite.value || invite.value) &&
      username.value.trim() &&
      (optional.value || email.value.trim()) &&
      password.value &&
      confirmPassword.value &&
      (!needsCode.value || (mailReady.value && /^\d{6}$/.test(code.value))),
    ),
  );

  View.watch(() => {
    if (!cooldown.value) return;
    const timer = setTimeout(() => cooldown.value--, 1000);
    return () => clearTimeout(timer);
  });

  async function sendCode() {
    if (!mailReady.value || sending.value || cooldown.value || !username.value.trim() || !email.value.trim()) return;
    sending.value = true;
    warning.value = sentTo.value = code.value = '';
    const requested = recipient.value;
    try {
      const result = await apiClient.sendRegistrationCode({
        username: username.value.trim(),
        email: email.value.trim(),
        invite: invite.value,
      });
      sentTo.value = requested;
      cooldown.value = result.retry_after;
    } catch (err) {
      warning.value =
        err instanceof ApiClientError && err.status < 500 ? t.value(getApiErrorMessageKey(err)) : entry.value.failed;
    } finally {
      sending.value = false;
    }
  }
  const errorKey = View.state<string | null>(null);

  // A visit carrying an invite token goes through the invite acceptance path, independent of policy (the invite policy is exactly what lets it through), so from the start it is treated as
  // "not subject to the policy" and handed straight to the form.
  const registrationState = View.state<RegistrationState>(initialPolicy.value);

  // A logged-in user visiting the registration page is sent straight to the dashboard: this is a UX matter, not a security fallback —
  // the CSRF layer already grades by "does this request carry a valid session", and validates with a session-bound token when logged in, so it no longer 403s.
  // Uses $effect rather than onMount: on a full page load initAuth() is async, so the auth state is not ready yet at onMount time.
  View.watch(() => {
    if (authStore.value.initialized && authStore.value.authenticated) {
      navigate(homeFor(authStore.value.user), true);
    }
  });

  // The probe also supplies mail capabilities for invite signups.
  onMount(async () => {
    if (registrationState.value !== 'probing') {
      return;
    }
    try {
      const info = await apiClient.registrationInfo();
      setupRequired.value = !!info.setup_required;
      codeEnabled.value = !!info.email_code;
      mailReady.value = !!info.mail_ready;
      emailOptional.value = !!info.email_optional;
      registrationState.value = info.policy;
    } catch {
      // A failed probe equals "policy unknown": hand over the form and let the server decide at submission time.
      registrationState.value = 'unknown';
    }
  });

  // Copy for why this visit cannot self-register; null means the form can be filled in and submitted.
  // The criterion matches the server's attemptRegistration: with an invite token only the token is looked at, without one only the policy is.
  const blockedReason = View.computed(() =>
    requiresInvite.value
      ? null
      : registrationState.value === 'closed'
        ? 'auth.error.registration_closed'
        : registrationState.value === 'invite'
          ? 'auth.error.invite_required'
          : null,
  );

  async function handleSubmit(e: React.SubmitEvent): Promise<void> {
    e.preventDefault();
    if (!canSubmit.value || loading.value || sending.value) {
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
      warning.value = '';
      const result = await register({
        role: role.value,
        ...(needsCode.value ? { verification_code: code.value } : {}),
        username: username.value.trim(),
        email: email.value.trim(),
        display_name: displayName.value.trim(),
        password: password.value,
        invite: invite.value,
      });
      if (!result?.authenticated || !authStore.value.authenticated) navigate(accountPath('/login', role.value), true);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'invite_invalid') {
        warning.value = entry.value.invalidInvite;
        return;
      }
      if (err instanceof ApiClientError && err.code === 'invalid_registration_code') {
        warning.value = entry.value.invalid;
        code.value = '';
        return;
      }
      toast.error(t.value(err instanceof ApiClientError ? getApiErrorMessageKey(err) : 'error.unknown'));
    } finally {
      loading.value = false;
    }
  }
  return () => (
    <Page
      width="narrow"
      children={() => (
        <>
          {registrationState.value === 'probing' ? (
            <div>
              <div data-testid="register-probing">
                <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <div
                    aria-hidden="true"
                    className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"
                  />
                  <span>{t.value('common.loading')}</span>
                </div>
              </div>
            </div>
          ) : (
            <>
              {setupRequired.value ? (
                <a href="/setup" className="block text-center">
                  {entry.value.setup}
                </a>
              ) : (
                <>
                  {blockedReason.value ? (
                    <div>
                      <div data-testid="register-blocked">
                        <div className="mb-6 text-center">
                          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                            {t.value('auth.register.blocked_heading')}
                          </h1>
                        </div>
                        <p className="mb-6 text-center text-sm text-muted-foreground">{t.value(blockedReason.value)}</p>
                        <a
                          href={accountPath('/login', role.value)}
                          className="block text-center text-sm text-muted-foreground hover:text-foreground transition-colors"
                        >
                          {t.value('auth.register.to_login')}
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div>
                        <div className="mb-6 text-center">
                          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                            {t.value('auth.register.heading')}
                          </h1>
                        </div>
                        <RoleSelector
                          disabled={loading.value || sending.value}
                          role={role.value}
                          bind_role={(__next) => {
                            role.value = __next;
                          }}
                        />
                        {linkToken ? (
                          <p className="mb-6 text-sm text-muted-foreground">{t.value('auth.register.invite_intro')}</p>
                        ) : null}
                        {errorKey.value ? (
                          <div
                            data-testid="register-error"
                            className="mb-6 p-4 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-sm"
                          >
                            <span>{t.value(errorKey.value)}</span>
                          </div>
                        ) : null}
                        <form onSubmit={handleSubmit} className="space-y-4">
                          {requiresInvite.value ? (
                            <div>
                              <label htmlFor="register-invite" className="block text-sm font-medium mb-1.5">
                                {entry.value.inviteCode}
                              </label>
                              <input
                                id="register-invite"
                                data-testid="register-invite"
                                required={true}
                                autoComplete="off"
                                type="text"
                                disabled={loading.value || sending.value}
                                onInput={(__event) => {
                                  inviteInput.value = View.inputValue(__event.currentTarget, inviteInput.value);
                                  (() => {
                                    code.value = warning.value = '';
                                  })?.();
                                }}
                                className="field-input w-full"
                                value={inviteInput.value ?? ''}
                              />
                              <p className="text-xs mt-2 text-slate-500">{entry.value.inviteHint}</p>
                            </div>
                          ) : null}
                          <div>
                            <label
                              htmlFor="register-username"
                              className="block text-sm font-medium text-foreground/80 mb-1.5"
                            >
                              {t.value('auth.field.username')}
                            </label>
                            <input
                              id="register-username"
                              data-testid="register-username"
                              name="username"
                              type="text"
                              autoComplete="username"
                              maxLength={150}
                              onInput={(__event) => {
                                username.value = View.inputValue(__event.currentTarget, username.value);
                                (() => {
                                  code.value = warning.value = '';
                                })?.();
                              }}
                              required={true}
                              disabled={loading.value}
                              className="field-input text-sm w-full transition-colors disabled:opacity-50"
                              value={username.value ?? ''}
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="register-email"
                              className="block text-sm font-medium text-foreground/80 mb-1.5"
                            >
                              {t.value('auth.field.email')}{' '}
                              {optional.value ? (
                                <small>
                                  {' · '}
                                  {entry.value.optional}
                                </small>
                              ) : null}
                            </label>
                            <input
                              id="register-email"
                              data-testid="register-email"
                              name="email"
                              type="email"
                              autoComplete="email"
                              required={!optional.value}
                              onInput={(__event) => {
                                email.value = View.inputValue(__event.currentTarget, email.value);
                                (() => {
                                  code.value = warning.value = '';
                                })?.();
                              }}
                              disabled={loading.value}
                              className="field-input text-sm w-full transition-colors disabled:opacity-50"
                              value={email.value ?? ''}
                            />
                          </div>
                          {codeEnabled.value ? (
                            <>
                              {needsCode.value && mailReady.value ? (
                                <div>
                                  <label htmlFor="register-code" className="block text-sm font-medium mb-1.5">
                                    {entry.value.code}
                                  </label>
                                  <div className="flex gap-2">
                                    <input
                                      id="register-code"
                                      data-testid="register-code"
                                      inputMode="numeric"
                                      autoComplete="one-time-code"
                                      required={true}
                                      pattern={['[0-9]', 6].join('')}
                                      maxLength={6}
                                      disabled={loading.value}
                                      className="field-input min-w-0 flex-1 text-sm"
                                      value={code.value ?? ''}
                                      onInput={(__event) => {
                                        code.value = View.inputValue(__event.currentTarget, code.value);
                                      }}
                                    />
                                    <button
                                      type="button"
                                      data-testid="send-code"
                                      onClick={sendCode}
                                      disabled={
                                        loading.value ||
                                        sending.value ||
                                        (requiresInvite.value && !invite.value) ||
                                        !username.value.trim() ||
                                        cooldown.value > 0
                                      }
                                      className="text-sm font-medium text-blue-700 disabled:opacity-50"
                                    >
                                      {sending.value
                                        ? entry.value.sending
                                        : cooldown.value
                                          ? cooldown.value + 's'
                                          : entry.value.send}
                                    </button>
                                  </div>
                                  {recipient.value === sentTo.value ? (
                                    <p role="status" className="text-sm mt-1 text-emerald-700">
                                      {entry.value.sent}
                                    </p>
                                  ) : null}
                                </div>
                              ) : (
                                <>
                                  {!mailReady.value && (needsCode.value || !optional.value) ? (
                                    <p role="status" className="text-sm text-amber-800">
                                      {entry.value.noMail} {optional.value ? entry.value.skip : ''}
                                    </p>
                                  ) : (
                                    <>
                                      {optional.value ? (
                                        <p className="text-xs text-slate-500">{entry.value.hint}</p>
                                      ) : null}
                                    </>
                                  )}
                                </>
                              )}
                            </>
                          ) : null}
                          {warning.value ? (
                            <p role="alert" className="text-sm text-red-700">
                              {warning.value}
                            </p>
                          ) : null}
                          <div>
                            <label
                              htmlFor="register-display-name"
                              className="block text-sm font-medium text-foreground/80 mb-1.5"
                            >
                              {t.value('auth.field.display_name')}
                            </label>
                            <input
                              id="register-display-name"
                              data-testid="register-display-name"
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
                            <label
                              htmlFor="register-password"
                              className="block text-sm font-medium text-foreground/80 mb-1.5"
                            >
                              {t.value('auth.field.password')}
                            </label>
                            <input
                              id="register-password"
                              aria-describedby="password-rule"
                              data-testid="register-password"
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
                          <p id="password-rule" className="text-xs text-slate-500">
                            {entry.value.minimum}
                          </p>
                          <div>
                            <label
                              htmlFor="register-password-confirm"
                              className="block text-sm font-medium text-foreground/80 mb-1.5"
                            >
                              {t.value('auth.field.password_confirm')}
                            </label>
                            <input
                              id="register-password-confirm"
                              data-testid="register-password-confirm"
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
                              disabled={!canSubmit.value || sending.value}
                              variant="primary"
                              size="lg"
                              testId="register-submit"
                              class="w-full"
                              children={() => <>{t.value('auth.register.submit')}</>}
                            />
                          </div>
                        </form>
                        <div className="mt-6 text-center text-sm">
                          <a
                            href={accountPath('/login', role.value)}
                            className="text-muted-foreground hover:text-foreground transition-colors"
                          >
                            {t.value('auth.register.to_login')}
                          </a>
                        </div>{' '}
                        {!requiresInvite.value ? <OIDCLoginEntry labelKey="auth.register.oidc" /> : null}
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    />
  );
});
export default RegisterView;
