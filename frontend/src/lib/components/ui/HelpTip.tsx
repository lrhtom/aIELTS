import * as View from '../../react/view';
import { Popover } from '../../react/primitives';
import { CircleHelp } from 'lucide-react';
import { t } from '../../i18n';
import { cn } from './utils';

/**
 * The "what does this mean?" help next to a metric: a small question-mark button that opens a popover with a sentence or two on how it is counted.
 *
 * Uses Radix UI Popover instead of Tooltip: there is no hover on phones, and a hover-only tip cannot be opened on touch at all;
 * Popover opens on tap and closes on outside click or Esc, and the trigger is a native button, so Enter/Space works naturally.
 * Pointer devices additionally get hover-to-open (the library ignores hover on touch events), so on desktop a glance is enough to see the explanation.
 */
interface Props {
  /** The localized explanation body. */
  text: string;
  /** The name of the metric being explained (localized); spliced into the button's aria-label so screen readers know which item is being asked about. */
  label: string;
  testId?: string;
  class?: string;
}
type ViewProps = Props;
const HelpTip = View.component<ViewProps>(function HelpTip(__input) {
  const text = View.prop(__input, 'text');
  const label = View.prop(__input, 'label');
  const testId = View.prop(__input, 'testId');
  const klass = View.prop(__input, 'class', () => '' as const);

  const open = View.state(false);
  return () => (
    <Popover.Root
      open={open.value}
      onOpenChange={(__next) => {
        open.value = __next;
      }}
    >
      <Popover.Trigger
        type="button"
        data-testid={testId.value}
        aria-label={t.value('help.trigger', { label: label.value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            open.value = !open.value;
          }
        }}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') open.value = true;
        }}
        onPointerLeave={() => {
          open.value = false;
        }}
        className={cn(
          // Visually just a 14px icon, but the button itself is 24px so fingers can hit it; a negative margin cancels the extra height so it does not stretch the row.
          'inline-flex size-6 -my-1 shrink-0 cursor-pointer items-center justify-center rounded-full align-middle text-muted-foreground/70 transition-colors hover:text-foreground data-[state=open]:text-foreground',
          klass.value,
        )}
      >
        <CircleHelp aria-hidden="true" className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={label.value}
          sideOffset={4}
          collisionPadding={16}
          className="z-50 w-max max-w-[min(20rem,calc(100vw-2rem))] rounded-lg border border-border bg-popover px-3 py-2 text-left text-xs leading-relaxed font-normal text-foreground shadow-lg shadow-black/5 outline-hidden data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95"
        >
          {' '}
          <p data-testid={testId.value ? `${testId.value}-text` : undefined} className="whitespace-pre-line">
            {text.value}
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
});
export default HelpTip;
