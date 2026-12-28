import * as View from '../react/view';
import { Tooltip } from '../react/primitives';
import { t } from '../i18n';
import { cn } from './ui/utils';

/**
 * A deck's study progress as a bar: studied cards over studied plus remaining new cards.
 * The exact numbers ("10/100") live in a hover tooltip and in aria-valuetext, so every row keeps the same width
 * whatever the counts are. Touch devices get no hover, so a view that needs the numbers on a phone renders them itself.
 * The fill uses the foreground colour, matching the page's black, white and grey palette; a finished deck is a full bar.
 */
interface Props {
  studied: number;
  remaining: number;
  testId?: string;
  class?: string;
}
type ViewProps = Props;
const DeckProgressBar = View.component<ViewProps>(function DeckProgressBar(__input) {
  const studied = View.prop(__input, 'studied');
  const remaining = View.prop(__input, 'remaining');
  const testId = View.prop(__input, 'testId');
  const klass = View.prop(__input, 'class', () => '' as const);

  const total = View.computed(() => studied.value + remaining.value);
  const value = View.computed(() => t.value('deck_progress.value', { studied: studied.value, total: total.value }));
  return () => (
    <Tooltip.Provider delayDuration={150}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild={true}>
          {View.only(
            (({ props }) =>
              (() => {
                const { tabindex: _tabindex, type: _type, ...triggerProps } = props;
                return (
                  <div className={cn('-my-2 shrink-0 py-2', klass.value)} {...triggerProps}>
                    <div
                      role="progressbar"
                      data-testid={testId.value}
                      aria-label={t.value('deck_progress.label')}
                      aria-valuemin={0}
                      aria-valuemax={total.value}
                      aria-valuenow={studied.value}
                      aria-valuetext={value.value}
                      className="h-1.5 w-full overflow-hidden rounded-full bg-border"
                    >
                      <div
                        className="h-full rounded-full bg-foreground transition-[width] duration-300"
                        style={{ width: [total.value > 0 ? (studied.value / total.value) * 100 : 0, '%'].join('') }}
                      />
                    </div>
                  </div>
                );
              })())({ props: {} as { tabindex?: number; type?: string } }),
          )}
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            sideOffset={6}
            className="z-50 rounded-md bg-primary px-2 py-1 text-xs tabular-nums text-primary-foreground shadow-md data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
          >
            {value.value}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
});
export default DeckProgressBar;
