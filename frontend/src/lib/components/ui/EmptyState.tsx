import * as View from '../../react/view';
import type { Component, Snippet } from '../../react/view';
import { cn } from './utils';

/**
 * The placeholder a list or page shows when it has nothing to show: a dashed frame, a muted icon naming what is missing,
 * one line of text, and optionally the action that fills it (for example "create a deck").
 *
 * Ten views had their own copy of the dashed frame with only a grey line inside. The icon tells at a glance which kind of
 * thing is absent before the text is read; it is decorative, so it stays hidden from screen readers and the text alone
 * carries the meaning.
 */
interface Props {
  icon: Component<{ className?: string; strokeWidth?: number; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  text: string;
  testId?: string;
  class?: string;
  /** The action that fills the empty place, rendered below the text. */
  children?: Snippet;
}
type ViewProps = Props;
const EmptyState = View.component<ViewProps>(function EmptyState(__input) {
  const Icon = View.prop(__input, 'icon');
  const text = View.prop(__input, 'text');
  const testId = View.prop(__input, 'testId');
  const klass = View.prop(__input, 'class', () => '' as const);
  const children = View.prop(__input, 'children');
  return () => (
    <div
      data-testid={testId.value}
      className={cn('rounded-lg border border-dashed border-border py-16 text-center', klass.value)}
    >
      <Icon.value strokeWidth={1.5} aria-hidden="true" className="mx-auto mb-3 size-8 text-muted-foreground/60" />
      <p className="text-sm text-muted-foreground">{text.value}</p>
      {children.value ? <div className="mt-4">{children.value()}</div> : null}
    </div>
  );
});
export default EmptyState;
