import * as View from '../../react/view';
import type { Snippet } from '../../react/view';
import { Dialog as BitsDialog } from '../../react/primitives';
import { Menu } from 'lucide-react';
import { t } from '../../i18n';
import { teacherText } from '../../i18n/teacher';
import { routeStore, navigate } from '../../router';
import { links, sitePage } from '../../views/teacher/navigation';
import { legacyRedirects } from '../../site/navigation';
import { authStore } from '../../auth';
import { apiClient } from '../../api';
import { cn } from '../ui/utils';
import Button from '../ui/Button';
import LanguageSwitcher from '../LanguageSwitcher';
import ThemeToggle from './ThemeToggle';
import AppLogo from './AppLogo';
import AppSidebar from './AppSidebar';
import StudentWorkspace from './StudentWorkspace';
import AccountLayout from './AccountLayout';
import { sidebarCollapsed, setSidebarCollapsed, refreshSidebarDecks, handleDataChanged } from './sidebar';

/**
 * App shell: picks one of three layouts by route and login state.
 *
 * - sidebar: regular pages when logged in. On desktop the sidebar is persistent (collapsible into an icon rail); on narrow screens it becomes a top bar + drawer.
 * - focus: the review page. No app bar and no navigation: a long card needs the height, and the page carries its own exit link.
 * - bare: logged-out pages such as login, registration and password recovery, plus public pages accessed while logged out (share browsing, unsubscribe).
 *
 * While the session is still loading it lays out as "logged in": the vast majority of visits come from logged-in users, and drawing the sidebar first and then switching away
 * in the rare cases causes far less jank than jumping from no sidebar to a sidebar on every load.
 */
