import * as View from '../../react/view';
import { routeStore } from '../../router';

/**
 * Page-level link tab bar: each tab is a link to a separate page (admin panel, personal settings).
 * Uses the same underline style as the in-page tabs on the deck detail page; laid out in one row, horizontally scrollable on narrow screens.
 * Highlighted when the current page or a descendant path matches.
 */
interface Item {
  href: string;
  label: string;
  testId?: string;
}

interface Props {
  items: Item[];
  ariaLabel: string;
  testId?: string;
  /** A link highlighted only when the address matches exactly (used when it is also the path prefix of other tabs). */
  exact?: string[];
}
type ViewProps = Props;
const TabNav = View.component<ViewProps>(function TabNav(__input) {
  const items = View.prop(__input, 'items');
  const ariaLabel = View.prop(__input, 'ariaLabel');
  const testId = View.prop(__input, 'testId');
  const exact = View.prop(__input, 'exact', () => []);

  function isActive(href: string, current: string): boolean {
    if (current === href) return true;
    return !exact.value.includes(href) && current.startsWith(href + '/');
  }
  return () => (
    <nav data-testid={testId.value} aria-label={ariaLabel.value} className="mb-6 border-b border-border">
      <ul className="-mb-px flex gap-6 overflow-x-auto overflow-y-hidden">
        {View.items(items.value).map((item, __index) => (
          <View.Fragment key={View.keyFor(item.href)}>
            {(() => {
              const active = isActive(item.href, routeStore.value.path);
              return (
                <li className="shrink-0">
                  <a
                    href={item.href}
                    data-testid={item.testId}
                    aria-current={active ? 'page' : undefined}
                    className={[
                      'block whitespace-nowrap border-b-2 py-2.5 text-sm transition-colors ',
                      active
                        ? 'border-foreground font-medium text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground',
                    ].join('')}
                  >
                    {item.label}
                  </a>
                </li>
              );
            })()}
          </View.Fragment>
        ))}
      </ul>
    </nav>
  );
});
export default TabNav;
