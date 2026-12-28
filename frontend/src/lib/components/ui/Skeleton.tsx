import * as View from '../../react/view';

/**
 * Loading placeholder (skeleton screen).
 *
 * Loading state uses a skeleton screen instead of blank space or "loading..." text. The copy stays in the DOM (`sr-only`):
 * screen readers still announce "loading", and tests assert on semantics rather than on a particular pixel block.
 *
 * Skeletons fade in only after 150ms (skeleton-reveal in app.css), so a fast request never makes one flash.
 *
 * This is the **only** implementation of the pulsing placeholder: writing another `skeleton-block` in a view means two styles that will drift.
 */
interface Props {
  testId: string;
  label: string;
  /** lines = a heading plus a few body rows (detail content); cards = repeated cards (list content). */
  variant?: 'lines' | 'cards';
  /** Number of body rows (lines) or cards (cards). */
  lines?: number;
  count?: number;
  /** Column count for the cards shape; 1 is a single column. */
  columns?: number;
}
type ViewProps = Props;
const Skeleton = View.component<ViewProps>(function Skeleton(__input) {
  const testId = View.prop(__input, 'testId');
  const label = View.prop(__input, 'label');
  const variant = View.prop(__input, 'variant', () => 'lines' as const);
  const lines = View.prop(__input, 'lines', () => 3);
  const count = View.prop(__input, 'count', () => 4);
  const columns = View.prop(__input, 'columns', () => 2);

  // Row widths decrease, so it reads like a paragraph rather than a few equal stripes.
  const widths = ['100%', '92%', '78%', '64%', '86%'];
  return () => (
    <>
      {variant.value === 'cards' ? (
        <div
          data-testid={testId.value}
          role="status"
          aria-live="polite"
          aria-busy="true"
          className={['skeleton-reveal grid gap-4 ', columns.value >= 2 ? 'grid-cols-1 sm:grid-cols-2' : ''].join('')}
        >
          <span className="sr-only">{label.value}</span>
          {View.items(Array.from({ length: count.value })).map((_, index) => (
            <View.Fragment key={View.keyFor(index)}>
              {
                <div className="p-5 rounded-xl border border-border space-y-3">
                  <div className="skeleton-block h-5 w-1/3 rounded" />
                  <div className="skeleton-block h-4 w-3/4 rounded" />
                  <div className="skeleton-block h-4 w-1/2 rounded" />
                </div>
              }
            </View.Fragment>
          ))}
        </div>
      ) : (
        <div
          data-testid={testId.value}
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="skeleton-reveal space-y-3 py-2"
        >
          <span className="sr-only">{label.value}</span>
          <div className="skeleton-block h-5 w-2/5 rounded-md" />
          {View.items(Array.from({ length: lines.value })).map((_, index) => (
            <View.Fragment key={View.keyFor(index)}>
              {
                <div
                  className="skeleton-block h-3.5 rounded-md"
                  style={{ ...View.style(['width: ', widths[index % widths.length]].join('')) }}
                />
              }
            </View.Fragment>
          ))}
        </div>
      )}
    </>
  );
});
export default Skeleton;
