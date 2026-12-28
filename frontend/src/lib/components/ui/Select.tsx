import React from 'react';
import { cn } from './utils';
import type { SelectOption } from './options';
interface Props {
  value?: string;
  options: SelectOption[];
  /** Copy shown in the trigger when nothing is selected. */
  placeholder?: string;
  disabled?: boolean;
  /**
   * Whether clicking the current item again clears the selection. The library's default is to clear, but on a single-select control "clear" only turns the value into
   * an empty string and leaves the trigger blank, while most callers treat it as required (deck, preset, language): that is a misclick,
   * not a selection. Call sites that require a value pass false explicitly.
   */
  allowDeselect?: boolean;
  /** Trigger size: sm for inside table rows, md for forms. */
  size?: 'sm' | 'md';
  ariaLabel?: string;
  testId?: string;
  id?: string;
  class?: string;
  onValueChange?: (value: string) => void;
}

import { Select as Picker } from 'radix-ui';
import { Check, ChevronDown } from 'lucide-react';
export default function Select(props: Props & { bind_value?: (s: string) => void }) {
  const [selected, set] = React.useState('');
  const value = props.value ?? selected;
  const current = props.options.find((option) => option.value === value);
  function choose(key: string) {
    const item = props.options.find((option) => 'item:' + option.value === key);
    if (!item || item.disabled) return;
    set(item.value);
    props.bind_value?.(item.value);
    props.onValueChange?.(item.value);
  }
  return (
    <Picker.Root value={current ? 'item:' + value : ''} onValueChange={choose} disabled={props.disabled}>
      <Picker.Trigger
        id={props.id}
        aria-label={props.ariaLabel}
        data-testid={props.testId}
        className={cn(
          'inline-flex items-center justify-between min-w-0 w-full rounded-md border border-input bg-background px-2 text-foreground',
          props.size === 'sm' ? 'h-7 text-xs' : 'h-9 text-sm',
          props.class,
        )}
      >
        <Picker.Value placeholder={props.placeholder}>{current?.label}</Picker.Value>
        <ChevronDown size={14} />
      </Picker.Trigger>
      <Picker.Portal>
        <Picker.Content
          position="popper"
          sideOffset={4}
          className="z-50 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg"
        >
          <Picker.Viewport className="p-1 max-h-64">
            {props.options.map((item) => (
              <Picker.Item
                key={item.value}
                value={'item:' + item.value}
                disabled={item.disabled}
                className="flex gap-2 items-center py-2 px-3 rounded-md text-sm outline-none data-[highlighted]:bg-muted data-[disabled]:opacity-50"
              >
                <Picker.ItemText>{item.label}</Picker.ItemText>
                <Picker.ItemIndicator>
                  <Check size={14} />
                </Picker.ItemIndicator>
              </Picker.Item>
            ))}
          </Picker.Viewport>
        </Picker.Content>
      </Picker.Portal>
    </Picker.Root>
  );
}
