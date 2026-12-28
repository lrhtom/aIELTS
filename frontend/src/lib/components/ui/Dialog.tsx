import * as View from '../../react/view';
import type { Snippet } from '../../react/view';
import { Dialog as BitsDialog } from '../../react/primitives';
import { cn } from './utils';

/**
 * The site's only modal dialog (interactive widgets use a mature component library).
 *
 * Previously 4 hand-written modals (create deck, delete deck, delete preset, export) each hand-rolled the overlay, ESC, focus and
 * click-outside-to-close, with behavior and styling never fully consistent. After switching the base to Radix UI's Dialog,
 * the focus trap, ESC/overlay closing, scroll locking and aria wiring are all handled by the library.
 */
interface Props {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  description?: string;
  /** Given separately from title: screen readers should read the heading first, then the description. */
  testId?: string;
  size?: 'sm' | 'md' | 'lg';
  class?: string;
  children: Snippet;
}
type ViewProps = Props;
const Dialog = View.component<ViewProps>(function Dialog(__input) {
  const open = View.prop(__input, 'open', () => false);
  const onOpenChange = View.prop(__input, 'onOpenChange');
  const title = View.prop(__input, 'title');
  const description = View.prop(__input, 'description');
  const testId = View.prop(__input, 'testId');
  const size = View.prop(__input, 'size', () => 'md' as const);
  const klass = View.prop(__input, 'class', () => '' as const);
  const children = View.prop(__input, 'children');

  const width = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-lg' } as const;
  return () => (
    <BitsDialog.Root
      onOpenChange={(__next) => {
        open.value = __next;
        onOpenChange.value?.(__next);
      }}
      open={open.value}
    >
      <BitsDialog.Portal>
        <BitsDialog.Overlay className="fixed inset-0 z-50 bg-overlay backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <BitsDialog.Content
          data-testid={testId.value}
          className={cn(
            'fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-popover p-6 text-foreground shadow-2xl shadow-black/10',
            // Enter/exit: fade in + a slight zoom, short enough not to slow the action but enough for the dialog to "appear" rather than "flash".
            'duration-150 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
            width[size.value],
            klass.value,
          )}
        >
          <BitsDialog.Title className="text-base font-semibold text-foreground">{title.value}</BitsDialog.Title>
          {description.value ? (
            <BitsDialog.Description className="mt-1 text-sm text-muted-foreground">
              {description.value}
            </BitsDialog.Description>
          ) : null}
          <div className="mt-4">{children.value()}</div>
        </BitsDialog.Content>
      </BitsDialog.Portal>
    </BitsDialog.Root>
  );
});
export default Dialog;
