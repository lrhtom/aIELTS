<script lang="ts">
  import { onMount } from 'svelte';
  import { routeStore, initRouter, navigate, viewKey } from './lib/router';
  import { localeStore } from './lib/i18n';
  import { authStore, initAuth, clearSession, recheckSession } from './lib/auth';
  import { redirectFor } from './lib/auth/portal';
  import { apiClient } from './lib/api';
  import { appVersion } from './lib/version';
  import { isPracticePage } from './lib/site/navigation';
  import PracticeView from './lib/views/PracticeView.svelte';
  import AppShell from './lib/components/shell/AppShell.svelte';
  import Toaster from './lib/components/ui/Toaster.svelte';
  import ConfirmHost from './lib/components/ui/ConfirmHost.svelte';
  import NotFoundView from './lib/views/NotFoundView.svelte';

  // The app version comes from a meta tag the server injects into <head> of the entry; it is empty in dev mode or static previews and the footer hides it.
  const version = appVersion();

  // Keep protected views unmounted during bootstrap and while a redirect is pending.
  const redirect = $derived(redirectFor($routeStore.path, $authStore.user));
  $effect(() => {
    if ($authStore.initialized && redirect) navigate(redirect, true);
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
  $effect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = $localeStore;
    }
  });

  const standalone = $derived($routeStore.route && isPracticePage($routeStore.path, $routeStore.query));
  $effect(() => {
    if ($authStore.authenticated && $routeStore.path === '/writing/chart') navigate('/writing/task1' + window.location.search, true);
  });
  const ActiveComponent = $derived(standalone ? PracticeView : ($routeStore.route?.component ?? (NotFoundView as any)));

  // Keep persistent portal/workspace shells mounted across intra-portal navigation so sidebar scroll position,
  // collapsed state, and in-memory drafts do not reset on every click; keep per-route rebuilds for Engram views.
  const activeKey = $derived.by(() => {
    const name = $routeStore.route?.name ?? '';
    if (standalone) return viewKey($routeStore);
    if (name === 'home' || name.startsWith('site-')) return 'shell:student';
    if (name.startsWith('teacher-portal')) return 'shell:teacher-portal';
    if (name.startsWith('admin-portal')) return 'shell:admin-portal';
    if (name === 'teacher') return 'shell:tutor';
    return viewKey($routeStore);
  });
</script>

{#if $authStore.initialized && !redirect}
<AppShell {version}>
  {#key activeKey}
    <ActiveComponent />
  {/key}
</AppShell>
{/if}
<Toaster />
<ConfirmHost />
