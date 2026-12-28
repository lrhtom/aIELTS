import { derived, get, writable } from '../react/store';
import { apiClient } from '../api';
import { resetSidebarDecks } from '../components/shell/sidebar';
import type {
  User,
  SessionResponse,
  LoginResponse,
  TOTPLoginResponse,
  LogoutResponse,
  RegisterRequest,
  RegisterResponse,
  SetupRequest,
  SetupResponse,
} from '../api';
import { ensureCatalog, setLocale, isSupportedLocale } from '../i18n';

export interface AuthState {
  initialized: boolean;
  loading: boolean;
  authenticated: boolean;
  user: User | null;
  error: string | null;
}

const initialState: AuthState = {
  initialized: false,
  loading: false,
  authenticated: false,
  user: null,
  error: null,
};

export const authStore = writable<AuthState>(initialState);

// WebSocket and EventSource errors do not expose the HTTP response status.
// Recheck explicitly and keep the current account during temporary network failures.
let checking = false;
export async function recheckSession(): Promise<void> {
  const previous = get(authStore);
  if (checking || previous.loading || !previous.user) return;
  checking = true;
  try {
    const session = await apiClient.request<SessionResponse>('/api/v1/auth/session', { cache: 'no-store' });
    if (get(authStore).user !== previous.user) return;
    if (!session.authenticated || !session.user) {
      apiClient.onUnauthorized?.();
    } else if (session.user.id !== previous.user.id || session.user.portal !== previous.user.portal) {
      // Another tab changed the account or an administrator changed this user's permissions.
      clearSession();
      window.location.reload();
    } else {
      apiClient.setCsrfToken(session.csrf_token);
    }
  } catch {
    // A transport error alone is not proof of session expiry.
  } finally {
    checking = false;
  }
}

/**
 * The signed-in account's timezone as stored, empty when signed out. Pages pass it to the date formatters, which read
 * an empty or unknown name as UTC.
 */
export const timeZoneStore = derived(authStore, (s) => s.user?.timezone ?? '');

/** Apply a timezone the settings page just saved, so every page shows times in it without a reload. */
export function setSessionTimeZone(timezone: string): void {
  authStore.update((s) => (s.user ? { ...s, user: { ...s.user, timezone } } : s));
}

/**
 * Initialize auth session state (calls GET /api/v1/auth/session)
 */
export async function initAuth(): Promise<SessionResponse | null> {
  authStore.update((s) => ({ ...s, loading: true, error: null }));
  try {
    const session = await apiClient.getSession();
    authStore.set({
      initialized: true,
      loading: false,
      authenticated: session.authenticated,
      user: session.user,
      error: null,
    });
    if (session.user?.locale && isSupportedLocale(session.user.locale)) {
      await ensureCatalog(session.user.locale);
      setLocale(session.user.locale);
    }
    // The page may be reloaded into a different account; never carry the previous sidebar list into it.
    resetSidebarDecks();
    return session;
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    authStore.set({
      initialized: true,
      loading: false,
      authenticated: false,
      user: null,
      error: errorMsg,
    });
    resetSidebarDecks();
    return null;
  }
}

/**
 * Reset auth state to zero when the session becomes invalid mid-way (called by the shell in ApiClient.onUnauthorized).
 *
 * Deliberately leaves error untouched: what the UI shows is up to the caller; this only handles "no longer claiming to be logged in".
 * Not navigating here is for the same reason - navigation policy belongs to the shell.
 */
export function clearSession(): void {
  authStore.set({
    initialized: true,
    loading: false,
    authenticated: false,
    user: null,
    error: null,
  });
  // The sidebar list belongs to the account that just lost its session; drop it before the shell renders a signed-out page.
  resetSidebarDecks();
}

/**
 * SPA login operation
 */
export async function login(username: string, password: string, role?: User['portal']): Promise<LoginResponse> {
  authStore.update((s) => ({ ...s, loading: true, error: null }));
  try {
    const res = await apiClient.login({ username, password, ...(role ? { role } : {}) });
    if (res.authenticated && res.user) {
      authStore.set({
        initialized: true,
        loading: false,
        authenticated: true,
        user: res.user,
        error: null,
      });
      if (res.user.locale && isSupportedLocale(res.user.locale)) {
        await ensureCatalog(res.user.locale);
        setLocale(res.user.locale);
      }
      // A new login owns a new sidebar; the previous account's list and its throttle must not survive it.
      resetSidebarDecks();
    } else {
      authStore.update((s) => ({ ...s, loading: false }));
    }
    return res;
  } catch (err) {
    authStore.update((s) => ({
      ...s,
      loading: false,
      error: err instanceof Error ? err.message : String(err),
    }));
    throw err;
  }
}

/**
 * SPA login second step (TOTP): submit the one-time code or a one-time recovery code and establish auth state on success.
 * The second-step credential is issued by the server after the password passes (HttpOnly cookie); this only submits and syncs state.
 */
export async function completeTOTP(code: string): Promise<TOTPLoginResponse> {
  authStore.update((s) => ({ ...s, loading: true, error: null }));
  try {
    const res = await apiClient.submitTOTP(code);
    if (res.authenticated && res.user) {
      authStore.set({
        initialized: true,
        loading: false,
        authenticated: true,
        user: res.user,
        error: null,
      });
      if (res.user.locale && isSupportedLocale(res.user.locale)) {
        await ensureCatalog(res.user.locale);
        setLocale(res.user.locale);
      }
      // A new login owns a new sidebar; the previous account's list and its throttle must not survive it.
      resetSidebarDecks();
    } else {
      authStore.update((s) => ({ ...s, loading: false }));
    }
    return res;
  } catch (err) {
    authStore.update((s) => ({
      ...s,
      loading: false,
      error: err instanceof Error ? err.message : String(err),
    }));
    throw err;
  }
}

/**
 * SPA logout operation
 */
export async function logout(): Promise<LogoutResponse> {
  authStore.update((s) => ({ ...s, loading: true }));
  try {
    const res = await apiClient.logout();
    authStore.set({
      initialized: true,
      loading: false,
      authenticated: false,
      user: null,
      error: null,
    });
    resetSidebarDecks();
    return res;
  } catch (err) {
    authStore.update((s) => ({
      ...s,
      loading: false,
      error: err instanceof Error ? err.message : String(err),
    }));
    throw err;
  }
}

/**
 * Record that the signed-in account now has a local password.
 *
 * Called after the passwordless "set first password" form succeeds. Refetching the session would be a second round
 * trip for one boolean that the successful write already established, so the store is updated in place instead.
 */
export function markPasswordSet(): void {
  authStore.update((state) =>
    state.user ? { ...state, user: { ...state.user, has_password: true } } : state
  );
}

/**
 * Re-read the canonical session before mounting the new account's workspace.
 */
export async function register(input: RegisterRequest): Promise<RegisterResponse> {
  const res = await apiClient.register(input);
  if (res.authenticated) {
    resetSidebarDecks();
    await initAuth();
  }
  return res;
}

/**
 * SPA first-admin bootstrap: likewise establishes no session and redirects to the login page on success.
 */
export async function setup(input: SetupRequest): Promise<SetupResponse> {
  return apiClient.setup(input);
}
