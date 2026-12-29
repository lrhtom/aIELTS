import * as View from '../../react/view';
import type { Component } from '../../react/view';
import {
  House,
  Shield,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { t } from '../../i18n';
import ModeSwitch from './ModeSwitch';
import { routeStore } from '../../router';
import { authStore } from '../../auth';
import { cn } from '../ui/utils';
import AppLogo from './AppLogo';
import UserMenu from './UserMenu';
import { homeFor } from '../../auth/portal';

/**
 * App main navigation (sidebar). On desktop it is persistent on the left and can collapse into an icon-only rail; on mobile it goes into a drawer,
 * with AppShell deciding where it goes; this component only provides the content.
 *
 */
interface Props {
  collapsed?: boolean;
  /** Hide the collapse button when inside the drawer: the drawer has its own way to close. */
  inDrawer?: boolean;
  onToggleCollapse?: () => void;
  version?: string;
}

interface NavItem {
  href: string;
  label: string;
  icon: Component<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  /** The number on the right (due count); null hides it. */
  count?: number | null;
  active: boolean;
}
type ViewProps = Props;
const AppSidebar = View.component<ViewProps>(function AppSidebar(__input) {
  const collapsed = View.prop(__input, 'collapsed', () => false);
  const inDrawer = View.prop(__input, 'inDrawer', () => false);
  const onToggleCollapse = View.prop(__input, 'onToggleCollapse');
  const version = View.prop(__input, 'version', () => '' as const);

  const path = View.computed(() => routeStore.value.path);
  const isAdmin = View.computed(() => authStore.value.user?.role === 'admin');
  const studyItems = View.computed<NavItem[]>(() => [
    { href: homeFor(authStore.value.user), label: 'aIELTS', icon: House, active: false },
  ]);

  // The admin entry is only for admins (consistent with the server's admin authorization rule), so normal users do not walk into a 403.
  const footerItems = View.computed<NavItem[]>(() => [
    // /admin has no overview page, so point directly at the first item of the admin navigation.
    ...(isAdmin.value
      ? [{ href: '/admin/users', label: t.value('nav.admin'), icon: Shield, active: path.value.startsWith('/admin') }]
      : []),
    { href: '/settings', label: t.value('nav.settings'), icon: Settings, active: path.value.startsWith('/settings') },
  ]);

  const itemClass = (active: boolean) =>
    cn(
      'group flex h-8.5 items-center gap-2.5 rounded-md text-sm transition-colors',
      collapsed.value ? 'w-10 justify-center' : 'px-2.5',
      active ? 'bg-selected font-medium text-foreground' : 'text-foreground/75 hover:bg-muted hover:text-foreground',
    );
  return () =>
    (() => {
      const navLink = (item: NavItem) => (
        <a
          href={item.href}
          aria-current={item.active ? 'page' : undefined}
          title={collapsed.value ? item.label : undefined}
          className={itemClass(item.active)}
        >
          <item.icon aria-hidden="true" className="size-4 shrink-0" />
          <span className={collapsed.value ? 'sr-only' : 'truncate'}>{item.label}</span>
          {item.count != null && item.count > 0 ? (
            <>
              {collapsed.value ? (
                <span className="sr-only">{t.value('sidebar.due_count', { count: item.count })}</span>
              ) : (
                <>
                  <span
                    aria-hidden="true"
                    className="ml-auto text-xs font-medium tabular-nums text-destructive-foreground"
                  >
                    {item.count}
                  </span>
                  <span className="sr-only">{t.value('sidebar.due_count', { count: item.count })}</span>
                </>
              )}
            </>
          ) : null}
        </a>
      );
      const groupLabel = (text: string) => (
        <>
          {collapsed.value ? (
            <div aria-hidden="true" className="mx-auto my-2 h-px w-6 bg-sidebar-border" />
          ) : (
            <div className="px-2.5 pb-1 pt-4 text-xs text-muted-foreground">{text}</div>
          )}
        </>
      );
      return (
        <nav
          aria-label={t.value('sidebar.label')}
          data-testid="app-sidebar"
          className={cn(
            'flex h-full flex-col gap-0.5 overflow-y-auto overflow-x-hidden px-2.5 py-3',
            collapsed.value && 'items-center px-3',
          )}
        >
          <div
            className={cn('mb-2 flex h-9 items-center', collapsed.value ? 'justify-center' : 'justify-between pl-1.5')}
          >
            {!collapsed.value ? <AppLogo /> : null}
            {!inDrawer.value && onToggleCollapse.value ? (
              <button
                type="button"
                onClick={onToggleCollapse.value}
                aria-label={collapsed.value ? t.value('sidebar.expand') : t.value('sidebar.collapse')}
                title={collapsed.value ? t.value('sidebar.expand') : t.value('sidebar.collapse')}
                data-testid="sidebar-collapse-toggle"
                className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
              >
                {collapsed.value ? (
                  <PanelLeftOpen aria-hidden="true" className="size-4" />
                ) : (
                  <PanelLeftClose aria-hidden="true" className="size-4" />
                )}
              </button>
            ) : null}
          </div>
          {groupLabel(t.value('sidebar.group.study'))}
          {View.items(studyItems.value).map((item, __index) => (
            <View.Fragment key={View.keyFor(item.href)}>{<>{navLink(item)}</>}</View.Fragment>
          ))}
          <div className="min-h-6 flex-1" />
          {View.items(footerItems.value).map((item, __index) => (
            <View.Fragment key={View.keyFor(item.href)}>{<>{navLink(item)}</>}</View.Fragment>
          ))}
          <div className={cn('mt-2 border-t border-sidebar-border pt-2', collapsed.value ? 'w-10' : 'w-full')}>
            <UserMenu collapsed={collapsed.value} version={version.value} />
            <ModeSwitch compact={collapsed.value} />
          </div>
        </nav>
      );
    })();
});
export default AppSidebar;
