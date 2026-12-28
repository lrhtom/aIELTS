import * as View from '../../react/view';
import { onMount } from '../../react/view';
import { DropdownMenu } from '../../react/primitives';
import { ChevronsUpDown, Moon, Sun, LogOut, Check } from 'lucide-react';
import { t, localeStore, SUPPORTED_LOCALES } from '../../i18n';
import { navigate } from '../../router';
import { authStore, logout } from '../../auth';
import { isDark, toggleTheme } from '../../theme';
import { cn } from '../ui/utils';
import { menuClasses } from '../ui/variants';
import { switchLocale } from '../language-switch';
import { toast } from '../ui/toast';
import { resetSidebarDecks } from './sidebar';

/**
 * Account menu at the bottom of the sidebar: shows the current user and collects theme, language and logout - all low-frequency actions,
 * so putting them in a menu leaves only navigation in the sidebar itself.
 */
interface Props {
  collapsed?: boolean;
  version?: string;
}
type ViewProps = Props;
const UserMenu = View.component<ViewProps>(function UserMenu(__input) {
  const collapsed = View.prop(__input, 'collapsed', () => false);
  const version = View.prop(__input, 'version', () => '' as const);

  const user = View.computed(() => authStore.value.user);
  const displayName = View.computed(() => (user.value ? user.value.display_name || user.value.username : ''));
  const initial = View.computed(() =>
    displayName.value ? (Array.from(displayName.value)[0]?.toUpperCase() ?? '') : '',
  );

  // The theme menu item must reflect the **current** state, so read the actual value from the DOM once on mount
  // (the first frame is already set up by the inline bootstrap the server injects into .dark; this only reads, never writes, to avoid overriding the user's choice).
  const dark = View.state(false);

  onMount(() => {
    dark.value = isDark();
  });

  async function handleLocale(value: string) {
    if (!(await switchLocale(value))) toast.error(t.value('language.save_failed'));
  }

  async function handleLogout(): Promise<void> {
    try {
      await logout();
      resetSidebarDecks();
      navigate('/login');
    } catch {
      // The error is already written into authStore; the shell decides how to present it.
    }
  }

  const locales = View.computed(() =>
    SUPPORTED_LOCALES.map((code) => ({ value: code, label: t.value(`language.${code}`) })),
  );
  return () => (
    <>
      {user.value ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            aria-label={t.value('sidebar.account')}
            data-testid="user-menu-trigger"
            className={cn(
              'flex w-full items-center gap-2.5 rounded-md text-left transition-colors hover:bg-muted cursor-pointer data-[state=open]:bg-muted',
              collapsed.value ? 'size-10 justify-center' : 'h-11 px-1.5',
            )}
          >
            <span
              aria-hidden="true"
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-selected text-xs font-semibold text-foreground"
            >
              {initial.value}
            </span>
            {!collapsed.value ? (
              <>
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="truncate text-[13px] font-medium text-foreground">{displayName.value}</span>
                  {user.value.email ? (
                    <span className="truncate text-xs text-muted-foreground">{user.value.email}</span>
                  ) : null}
                </span>
                <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              </>
            ) : null}
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              side={collapsed.value ? 'right' : 'top'}
              align="start"
              sideOffset={6}
              className={cn(menuClasses.content, 'w-56')}
            >
              <div className="px-2 py-1.5">
                <div className="truncate text-[13px] font-medium">{displayName.value}</div>
                {user.value.email ? (
                  <div className="truncate text-xs text-muted-foreground">{user.value.email}</div>
                ) : null}
              </div>
              <DropdownMenu.Separator className={menuClasses.separator} />
              <DropdownMenu.Item
                onSelect={() => (dark.value = toggleTheme())}
                data-testid="nav-theme-toggle"
                className={menuClasses.item}
              >
                {dark.value ? (
                  <>
                    <Sun aria-hidden="true" /> {t.value('sidebar.theme_light')}
                  </>
                ) : (
                  <>
                    <Moon aria-hidden="true" /> {t.value('sidebar.theme_dark')}
                  </>
                )}
              </DropdownMenu.Item>
              <DropdownMenu.Separator className={menuClasses.separator} />
              <div className={menuClasses.label}>{t.value('sidebar.language')}</div>
              <DropdownMenu.RadioGroup value={localeStore.value} onValueChange={handleLocale}>
                {View.items(locales.value).map((option, __index) => (
                  <View.Fragment key={View.keyFor(option.value)}>
                    {
                      <DropdownMenu.RadioItem
                        value={option.value}
                        onSelect={(event) => event.preventDefault()}
                        className={menuClasses.item}
                      >
                        {(({ checked }) => (
                          <>
                            <span className="flex size-4 items-center justify-center">
                              {checked ? <Check aria-hidden="true" /> : null}
                            </span>{' '}
                            {option.label}
                          </>
                        ))({ checked: localeStore.value === option.value })}
                      </DropdownMenu.RadioItem>
                    }
                  </View.Fragment>
                ))}
              </DropdownMenu.RadioGroup>
              <DropdownMenu.Separator className={menuClasses.separator} />
              <DropdownMenu.Item onSelect={handleLogout} data-testid="nav-logout-btn" className={menuClasses.item}>
                <LogOut aria-hidden="true" /> {t.value('nav.logout')}
              </DropdownMenu.Item>
              {version.value ? (
                <div className="px-2 pb-1 pt-2 text-[11px] text-muted-foreground">
                  {t.value('sidebar.version', { version: version.value })}
                </div>
              ) : null}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : (
        <>
          {' '}
          <div
            aria-hidden="true"
            className={cn('flex items-center gap-2.5', collapsed.value ? 'size-10 justify-center' : 'h-11 px-1.5')}
          >
            <span className="size-7 shrink-0 rounded-full skeleton-block" />
            {!collapsed.value ? <span className="h-3 flex-1 rounded skeleton-block" /> : null}
          </div>
        </>
      )}
    </>
  );
});
export default UserMenu;
