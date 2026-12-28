import * as View from '../react/view';
import { Globe } from 'lucide-react';
import { localeStore, t, SUPPORTED_LOCALES } from '../i18n';
import Select from './ui/Select';
import { switchLocale } from './language-switch';
import { toast } from './ui/toast';
type ViewProps = {};
const LanguageSwitcher = View.component<ViewProps>(function LanguageSwitcher(__input) {
  /**
   * The language switcher in the logged-out header; see language-switch.ts for the switching logic (persistence target, rollback).
   *
   * The dropdown itself is ui/Select (Radix UI) rather than a native select element: with the native control, under both the light and dark themes
   * the appearance is decided by the system, and its height and colors never align with the other header controls.
   */
  const options = View.computed(() =>
    SUPPORTED_LOCALES.map((code) => ({ value: code, label: t.value(`language.${code}`) })),
  );

  const saving = View.state(false);

  async function handleSelect(value: string) {
    saving.value = true;
    try {
      if (!(await switchLocale(value))) toast.error(t.value('language.save_failed'));
    } finally {
      saving.value = false;
    }
  }
  return () => (
    <div className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-2 transition-colors">
      <Globe aria-hidden="true" className="size-3.5 shrink-0 opacity-70" />
      <Select
        value={localeStore.value}
        options={options.value}
        onValueChange={handleSelect}
        disabled={saving.value}
        ariaLabel={t.value('language.label')}
        testId="language-select"
        size="sm"
        class="w-20 border-0 bg-transparent px-0 hover:bg-transparent dark:bg-transparent dark:hover:bg-transparent"
      />
    </div>
  );
});
export default LanguageSwitcher;
