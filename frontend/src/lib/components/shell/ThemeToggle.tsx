import * as View from '../../react/view';
import { onMount } from '../../react/view';
import { Moon, Sun } from 'lucide-react';
import { t } from '../../i18n';
import { toggleTheme } from '../../theme';
type ViewProps = {};
const ThemeToggle = View.component<ViewProps>(function ThemeToggle(__input) {
  // The icon must reflect the **current** state, so read the actual value from the DOM once on mount
  // (the first frame is already set up by the inline bootstrap the server injects into .dark; this only reads, never writes, to avoid overriding the user's choice).
  const dark = View.state(false);

  onMount(() => {
    dark.value = document.documentElement.classList.contains('dark');
  });
  return () => (
    <>
      {' '}
      <button
        type="button"
        data-testid="nav-theme-toggle"
        title={t.value('nav.toggle_theme')}
        aria-label={t.value('nav.toggle_theme')}
        onClick={() => (dark.value = toggleTheme())}
        className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
      >
        {dark.value ? <Sun aria-hidden="true" className="size-4" /> : <Moon aria-hidden="true" className="size-4" />}
      </button>
    </>
  );
});
export default ThemeToggle;
