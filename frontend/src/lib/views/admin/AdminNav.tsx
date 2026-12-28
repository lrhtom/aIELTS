import * as View from '../../react/view';
import { t } from '../../i18n';
import TabNav from '../../components/ui/TabNav';
type ViewProps = {};
const AdminNav = View.component<ViewProps>(function AdminNav(__input) {
  // The admin panel's own navigation. Every subpage is implemented, so each item is a usable link.
  const items = [
    { href: '/admin/users', key: 'admin.nav.users' },
    { href: '/admin/registration', key: 'admin.nav.registration' },
    { href: '/admin/oidc', key: 'admin.nav.oidc' },
    { href: '/admin/smtp', key: 'admin.nav.smtp' },
    { href: '/admin/settings', key: 'admin.nav.settings' },
    { href: '/admin/jobs', key: 'admin.nav.jobs' },
    { href: '/admin/audit', key: 'admin.nav.audit' },
    { href: '/admin/health', key: 'admin.nav.health' },
    { href: '/admin/api-keys', key: 'admin.nav.api_keys' },
    { href: '/admin/i18n', key: 'admin.nav.i18n' },
  ];
  return () => (
    <>
      {' '}
      <TabNav
        testId="admin-nav"
        ariaLabel={t.value('admin.nav.heading')}
        items={items.map((item) => ({ href: item.href, label: t.value(item.key), testId: `admin-nav-${item.key}` }))}
      />
    </>
  );
});
export default AdminNav;