interface Props {
  version?: string;
  children: Snippet;
}
type ViewProps = Props;
const AppShell = View.component<ViewProps>(function AppShell(__input) {
  const version = View.prop(__input, 'version', () => '' as const);
  const children = View.prop(__input, 'children');

  // These pages hide app navigation whether or not you are logged in: they are steps before entering the app.
  const BARE_ROUTES = new Set([
    'login',
    'totp-login',
    'register',
    'setup',
    'forgot-password',
    'reset-password',
    'verify-email',
    'confirm-email-change',
    'unsubscribe',
  ]);
  const FOCUS_ROUTES = new Set(['review']);

  const routeName = View.computed(() => routeStore.value.route?.name ?? '');

  View.watch(() => {
    const redirect = legacyRedirects.get(routeStore.value.path);
    if (redirect) {
      navigate(redirect + (routeStore.value.search ? '?' + routeStore.value.search : ''), true);
      return;
    }
    if (routeName.value === 'teacher' && routeStore.value.query.practice) {
      navigate(links[sitePage('/', routeStore.value.query.practice)], true);
    }
  });
  const signedOut = View.computed(() => authStore.value.initialized && !authStore.value.authenticated);
  const layout = View.computed<'sidebar' | 'focus' | 'bare'>(() =>
    BARE_ROUTES.has(routeName.value) || signedOut.value
      ? 'bare'
      : FOCUS_ROUTES.has(routeName.value)
        ? 'focus'
        : 'sidebar',
  );

  const drawerOpen = View.state(false);

  // The sidebar's deck list and due counts stay in sync with writes: creating, deleting or renaming decks in a page, or adding/removing cards,
  // never changes the route, and refreshing only "when the page changes" would keep showing a stale list until the whole page is reloaded.
  apiClient.onDataChanged = (kind) => {
    if (authStore.value.authenticated) handleDataChanged(apiClient, kind);
  };

  // Changing page closes the drawer: links inside the drawer are handled by the global route proxy and do not trigger closing themselves.
  // At the same time it refreshes the sidebar's per-deck due counts (throttled), so after reviewing or adding/removing decks the new numbers are there when you reach another page.
  View.watch(() => {
    void routeStore.value.path;
    drawerOpen.value = false;
    if (authStore.value.authenticated) {
      void refreshSidebarDecks(apiClient);
    }
  });
  return () => (
    <>
      {routeName.value === 'teacher' ||
      routeName.value === 'home' ||
      routeName.value.startsWith('site-') ||
      routeName.value.startsWith('teacher-portal') ||
      routeName.value.startsWith('admin-portal') ? (
        <View.Fragment key={View.keyFor(authStore.value.user?.id)}>
          {
            <>
              {authStore.value.initialized ? (
                <>
                  {routeName.value.startsWith('teacher-portal') || routeName.value.startsWith('admin-portal') ? (
                    <>{children.value()}</>
                  ) : (
                    <StudentWorkspace children={() => <>{children.value()}</>} />
                  )}
                </>
              ) : null}
            </>
          }
        </View.Fragment>
      ) : (
        <>
          {BARE_ROUTES.has(routeName.value) ? (
            <AccountLayout children={() => <>{children.value()}</>} />
          ) : (
            <>
              {layout.value === 'sidebar' ? (
                <>
                  {' '}
                  <div
                    className="flex min-h-screen bg-background text-foreground [--app-header-h:3.5rem] md:[--app-header-h:0px]"
                    style={{ ...View.style(['--app-sidebar-w: ', sidebarCollapsed.value ? '4rem' : '15rem'].join('')) }}
                  >
                    <aside
                      className={cn(
                        'app-sidebar sticky top-0 hidden h-screen shrink-0 border-r border-sidebar-border bg-sidebar transition-[width] duration-200 ease-out md:block',
                        sidebarCollapsed.value ? 'w-16' : 'w-60',
                      )}
                    >
                      <AppSidebar
                        collapsed={sidebarCollapsed.value}
                        onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed.value)}
                        version={version.value}
                      />
                    </aside>
                    <div className="flex min-w-0 flex-1 flex-col">
                      {' '}
                      <header className="sticky top-0 z-30 flex h-(--app-header-h) items-center gap-2 border-b border-border bg-background/85 px-3 backdrop-blur-md md:hidden">
                        <BitsDialog.Root
                          open={drawerOpen.value}
                          onOpenChange={(__next) => {
                            drawerOpen.value = __next;
                          }}
                        >
                          <BitsDialog.Trigger
                            aria-label={t.value('sidebar.open')}
                            data-testid="sidebar-drawer-trigger"
                            className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
                          >
                            <Menu aria-hidden="true" className="size-5" />
                          </BitsDialog.Trigger>
                          <BitsDialog.Portal>
                            <BitsDialog.Overlay className="fixed inset-0 z-50 bg-overlay data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
                            <BitsDialog.Content className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-sidebar-border bg-sidebar shadow-xl duration-200 data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left">
                              <BitsDialog.Title className="sr-only">{t.value('sidebar.label')}</BitsDialog.Title>
                              <AppSidebar inDrawer={true} version={version.value} />
                            </BitsDialog.Content>
                          </BitsDialog.Portal>
                        </BitsDialog.Root>
                        <AppLogo />
                      </header>
                      <main className="min-w-0 flex-1">{children.value()}</main>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {layout.value === 'focus' ? (
                    <div className="flex min-h-screen flex-col bg-background text-foreground">
                      <main className="min-w-0 flex-1">{children.value()}</main>
                    </div>
                  ) : (
                    <div className="flex min-h-screen flex-col bg-background text-foreground">
                      <header className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
                        <AppLogo />
                        <div className="flex items-center gap-2">
                          <ThemeToggle />
                          <LanguageSwitcher />
                          {!authStore.value.authenticated ? (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                href="/teacher"
                                children={() => teacherText.value.teacher}
                              />
                              <Button
                                variant="primary"
                                size="sm"
                                href="/login"
                                testId="nav-login-link"
                                children={() => <>{t.value('nav.login')}</>}
                              />
                            </>
                          ) : null}
                        </div>
                      </header>
                      <main className="min-w-0 flex-1">{children.value()}</main>
                      <footer className="py-6 text-center text-xs text-muted-foreground">
                        <a
                          href="https://github.com/bestnite/engram"
                          target="_blank"
                          rel="noreferrer noopener"
                          className="font-medium transition-colors hover:text-foreground"
                        >
                          {t.value('app.name')}
                        </a>
                        {version.value ? (
                          <>
                            <span aria-hidden="true">{' · '}</span>
                            <span>{version.value}</span>
                          </>
                        ) : null}
                      </footer>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </>
  );
});
export default AppShell;
