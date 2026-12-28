<script lang="ts">
  import { Coins, ShieldCheck } from '@lucide/svelte';
  import { authStore } from '../../auth';
  import { localeStore } from '../../i18n';

  let {
    role = 'student',
    displayName = '',
    balance = 0,
    showBalance = true,
    profileHref = '/profile',
    balanceHref = '/assets',
  }: {
    role?: 'student' | 'teacher' | 'admin';
    displayName?: string;
    balance?: number;
    showBalance?: boolean;
    profileHref?: string;
    balanceHref?: string;
  } = $props();

  const isZh = $derived($localeStore.startsWith('zh'));

  const name = $derived.by(() => {
    const raw = displayName.trim() || $authStore.user?.username?.trim() || '';
    if (raw) return raw;
    if (role === 'admin') return isZh ? '管理员' : 'Admin';
    if (role === 'teacher') return isZh ? '教师账号' : 'Teacher';
    return isZh ? '本地学习' : 'Local';
  });

  const initials = $derived.by(() => {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
    return name.slice(0, 2).toUpperCase();
  });

  const roleLabel = $derived.by(() => {
    if (role === 'admin') return isZh ? '管理员' : 'Admin';
    if (role === 'teacher') return isZh ? '教师' : 'Teacher';
    return isZh ? '学生' : 'Student';
  });

  const compactBalance = $derived.by(() => {
    if (balance >= 100_000) return `${(balance / 1000).toFixed(0)}k`;
    if (balance >= 10_000) return `${(balance / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return balance.toLocaleString();
  });
</script>

<div class="account-bar" aria-label={isZh ? '个人主页、权限与资产' : 'Profile, role and credits'}>
  <a
    class="profile-link"
    href={profileHref}
    title={isZh ? '打开个人主页' : 'Open profile'}
  >
    <span class="avatar-dot" class:teacher={role === 'teacher'} class:admin={role === 'admin'}>
      {initials}
    </span>
    <span class="user-name">{name}</span>
  </a>

  <div class="meta-right">
    <span
      class="role-badge"
      class:teacher={role === 'teacher'}
      class:admin={role === 'admin'}
      title={isZh ? `权限等级：${roleLabel}` : `Role: ${roleLabel}`}
    >
      <ShieldCheck size={12} />
      <span>{roleLabel}</span>
    </span>
    {#if showBalance}
      <a
        class="balance-chip"
        href={balanceHref}
        title={isZh ? `AT 余额：${balance.toLocaleString()}` : `AT balance: ${balance.toLocaleString()}`}
      >
        <Coins size={12} />
        <span>{compactBalance}</span>
      </a>
    {/if}
  </div>
</div>

<style>
  .account-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 8px 4px 2px;
    margin-top: 6px;
    border-top: 1px solid #e7e8eb;
    min-width: 0;
  }

  .profile-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
    padding: 4px 6px;
    border-radius: 9px;
    color: #202124;
    text-decoration: none;
  }

  .profile-link:hover {
    background: #eef0f3;
  }

  .avatar-dot {
    width: 26px;
    height: 26px;
    border-radius: 999px;
    display: grid;
    place-items: center;
    flex: none;
    background: #2563d9;
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.02em;
  }

  .avatar-dot.teacher {
    background: #0f766e;
  }

  .avatar-dot.admin {
    background: #334155;
  }

  .user-name {
    font-size: 13px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .meta-right {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }

  .role-badge,
  .balance-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 6px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    line-height: 1;
  }

  .role-badge {
    background: #eef4ff;
    color: #1d4ed8;
    border: 1px solid #d2e0fc;
  }

  .role-badge.teacher {
    background: #ecfdf5;
    color: #0f766e;
    border-color: #b7e6d6;
  }

  .role-badge.admin {
    background: #f1f5f9;
    color: #334155;
    border-color: #cbd5e1;
  }

  .balance-chip {
    background: #fffbeb;
    color: #b45309;
    border: 1px solid #fde68a;
    text-decoration: none;
  }

  .balance-chip:hover {
    background: #fef3c7;
  }
</style>
