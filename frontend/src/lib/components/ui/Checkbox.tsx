import * as View from '../../react/view';
import { Checkbox as BitsCheckbox } from '../../react/primitives';
import { Check } from 'lucide-react';
import { cn } from './utils';

/**
 * The site's only checkbox (interactive widgets use a mature component library).
 * The native <input type="checkbox"> has inconsistent system appearance across the light and dark themes, and its tri-state
 * (indeterminate) state requires hand-writing the property, so it is left to Radix UI.
 */
interface Props {
  checked?: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  /** Must be given a label when there is no visible text (screen reader name). */
  label?: string;
  /**
   * The id of the element that supplies the accessible name, used when the name comes from rendered content.
   * When set, `labelledBy` wins over `label` and `label` is not rendered.
   */
  labelledBy?: string;
  testId?: string;
  class?: string;
  onCheckedChange?: (checked: boolean) => void;
  /** Use to stop a click from bubbling to a clickable outer container (e.g. a whole card). */
  onclick?: (event: React.MouseEvent) => void;
}
type ViewProps = Props;
const Checkbox = View.component<ViewProps>(function Checkbox(__input) {
  const checked = View.prop(__input, 'checked', () => false);
  const indeterminate = View.prop(__input, 'indeterminate', () => false);
  const disabled = View.prop(__input, 'disabled', () => false);
  const label = View.prop(__input, 'label');
  const labelledBy = View.prop(__input, 'labelledBy');
  const testId = View.prop(__input, 'testId');
  const klass = View.prop(__input, 'class', () => '' as const);
  const onCheckedChange = View.prop(__input, 'onCheckedChange');
  const onclick = View.prop(__input, 'onclick');
  return () => (
    <BitsCheckbox.Root
      disabled={disabled.value}
      aria-label={labelledBy.value ? undefined : label.value}
      aria-labelledby={labelledBy.value}
      data-testid={testId.value}
      onCheckedChange={(next) => {
        checked.value = next === true;
        onCheckedChange.value?.(next === true);
      }}
      onKeyDown={(event) => {
        if (event.key === ' ') {
          event.preventDefault();
          if (!event.repeat) event.currentTarget.click();
        }
      }}
      onClick={onclick.value}
      className={cn(
        'flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border border-input bg-background transition-colors data-[state=checked]:border-brand data-[state=checked]:bg-brand data-[state=indeterminate]:border-brand data-[state=indeterminate]:bg-brand disabled:cursor-not-allowed disabled:opacity-50',
        klass.value,
      )}
      checked={indeterminate.value ? 'indeterminate' : checked.value}
    >
      {(({ checked: isChecked, indeterminate: isIndeterminate }) => (
        <>
          {isChecked ? (
            <Check strokeWidth={3} aria-hidden="true" className="size-3 text-white" />
          ) : (
            <>{isIndeterminate ? <span aria-hidden="true" className="h-0.5 w-2 rounded-full bg-white" /> : null}</>
          )}
        </>
      ))({ checked: checked.value && !indeterminate.value, indeterminate: indeterminate.value })}
    </BitsCheckbox.Root>
  );
});
export default Checkbox;
