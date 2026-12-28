import * as View from '../../react/view';
import type { Snippet } from '../../react/view';
import type { HTMLButtonAttributes } from '../../react/view';
import { LoaderCircle } from 'lucide-react';
import { cn } from './utils';
import { buttonVariants } from './variants';

type Variant = 'primary' | 'outline' | 'ghost' | 'danger' | 'danger-outline';

type Size = 'xs' | 'sm' | 'md' | 'lg' | 'icon';

interface Props {
  /** When href is present it renders as <a> (navigation-style buttons), otherwise as <button>. */
  href?: string;
  variant?: Variant;
  size?: Size;
  type?: HTMLButtonAttributes['type'];
  disabled?: boolean;
  /**
   * Request in progress: the button is disabled and spins in place, keeping its text. That is the only in-progress signal;
   * the text is no longer swapped for "saving..."; results always go through toast (see ui/toast.ts).
   */
  loading?: boolean;
  class?: string;
  testId?: string;
  /** Icon-only buttons must have a label: it replaces visible text for screen readers. */
  label?: string;
  title?: string;
  /** Disclosure state, for a button that shows and hides another element. */
  ariaExpanded?: boolean;
  /** Id of the element that button shows and hides. */
  ariaControls?: string;
  onclick?: (event: React.MouseEvent) => void;
  children?: Snippet;
}
type ViewProps = Props;
const Button = View.component<ViewProps>(function Button(__input) {
  const href = View.prop(__input, 'href');
  const variant = View.prop(__input, 'variant', () => 'primary' as const);
  const size = View.prop(__input, 'size', () => 'md' as const);
  const type = View.prop(__input, 'type', () => 'button' as const);
  const disabled = View.prop(__input, 'disabled', () => false);
  const loading = View.prop(__input, 'loading', () => false);
  const klass = View.prop(__input, 'class', () => '' as const);
  const testId = View.prop(__input, 'testId');
  const label = View.prop(__input, 'label');
  const title = View.prop(__input, 'title');
  const ariaExpanded = View.prop(__input, 'ariaExpanded');
  const ariaControls = View.prop(__input, 'ariaControls');
  const onclick = View.prop(__input, 'onclick');
  const children = View.prop(__input, 'children');

  // Keep it opaque and switch the cursor to wait while in progress: it is "working on it", not "unavailable".
  const classes = View.computed(() =>
    cn(
      buttonVariants({ variant: variant.value, size: size.value }),
      klass.value,
      loading.value && 'relative disabled:cursor-wait disabled:opacity-100',
    ),
  );
  return () => (
    <>
      {href.value ? (
        <a
          href={href.value}
          data-testid={testId.value}
          aria-label={label.value}
          title={title.value}
          aria-expanded={ariaExpanded.value}
          aria-controls={ariaControls.value}
          onClick={onclick.value}
          className={classes.value}
        >
          {children.value?.()}
        </a>
      ) : (
        <button
          type={type.value}
          disabled={disabled.value || loading.value}
          aria-busy={loading.value || undefined}
          data-testid={testId.value}
          aria-label={label.value}
          title={title.value}
          aria-expanded={ariaExpanded.value}
          aria-controls={ariaControls.value}
          onClick={onclick.value}
          className={classes.value}
        >
          {loading.value ? (
            <>
              {' '}
              <span className="inline-flex items-center justify-center gap-1.5 opacity-0">{children.value?.()}</span>
              <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
                <LoaderCircle className="size-4 animate-spin" />
              </span>
            </>
          ) : (
            <>{children.value?.()}</>
          )}
        </button>
      )}
    </>
  );
});
export default Button;
