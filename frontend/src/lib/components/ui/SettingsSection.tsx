import * as View from '../../react/view';
import type { Snippet } from '../../react/view';
import { cn } from './utils';

/**
 * One section of a settings page: title and a one-line description on the left, controls on the right; only a rule between sections.
 *
 * Replaces "one card per group of settings": cards stack label, input and button top to bottom, and with four or five cards nested on a page
 * the hierarchy rests entirely on borders and looks messy. Two columns put the description and controls side by side, so a glance at the left column shows what the page can change.
 * On narrow screens the two columns stack.
 */
interface Props {
  title: string;
  description?: string;
  testId?: string;
  class?: string;
  children: Snippet;
}
type ViewProps = Props;
const SettingsSection = View.component<ViewProps>(function SettingsSection(__input) {
  const title = View.prop(__input, 'title');
  const description = View.prop(__input, 'description');
  const testId = View.prop(__input, 'testId');
  const klass = View.prop(__input, 'class', () => '' as const);
  const children = View.prop(__input, 'children');
  return () => (
    <section
      data-testid={testId.value}
      className={cn(
        // Count "first" only among sections: when a page header, notice row or other element comes before it, the first section gets no line above it either.
        'grid gap-x-10 gap-y-4 border-t border-border py-8 first-of-type:border-t-0 first-of-type:pt-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]',
        klass.value,
      )}
    >
      <div>
        <h2 className="text-sm font-semibold text-foreground">{title.value}</h2>
        {description.value ? (
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description.value}</p>
        ) : null}
      </div>
      <div className="min-w-0">{children.value()}</div>
    </section>
  );
});
export default SettingsSection;
