import * as View from '../../react/view';
import type { Snippet } from '../../react/view';
import { ChevronLeft } from 'lucide-react';
import { cn } from './utils';

/**
 * Page header: back link / title / one-line description / right-side actions, with the same structure and spacing site-wide.
 *
 * Only one primary button per page, placed in actions; other actions use outline or ghost.
 * The description is at most one line, and if it can be deleted it should be - the header is a signpost, not a manual.
 */
interface Props {
  title: string;
  description?: string;
  /** data-testid of the title (tests locate a page by its title). */
  testId?: string;
  back?: { href: string; label: string; testId?: string };
  class?: string;
  /** Extra content below the title and after the description (e.g. a row of stats). */
  meta?: Snippet;
  /** Custom title area (e.g. an inline-editable title and description); when given it replaces the default rendering of title and description. */
  heading?: Snippet;
  actions?: Snippet;
}
type ViewProps = Props;
const PageHeader = View.component<ViewProps>(function PageHeader(__input) {
  const title = View.prop(__input, 'title');
  const description = View.prop(__input, 'description');
  const testId = View.prop(__input, 'testId');
  const back = View.prop(__input, 'back');
  const klass = View.prop(__input, 'class', () => '' as const);
  const meta = View.prop(__input, 'meta');
  const heading = View.prop(__input, 'heading');
  const actions = View.prop(__input, 'actions');
  return () => (
    <header className={cn('mb-6 space-y-3', klass.value)}>
      {back.value ? (
        <a
          href={back.value.href}
          data-testid={back.value.testId}
          className="-ml-1 inline-flex items-center gap-0.5 rounded-md px-1 py-0.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft aria-hidden="true" className="size-4" /> {back.value.label}
        </a>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          {heading.value ? (
            <>{heading.value()}</>
          ) : (
            <>
              <h1 data-testid={testId.value} className="text-2xl font-semibold tracking-tight text-foreground">
                {title.value}
              </h1>
              {description.value ? <p className="mt-1 text-sm text-muted-foreground">{description.value}</p> : null}
            </>
          )}
          {meta.value ? <div className="mt-3">{meta.value()}</div> : null}
        </div>
        {actions.value ? <div className="flex flex-wrap items-center gap-2">{actions.value()}</div> : null}
      </div>
    </header>
  );
});
export default PageHeader;
