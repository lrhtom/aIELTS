import { profileImage } from '../site/ProfileControls';
import * as View from '../../react/view';
import './SidebarAccountBar.css';
import { Coins, ShieldCheck } from 'lucide-react';
import { authStore } from '../../auth';
import { localeStore } from '../../i18n';
type ViewProps = {
  role?: 'student' | 'teacher' | 'admin';
  displayName?: string;
  avatar?: string;
  balance?: number;
  showBalance?: boolean;
  profileHref?: string;
  balanceHref?: string;
};
const SidebarAccountBar = View.component<ViewProps>(function SidebarAccountBar(__input) {
  const role = View.prop(__input, 'role', () => 'student' as const);
  const avatar = View.prop(__input,'avatar');
  const displayName = View.prop(__input, 'displayName', () => '' as const);
  const balance = View.prop(__input, 'balance', () => 0);
  const showBalance = View.prop(__input, 'showBalance', () => true);
  const profileHref = View.prop(__input, 'profileHref', () => '/profile' as const);
  const balanceHref = View.prop(__input, 'balanceHref', () => '/assets' as const);

  const isZh = View.computed(() => localeStore.value.startsWith('zh'));

  const name = View.computed(() => {
    const raw = displayName.value.trim() || authStore.value.user?.username?.trim() || '';
    if (raw) return raw;
    if (role.value === 'admin') return isZh.value ? '管理员' : 'Admin';
    if (role.value === 'teacher') return isZh.value ? '教师账号' : 'Teacher';
    return isZh.value ? '本地学习' : 'Local';
  });

  const initials = View.computed(() => {
    const parts = name.value.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
    return name.value.slice(0, 2).toUpperCase();
  });

  const roleLabel = View.computed(() => {
    if (role.value === 'admin') return isZh.value ? '管理员' : 'Admin';
    if (role.value === 'teacher') return isZh.value ? '教师' : 'Teacher';
    return isZh.value ? '学生' : 'Student';
  });

  const compactBalance = View.computed(() => {
    if (balance.value >= 100_000) return `${(balance.value / 1000).toFixed(0)}k`;
    if (balance.value >= 10_000) return `${(balance.value / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return balance.value.toLocaleString();
  });
  return () => (
    <div
      aria-label={isZh.value ? '个人主页、权限与资产' : 'Profile, role and credits'}
      className={View.classes('account-bar', 'view-sidebaraccountbar')}
    >
      <a
        href={profileHref.value}
        title={isZh.value ? '打开个人主页' : 'Open profile'}
        className={View.classes('profile-link', 'view-sidebaraccountbar')}
      >
        <span
          className={View.classes(
            'avatar-dot',
            role.value === 'teacher' && 'teacher',
            role.value === 'admin' && 'admin',
            'view-sidebaraccountbar',
          )}
        >
          {profileImage(avatar.value) ? <img alt="" src={profileImage(avatar.value)} style={{width:'100%',height:'100%',objectFit:'cover',borderRadius:'inherit'}}/> : initials.value}
        </span>
        <span className={View.classes('user-name', 'view-sidebaraccountbar')}>{name.value}</span>
      </a>
      <div className={View.classes('meta-right', 'view-sidebaraccountbar')}>
        <span
          title={isZh.value ? `权限等级：${roleLabel.value}` : `Role: ${roleLabel.value}`}
          className={View.classes(
            'role-badge',
            role.value === 'teacher' && 'teacher',
            role.value === 'admin' && 'admin',
            'view-sidebaraccountbar',
          )}
        >
          <ShieldCheck size={12} />
          <span className="view-sidebaraccountbar">{roleLabel.value}</span>
        </span>
        {showBalance.value ? (
          <a
            href={balanceHref.value}
            title={
              isZh.value
                ? `AT 余额：${balance.value.toLocaleString()}`
                : `AT balance: ${balance.value.toLocaleString()}`
            }
            className={View.classes('balance-chip', 'view-sidebaraccountbar')}
          >
            <Coins size={12} />
            <span className="view-sidebaraccountbar">{compactBalance.value}</span>
          </a>
        ) : null}
      </div>
    </div>
  );
});
export default SidebarAccountBar;
