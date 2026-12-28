import * as View from '../../react/view';
import { t } from '../../i18n';
import Button from './Button';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * The pager below a table: right-aligned "page number / previous / next".
 * Several admin panel tables each had their own copy with different styling and disabled logic; this consolidates them into one place.
 */
interface Props {
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** Generates the three data-testids `<prefix>-pager`, `<prefix>-prev` and `<prefix>-next`. */
  testIdPrefix: string;
}
type ViewProps = Props;
const Pager = View.component<ViewProps>(function Pager(__input) {
  const page = View.prop(__input, 'page');
  const pages = View.prop(__input, 'pages');
  const onPage = View.prop(__input, 'onPage');
  const testIdPrefix = View.prop(__input, 'testIdPrefix');
  return () => (
    <div
      data-testid={[testIdPrefix.value, '-pager'].join('')}
      className="mt-3 flex items-center justify-end gap-2 text-[13px] text-muted-foreground"
    >
      <span className="tabular-nums">
        {page.value}
        {' / '}
        {pages.value}
      </span>
      <Button
        testId={[testIdPrefix.value, '-prev'].join('')}
        variant="outline"
        size="sm"
        disabled={page.value <= 1}
        onclick={() => onPage.value(page.value - 1)}
        children={() => (
          <>
            <ChevronLeft aria-hidden="true" className="size-4" />
            <span>{t.value('admin.common.prev')}</span>
          </>
        )}
      />
      <Button
        testId={[testIdPrefix.value, '-next'].join('')}
        variant="outline"
        size="sm"
        disabled={page.value >= pages.value}
        onclick={() => onPage.value(page.value + 1)}
        children={() => (
          <>
            <span>{t.value('admin.common.next')}</span>
            <ChevronRight aria-hidden="true" className="size-4" />
          </>
        )}
      />
    </div>
  );
});
export default Pager;
