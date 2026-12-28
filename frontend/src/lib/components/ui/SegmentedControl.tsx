import * as View from '../../react/view';
import { ToggleGroup } from '../../react/primitives';
import { cn } from './utils';

/**
 * Segmented switch: two or three mutually exclusive options (e.g. "file / link"). With few options it is more direct than a dropdown - all options are visible at a glance,
 * and one click completes the switch. The base is Radix UI's ToggleGroup (keyboard arrows and aria state are handled by the library).
 */
interface Option {
  value: string;
  label: string;
}

interface Props {
  value: string;
  options: Option[];
  onValueChange?: (value: string) => void;
  ariaLabel?: string;
  testId?: string;
  /** data-testid prefix for each segment: `<prefix><value>`. */
  itemTestIdPrefix?: string;
  class?: string;
}
type ViewProps = Props;
const SegmentedControl = View.component<ViewProps>(function SegmentedControl(__input) {
  const value = View.prop(__input, 'value');
  const options = View.prop(__input, 'options');
  const onValueChange = View.prop(__input, 'onValueChange');
  const ariaLabel = View.prop(__input, 'ariaLabel');
  const testId = View.prop(__input, 'testId');
  const itemTestIdPrefix = View.prop(__input, 'itemTestIdPrefix');
  const klass = View.prop(__input, 'class', () => '' as const);

  // In single mode clicking the selected item again clears the value; a segmented switch must always have one selected, so empty values are ignored.
  function handleChange(next: string) {
    if (next && next !== value.value) onValueChange.value?.(next);
  }
  return () => (
    <ToggleGroup.Root
      type="single"
      value={value.value}
      onValueChange={handleChange}
      aria-label={ariaLabel.value}
      data-testid={testId.value}
      className={cn('inline-flex h-8.5 items-center gap-0.5 rounded-md bg-muted p-0.5', klass.value)}
    >
      {View.items(options.value).map((option, __index) => (
        <View.Fragment key={View.keyFor(option.value)}>
          {
            <ToggleGroup.Item
              value={option.value}
              data-testid={itemTestIdPrefix.value ? `${itemTestIdPrefix.value}${option.value}` : undefined}
              className="inline-flex h-full items-center justify-center rounded-[5px] px-3 text-[13px] font-medium text-muted-foreground transition-all hover:text-foreground cursor-pointer data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm"
            >
              {option.label}
            </ToggleGroup.Item>
          }
        </View.Fragment>
      ))}
    </ToggleGroup.Root>
  );
});
export default SegmentedControl;
