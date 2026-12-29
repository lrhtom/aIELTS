import * as View from './lib/react/view';
import { onMount } from './lib/react/view';
import { routeStore, initRouter, navigate, viewKey } from './lib/router';
import { localeStore } from './lib/i18n';
import { authStore, initAuth, clearSession, recheckSession } from './lib/auth';
import { redirectFor } from './lib/auth/portal';
import { apiClient } from './lib/api';
import { appVersion } from './lib/version';
import { isPracticePage } from './lib/site/navigation';
import PracticeView from './lib/views/PracticeView';
import AppShell from './lib/components/shell/AppShell';
import Toaster from './lib/components/ui/Toaster';
import ConfirmHost from './lib/components/ui/ConfirmHost';
import NotFoundView from './lib/views/NotFoundView';
type ViewProps = {};
const App = View.component<ViewProps>(function App(__input) {
  // The app version comes from a meta tag the server injects into <head> of the entry; it is empty in dev mode or static previews and the footer hides it.
  const version = appVersion();

  // Keep protected views unmounted during bootstrap and while a redirect is pending.
  const redirect = View.computed(() => redirectFor(routeStore.value.path, authStore.value.user));

  View.watch(() => {
    if (authStore.value.initialized && redirect.value) navigate(redirect.value, true);
  });

  onMount(() => {
    apiClient.onUnauthorized = () => {
      apiClient.setCsrfToken(null);
      clearSession();
    };
    void initAuth();
    const cleanup = initRouter();
    const check = () => {
      if (document.visibilityState === 'visible') void recheckSession();
    };
    const timer = window.setInterval(check, 30000);
    window.addEventListener('pageshow', check);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      apiClient.onUnauthorized = null;
      cleanup();
    };
  });

  // Sync the current language to the lang attribute on the HTML root element
  View.watch(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = localeStore.value;
    }
  });

  const standalone = View.computed(
    () => routeStore.value.route && isPracticePage(routeStore.value.path, routeStore.value.query),
  );

  View.watch(() => {
    if (authStore.value.authenticated && routeStore.value.path === '/writing/chart')
      navigate('/writing/task1' + window.location.search, true);
  });
  const ActiveComponent = View.computed(() =>
    standalone.value ? PracticeView : (routeStore.value.route?.component ?? (NotFoundView as any)),
  );

  // Keep persistent portal/workspace shells mounted across intra-portal navigation so sidebar scroll position,
  // collapsed state, and in-memory drafts do not reset on every click; keep per-route rebuilds for account and administration views.
  const activeKey = View.computed(() => {
    const name = routeStore.value.route?.name ?? '';
    if (standalone.value) return viewKey(routeStore.value);
    if (name === 'home' || name.startsWith('site-')) return 'shell:student';
    if (name.startsWith('teacher-portal')) return 'shell:teacher-portal';
    if (name.startsWith('admin-portal')) return 'shell:admin-portal';
    if (name === 'teacher') return 'shell:tutor';
    return viewKey(routeStore.value);
  });
  return () => (
    <>
      {authStore.value.initialized && !redirect.value ? (
        <AppShell
          version={version}
          children={() => <View.Fragment key={View.keyFor(activeKey.value)}>{<ActiveComponent.value />}</View.Fragment>}
        />
      ) : null}
      <Toaster />
      <ConfirmHost />
    </>
  );
});
export default App;
