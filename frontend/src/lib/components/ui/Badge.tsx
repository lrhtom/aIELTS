import * as View from '../../react/view';
import type { Snippet } from '../../react/view';
import { cn } from './utils';
import { badgeVariants } from './variants';

interface Props {
  variant?: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
  class?: string;
  testId?: string;
  children: Snippet;
}
type ViewProps = Props;
const Badge = View.component<ViewProps>(function Badge(__input) {
  const variant = View.prop(__input, 'variant', () => 'neutral' as const);
  const klass = View.prop(__input, 'class', () => '' as const);
  const testId = View.prop(__input, 'testId');
  const children = View.prop(__input, 'children');
  return () => (
    <span data-testid={testId.value} className={cn(badgeVariants({ variant: variant.value }), klass.value)}>
      {children.value()}
    </span>
  );
});
export default Badge;
