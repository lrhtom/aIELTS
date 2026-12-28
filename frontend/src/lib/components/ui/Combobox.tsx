import React from 'react';
import { cn } from './utils';
import type { SelectOption } from './options';
interface Props {
  value?: string;
  options: SelectOption[];
  /** Placeholder copy for the input when nothing is selected. */
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  testId?: string;
  id?: string;
  class?: string;
  onValueChange?: (value: string) => void;
}

export default function Combobox(props: Props & { bind_value?: (s: string) => void }) {
  const list = React.useId();
  const label = props.options.find((item) => item.value === props.value)?.label ?? '';
  const [query, edit] = React.useState<string | null>(null);
  const [active, highlight] = React.useState(0);
  const items = props.options.filter((o) => !query || o.label.toLowerCase().includes(query.toLowerCase()));
  function choose(item: SelectOption | undefined) {
    if (!item || item.disabled) return;
    props.bind_value?.(item.value);
    props.onValueChange?.(item.value);
    edit(null);
  }
  return (
    <div className="relative">
      <input
        role="combobox"
        aria-expanded={query !== null}
        aria-autocomplete="list"
        aria-controls={list}
        autoComplete="off"
        type="text"
        className={cn('w-full rounded-md border border-border bg-background px-3 py-2 text-sm', props.class)}
        id={props.id}
        data-testid={props.testId}
        aria-label={props.ariaLabel}
        placeholder={props.placeholder}
        disabled={props.disabled}
        value={query ?? label}
        onClick={() => {
          if (query === null) edit('');
        }}
        onChange={(event) => {
          edit(event.target.value);
          highlight(0);
        }}
        onBlur={() => edit(null)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') edit(null);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (query === null) edit('');
            highlight(Math.max(0, Math.min(items.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1))));
          }
          if (event.key === 'Enter' && query !== null) {
            event.preventDefault();
            choose(items[active]);
          }
        }}
      />
      {query !== null && (
        <div
          id={list}
          role="listbox"
          className="absolute max-h-64 w-full overflow-auto z-50 border border-border bg-popover text-popover-foreground shadow-lg rounded-lg"
        >
          {items.map((item, i) => (
            <button
              key={item.value}
              type="button"
              role="option"
              aria-selected={item.value === props.value}
              disabled={item.disabled}
              className={cn('p-2 w-full text-left text-sm hover:bg-muted', active === i && 'bg-muted')}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(item)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
