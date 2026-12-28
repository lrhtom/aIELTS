import * as View from '../../react/view';
import { LogOut } from 'lucide-react';
import { authStore, logout } from '../../auth';
import { accountPath } from '../../auth/portal';
import { entry } from '../../i18n/entry';
import { t } from '../../i18n';
import { toast } from '../ui/toast';
type ViewProps = { current: 'teacher' | 'admin' };
const PortalSwitcher = View.component<ViewProps>(function PortalSwitcher(__input) {
  const current = View.prop(__input, 'current');

  async function signOut() {
    try {
      await logout();
      window.location.replace(accountPath('/login', current.value));
    } catch {
      toast.error(t.value('error.unknown'));
    }
  }
  return () => (
    <button
      aria-label={entry.value.signOut}
      title={entry.value.signOut}
      disabled={authStore.value.loading}
      onClick={signOut}
      className="icon"
    >
      <LogOut />
    </button>
  );
});
export default PortalSwitcher;
