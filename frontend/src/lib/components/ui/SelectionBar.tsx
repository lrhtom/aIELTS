import * as View from '../../react/view';
import type { Snippet } from '../../react/view';
import { X } from 'lucide-react';
import { t } from '../../i18n';

/**
 * A batch action bar that floats at the bottom of the viewport after list items are selected.
 *
 * Fixed position, out of the document flow: previously the batch buttons sat in a toolbar above the list, and selecting anything made the toolbar taller,
 * pushing the whole page below it downward. On desktop it corrects its horizontal position by the sidebar width (--app-sidebar-w set by AppShell)
 * so the bar centers on the content area rather than the whole window.
 */
interface Props {
  count: number;
  onClear: () => void;
  testId?: string;
  /** Buttons inside the bar; use SelectionBar's own dark-styled button (see selectionBarButton). */
  children: Snippet;
}
type ViewProps = Props;
const SelectionBar = View.component<ViewProps>(function SelectionBar(__input) {
  const count = View.prop(__input, 'count');
  const onClear = View.prop(__input, 'onClear');
  const testId = View.prop(__input, 'testId');
  const children = View.prop(__input, 'children');
  return () => (
    <>
      {count.value > 0 ? (
        <div
          role="toolbar"
          aria-label={t.value('selection.toolbar')}
          data-testid={testId.value}
          className="fixed bottom-6 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 rounded-xl bg-primary p-1.5 text-primary-foreground shadow-2xl shadow-black/25 duration-200 animate-in fade-in-0 slide-in-from-bottom-4 md:left-[calc(50%+var(--app-sidebar-w,0px)/2)]"
        >
          <span className="whitespace-nowrap px-2.5 text-[13px] tabular-nums">
            {t.value('selection.count', { count: count.value })}
          </span>
          <span aria-hidden="true" className="h-5 w-px bg-primary-foreground/20" />
          <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto">{children.value()}</div>
          <span aria-hidden="true" className="h-5 w-px bg-primary-foreground/20" />
          <button
            type="button"
            onClick={onClear.value}
            aria-label={t.value('selection.clear')}
            title={t.value('selection.clear')}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-primary-foreground/60 transition-colors hover:bg-primary-foreground/10 hover:text-primary-foreground cursor-pointer"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      ) : null}
    </>
  );
});
export default SelectionBar;
