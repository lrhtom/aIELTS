import * as View from '../react/view';
import { tick } from '../react/view';
import { Pencil } from 'lucide-react';
import { cn } from './ui/utils';

/**
 * Inline editing: normally shows text; clicking the text or the pencil icon next to it turns it into an input.
 * Enter or blur saves, Esc cancels. The edited values hold no line break (the server rejects control characters in a
 * deck name and description), so multiline mode only wraps long text: Enter still saves, and a pasted line break
 * becomes a space.
 *
 * onSave returning false means the save failed (the caller is responsible for reporting why); the component stays in edit mode and the input is not lost.
 * When not editable (e.g. not the owner) it renders only the text, with no clickable area.
 */
interface Props {
  value: string;
  onSave: (next: string) => Promise<boolean>;
  editable?: boolean;
  multiline?: boolean;
  /** Placeholder text shown when the value is empty (only when editable, hinting that something can be added). */
  placeholder?: string;
  /** Accessible name for the input and the edit button. */
  label: string;
  maxlength?: number;
  /** Style of the display-state text; the edit-state input keeps the same font size and weight so nothing jumps when switching. */
  class?: string;
  testId?: string;
}
type ViewProps = Props;
const InlineEdit = View.component<ViewProps>(function InlineEdit(__input) {
  const value = View.prop(__input, 'value');
  const onSave = View.prop(__input, 'onSave');
  const editable = View.prop(__input, 'editable', () => true);
  const multiline = View.prop(__input, 'multiline', () => false);
  const placeholder = View.prop(__input, 'placeholder', () => '' as const);
  const label = View.prop(__input, 'label');
  const maxlength = View.prop(__input, 'maxlength');
  const klass = View.prop(__input, 'class', () => '' as const);
  const testId = View.prop(__input, 'testId');

  const editing = View.state(false);
  const draft = View.state('');
  const saving = View.state(false);
  const field = View.state<HTMLInputElement | HTMLTextAreaElement | null>(null);

  async function start(): Promise<void> {
    if (!editable.value || editing.value) return;
    draft.value = value.value;
    editing.value = true;
    await tick();
    field.value?.focus();
    field.value?.select();
  }

  async function commit(): Promise<void> {
    if (saving.value) return;
    if (multiline.value) draft.value = draft.value.replace(/\s*[\r\n]+\s*/g, ' ');
    if (draft.value === value.value) {
      editing.value = false;
      return;
    }
    saving.value = true;
    const ok = await onSave.value(draft.value);
    saving.value = false;
    if (ok) editing.value = false;
    else field.value?.focus();
  }

  function cancel(): void {
    draft.value = value.value;
    editing.value = false;
  }

  function onKeydown(event: React.KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      // isComposing: Enter while an IME is composing must not be treated as a save.
      event.preventDefault();
      void commit();
    }
  }

  // The input and the display text share font size/weight/line height; only minimal padding and border are added, so the visual position barely moves when switching.
  const fieldClass = View.computed(() =>
    cn(
      '-mx-1.5 -my-0.5 w-[calc(100%+0.75rem)] rounded-md border border-ring bg-background px-1.5 py-0.5 outline-none ring-3 ring-ring/15',
      klass.value,
    ),
  );
  return () => (
    <>
      {editing.value ? (
        <>
          {multiline.value ? (
            <textarea
              rows={2}
              maxLength={maxlength.value}
              aria-label={label.value}
              disabled={saving.value}
              data-testid={testId.value ? `${testId.value}-input` : undefined}
              onKeyDown={onKeydown}
              onBlur={commit}
              className={cn(fieldClass.value, 'block resize-none [field-sizing:content]')}
              ref={View.refFor(__input, 'field', (__node) => {
                field.value = __node;
              })}
              value={draft.value ?? ''}
              onInput={(__event) => {
                draft.value = View.inputValue(__event.currentTarget, draft.value);
              }}
            />
          ) : (
            <input
              maxLength={maxlength.value}
              aria-label={label.value}
              disabled={saving.value}
              data-testid={testId.value ? `${testId.value}-input` : undefined}
              onKeyDown={onKeydown}
              onBlur={commit}
              className={cn(fieldClass.value, 'block')}
              ref={View.refFor(__input, 'field', (__node) => {
                field.value = __node;
              })}
              value={draft.value ?? ''}
              onInput={(__event) => {
                draft.value = View.inputValue(__event.currentTarget, draft.value);
              }}
            />
          )}
        </>
      ) : (
        <>
          {editable.value ? (
            <span className="group/inline flex min-w-0 items-start gap-1.5">
              {' '}
              <span
                onClick={start}
                role="presentation"
                data-testid={testId.value}
                className={cn(
                  'min-w-0 cursor-text break-words rounded-sm',
                  !value.value && 'text-muted-foreground/70',
                  klass.value,
                )}
              >
                {value.value || placeholder.value}
              </span>
              <button
                type="button"
                onClick={start}
                aria-label={label.value}
                title={label.value}
                data-testid={testId.value ? `${testId.value}-edit` : undefined}
                className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover/inline:opacity-100 max-md:opacity-100 cursor-pointer"
              >
                <Pencil aria-hidden="true" className="size-3.5" />
              </button>
            </span>
          ) : (
            <>
              {value.value ? (
                <span data-testid={testId.value} className={klass.value}>
                  {value.value}
                </span>
              ) : null}
            </>
          )}
        </>
      )}
    </>
  );
});
export default InlineEdit;
