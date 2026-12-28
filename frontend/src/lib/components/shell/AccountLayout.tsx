import * as View from '../../react/view';
import './AccountLayout.css';
import type { Snippet } from '../../react/view';
import LanguageSwitcher from '../LanguageSwitcher';
import { entry } from '../../i18n/entry';
type ViewProps = { children: Snippet };
const AccountLayout = View.component<ViewProps>(function AccountLayout(__input) {
  const children = View.prop(__input, 'children');
  return () => (
    <div className={View.classes('entry', 'view-accountlayout')}>
      <header className="view-accountlayout">
        <a href="/" aria-label={entry.value.home} className={View.classes('wordmark', 'view-accountlayout')}>
          <svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true" className="view-accountlayout">
            <rect width="36" height="36" rx="10" fill="#215edd" className="view-accountlayout" />
            <path d="M7 26 17 8h3l9 18h-5l-6-12-6 12z" fill="white" className="view-accountlayout" />
            <path d="M15 26l3-6 3 6z" fill="#acd6ff" className="view-accountlayout" />
          </svg>
          {'aIELTS '}
        </a>
        <LanguageSwitcher />
      </header>
      <main className="view-accountlayout">{children.value()}</main>
    </div>
  );
});
export default AccountLayout;
