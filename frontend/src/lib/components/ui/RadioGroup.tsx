import * as View from '../../react/view';
import { RadioGroup as BitsRadioGroup } from '../../react/primitives';
import { cn } from './utils';

export interface RadioOption {
  value: string;
  label: string;
  /**
   * HTML rendered instead of the plain label, because an option keeps its stored formatting. It must never receive raw
   * user text: the caller passes only a fragment that came from the server, and this is an HTML sink.
   */
  html?: string;
  disabled?: boolean;
}

/**
 * The site's only radio group (interactive widgets use a mature component library).
 *
 * The base is Radix UI's RadioGroup: arrow-key switching, roving tabindex, aria-radiogroup wiring
 * and the form semantics of the hidden input all come from the library; previously each radio group hand-wrote native radios + labels.
 */
interface Props {
  value?: string;
  options: RadioOption[];
  name?: string;
  disabled?: boolean;
  ariaLabel?: string;
  testId?: string;
  /** All options share one testid (the review page's options are exactly this shape). */
  itemTestId?: string;
  /** Use a prefix when options need to be distinguished: testid = prefix + option.value. */
  itemTestIdPrefix?: string;
  itemClass?: string;
  class?: string;
  onValueChange?: (value: string) => void;
}
type ViewProps = Props;
const RadioGroup = View.component<ViewProps>(function RadioGroup(__input) {
  const value = View.prop(__input, 'value', () => '' as const);
  const options = View.prop(__input, 'options');
  const name = View.prop(__input, 'name');
  const disabled = View.prop(__input, 'disabled', () => false);
  const ariaLabel = View.prop(__input, 'ariaLabel');
  const testId = View.prop(__input, 'testId');
  const itemTestId = View.prop(__input, 'itemTestId');
  const itemTestIdPrefix = View.prop(__input, 'itemTestIdPrefix');
  const itemClass = View.prop(__input, 'itemClass', () => '' as const);
  const klass = View.prop(__input, 'class', () => '' as const);
  const onValueChange = View.prop(__input, 'onValueChange');

  // Each item is named through the element that holds its content, not through the button's own text. Chromium's
  // name-from-content for a button drops a typeset formula's text alternative, so a formula-only option was announced
  // with no name at all; the span also gives plain-text options one stable naming target. The per-instance prefix keeps
  // two mounted groups from producing the same ids.
  const uid = View.nextId();
  return () => (
    <BitsRadioGroup.Root
      name={name.value}
      disabled={disabled.value}
      aria-label={ariaLabel.value}
      data-testid={testId.value}
      onValueChange={(__next) => {
        value.value = __next;
        ((next) => onValueChange.value?.(next))?.(__next);
      }}
      className={cn('space-y-2', klass.value)}
      value={value.value}
    >
      {View.items(options.value).map((option, index) => (
        <View.Fragment key={View.keyFor(option.value)}>
          {
            <BitsRadioGroup.Item
              value={option.value}
              disabled={option.disabled}
              aria-labelledby={`${uid}-label-${index}`}
              data-testid={itemTestIdPrefix.value ? `${itemTestIdPrefix.value}${option.value}` : itemTestId.value}
              className={cn(
                'flex cursor-pointer items-center gap-3 rounded-xl border border-zinc-300 px-4 py-2.5 text-sm text-zinc-700 transition-colors hover:border-zinc-400 data-[state=checked]:border-blue-500 data-[state=checked]:bg-blue-50 data-[state=checked]:font-medium data-[state=checked]:text-blue-700 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-zinc-500 dark:data-[state=checked]:border-blue-600 dark:data-[state=checked]:bg-blue-950/40 dark:data-[state=checked]:text-blue-300',
                itemClass.value,
              )}
            >
              <span id={`${uid}-label-${index}`}>
                {option.html ? <span dangerouslySetInnerHTML={{ __html: option.html }} /> : <>{option.label}</>}
              </span>
            </BitsRadioGroup.Item>
          }
        </View.Fragment>
      ))}
    </BitsRadioGroup.Root>
  );
});
export default RadioGroup;
