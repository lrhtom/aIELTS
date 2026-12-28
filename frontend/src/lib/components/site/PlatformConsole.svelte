<script lang="ts">
  import { onMount } from 'svelte';
  import { apiClient, type AdminUsersResponse, type AdminHealth } from '../../api';
  import { authStore, timeZoneStore } from '../../auth';
  import { formatNumber, formatBytes, formatDateTime } from '../../format';
  import { localeStore } from '../../i18n';
  import { siteText as s } from '../../i18n/site';
  import { siteRequest } from '../../site/backend';
  import { links } from '../../site/navigation';
  import { extendedStorageKey, loadExtendedState, saveExtendedState } from '../../site/storage';
  import type { ExtendedSiteState, BannedIpEntry } from '../../site/types';
  import FeedbackRecords, { feedbackError, feedbackText as shared, size, type FeedbackData } from './FeedbackRecords.svelte';

  type Section = 'users' | 'ips' | 'feedback' | 'usage' | 'health' | 'routes';
  type Platform = FeedbackData & {
    instructors: string[];
    balances: Record<string, number>;
    bannedIps: BannedIpEntry[];
    stats: { users: number; classrooms: number; assignments: number; submissions: number;
      modelCalls: number; tokens: number; modelFailures: number; legacyCalls: number; pendingDeliveries: number };
    modelConfigured: boolean;
  };
  type Command =
    | { action: 'grant' | 'revoke' | 'enable' | 'disable' | 'resolve' | 'unban' | 'delete_feedback' | 'delete_survey'; id: string }
    | { action: 'ban'; ip: string; reason: string }
    | { action: 'credit'; id: string; reason: string; key: string; amount: number };

  let { section, owner }: { section: Section; owner: string | null } = $props();

  const zh = {
    "users": "注册用户",
    "name": "用户",
    "role": "角色",
    "status": "账号状态",
    "actions": "操作",
    "teacher": "教师",
    "student": "学生",
    "admin": "管理员",
    "active": "正常",
    "banned": "已停用",
    "ban": "停用",
    "enable": "启用",
    "unban": "解除封禁",
    "grant": "授予教师",
    "revoke": "撤销教师",
    "reason": "操作原因（必填）",
    "confirm": "确认执行",
    "pageFilter": "筛选本页",
    "ip": "IP 地址",
    "model": "模型配置",
    "configured": "已配置",
    "unavailable": "未配置",
    "classes": "班级",
    "tasks": "作业",
    "submissions": "提交次数",
    "database": "数据库",
    "schema": "数据库版本",
    "due": "待复习",
    "media": "媒体占用",
    "registered": "授课教师",
    "pending": "待处理反馈",
    "page": "页码",
    "search": "按用户名或邮箱搜索",
    "tools": "高级账号管理",
    "route": "站点路由",
    "health": "服务详情",
    "placeholder": "请填写 IP 地址",
    "ok": "正常",
    "error": "异常",
    "mediaLimit": "至少",
    "saving": "处理中…",
    "demoHealth": "访客演示不读取服务器健康数据。",
    "invalidIp": "请输入有效的 IPv4 或 IPv6 地址。",
    "reasonTooLong": "操作原因最多 500 字节。",
    "duplicate": "该地址已封禁。",
  };
  const en: typeof zh = {
    "users": "Users",
    "name": "User",
    "role": "Role",
    "status": "Status",
    "actions": "Actions",
    "teacher": "Teacher",
    "student": "Student",
    "admin": "Admin",
    "active": "Active",
    "banned": "Disabled",
    "ban": "Disable",
    "enable": "Enable",
    "unban": "Unban",
    "grant": "Grant teaching",
    "revoke": "Revoke teaching",
    "reason": "Reason (required)",
    "confirm": "Confirm",
    "pageFilter": "Filter this page",
    "ip": "IP address",
    "model": "Model configuration",
    "configured": "Configured",
    "unavailable": "Not configured",
    "classes": "Classrooms",
    "tasks": "Assignments",
    "submissions": "Submissions",
    "database": "Database",
    "schema": "Schema version",
    "due": "Due",
    "media": "Media storage",
    "registered": "Instructors",
    "pending": "Unresolved feedback",
    "page": "Page",
    "search": "Search by username or email",
    "tools": "Advanced user management",
    "route": "Routes",
    "health": "Service details",
    "placeholder": "Enter an IP address",
    "ok": "Healthy",
    "error": "Error",
    "mediaLimit": "At least",
    "saving": "Processing…",
    "demoHealth": "No server health data is loaded in the guest demo.",
    "invalidIp": "Enter a valid IPv4 or IPv6 address.",
    "reasonTooLong": "Reason limited to 500 bytes.",
    "duplicate": "This address is already banned.",
  };
  const labels = $derived($localeStore.startsWith('zh') ? zh : en);
  const authorized = $derived($authStore.initialized && !$authStore.loading && (owner
    ? $authStore.authenticated && $authStore.user?.id === owner && $authStore.user?.role === 'admin'
    : !$authStore.authenticated && !$authStore.user && !$authStore.error));
  const controller = new AbortController();
  const routes = Object.entries({ ...links, teacherPortal: '/teacher-portal/*', adminPortal: '/admin-portal/*' });

  let demo = $state<ExtendedSiteState>();
  let platform = $state<Platform>();
  let directory = $state<AdminUsersResponse>();
  let health = $state<AdminHealth>();
  let busy = $state(false);
  let notice = $state('');
  let error = $state('');
  let filter = $state('');
  let keyword = $state('');
  let query = $state('');
  let page = $state(1);
  let banIp = $state('');
  let reason = $state('');
  let credit = $state<{ id: string; name: string; key: string; reason: string; amount: number }>();

  const users = $derived.by(() => {
    if (!owner) return (demo?.adminUsers ?? []).map((user) => ({ ...user, self: false }))
      .filter((user) => user.username.toLowerCase().includes(query.toLowerCase()));
    return (directory?.users ?? []).map((user) => ({
      id: user.id, username: user.username, self: user.is_self,
      role: user.role === 'admin' ? 'admin' as const
        : platform?.instructors?.includes(user.id) ? 'teacher' as const : 'student' as const,
      banned: user.status === 'disabled', atBalance: platform?.balances?.[user.id] ?? 0,
    }));
  });
  const visibleUsers = $derived(users.filter((user) =>
    filter === 'banned' ? user.banned : !filter || user.role === filter));
  const stats = $derived.by(() => {
    if (owner) return platform?.stats;
    if (!demo) return;
    const tasks = demo.classrooms.flatMap((room) => room.assignments);
    return {
      users: demo.adminUsers.length, classrooms: demo.classrooms.length,
      assignments: tasks.length, submissions: tasks.reduce((sum, task) => sum + task.submissions.length, 0),
    };
  });
  const records = $derived(owner ? platform : demo);
  const pages = $derived(Math.max(1, directory?.pages ?? 1));

  function validIp(ip: string) {
    if (ip.includes(':')) {
      if (!/^[a-fA-F0-9:.]+$/.test(ip)) return false;
      try { return Boolean(new URL('http://[' + ip + ']/').hostname); }
      catch { return false; }
    }
    const octets = ip.split('.');
    return octets.length === 4 && octets.every((item) => /^(0|[1-9]\d{0,2})$/.test(item) && Number(item) < 256);
  }

  function applyDemo(action: Command) {
    if (!demo || owner || !authorized) return;
    const state = $state.snapshot(demo);
    if (action.action === 'ban') {
      if (state.bannedIps.some((row) => row.ip === action.ip)) {
        error = labels.duplicate;
        return;
      }
      state.bannedIps.unshift({ id: crypto.randomUUID(), ip: action.ip, reason: action.reason, createdAt: Date.now() });
    } else if (action.action === 'unban') {
      state.bannedIps = state.bannedIps.filter((row) => row.id !== action.id);
    } else if (action.action === 'delete_feedback') {
      state.feedbacks = state.feedbacks.filter(row => row.id !== action.id);
    } else if (action.action === 'delete_survey') {
      state.surveys = state.surveys.filter(row => row.id !== action.id);
    } else if (action.action === 'resolve') {
      const item = state.feedbacks.find((row) => row.id === action.id);
      if (item) item.status = 'resolved';
    } else {
      const user = state.adminUsers.find((row) => row.id === action.id);
      if (!user) return;
      if (action.action === 'credit') user.atBalance = Math.max(0, user.atBalance + action.amount);
      else if (action.action === 'grant' || action.action === 'revoke') user.role = action.action === 'grant' ? 'teacher' : 'student';
      else user.banned = action.action === 'disable';
    }
    if (!saveExtendedState(extendedStorageKey(), state)) {
      error = $shared.failedSave;
      return;
    }
    demo = state;
  }

  async function load(command?: Command, requestedPage = page, requestedQuery = query) {
    if (!authorized || busy) return;
    busy = true;
    error = notice = '';
    const signal = controller.signal;
    try {
      if (!owner) {
        if (command) applyDemo(command);
        else demo = loadExtendedState(extendedStorageKey(), () => error = $shared.failedSave);
      } else {
        let response: Platform | undefined;
        if (command) {
          if (command.action === 'enable' || command.action === 'disable') {
            await apiClient.setAdminUserStatus(command.id, command.action);
          } else if (command.action === 'grant' || command.action === 'revoke') {
            await siteRequest('classes', { action: command.action, memberId: command.id }, 'POST', signal);
          } else {
            response = await siteRequest<Platform>('platform', command, 'POST', signal);
          }
          if (!authorized || signal.aborted) return;
        }
        const [info, list, checks] = await Promise.all([
          response ?? siteRequest<Platform>('platform', undefined, 'GET', signal),
          section === 'users' ? apiClient.getAdminUsers({ page: requestedPage, q: requestedQuery }) : undefined,
          section === 'health' ? apiClient.getAdminHealth() : undefined,
        ]);
        if (!authorized || signal.aborted) return;
        platform = info;
        directory = list;
        health = checks;
      }
      if (error) return;
      query = requestedQuery;
      page = directory?.page ?? 1;
      if (command?.action === 'credit') credit = undefined;
      if (command?.action === 'ban') banIp = reason = '';
      if (command) notice = $s.saved;
    } catch (failure) {
      if (signal.aborted) return;
      const key = feedbackError(failure);
      if (key === 'denied') {
        platform = directory = health = credit = undefined;
      }
      error = $shared[key];
    } finally {
      busy = false;
    }
  }

  function ban() {
    const ip = banIp.trim();
    if (!validIp(ip)) { error = labels.invalidIp; return; }
    if (!reason.trim() || size(reason) > 500) { error = $shared.invalid; return; }
    void load({ action: 'ban', ip, reason: reason.trim() });
  }

  function adjust() {
    if (!credit || !credit.reason.trim() || size(credit.reason) > 500) return;
    if (!Number.isSafeInteger(credit.amount) || !credit.amount) return;
    ask($s.adjustAt, credit.name + ' · ' + credit.amount, {
      action: 'credit', id: credit.id, key: credit.key, reason: credit.reason.trim(), amount: credit.amount,
    });
  }

  function ask(label: string, target: string, command: Command) {
    if (window.confirm(label + ' · ' + target + '?')) void load(command);
  }

  onMount(() => {
    void load();
    return () => controller.abort();
  });
</script>

{#if !owner}<div class="site-alert info">{$shared.demo}</div>{/if}
<div class="site-row top">
  {#if section === 'users'}
    <form class="site-row" onsubmit={(event) => { event.preventDefault(); void load(undefined, 1, keyword.trim()); }}>
      <input type="search" aria-label={labels.search} placeholder={labels.search} bind:value={keyword} />
      <button class="site-btn sm" type="submit" disabled={busy}>{$s.search}</button>
      <select aria-label={labels.pageFilter} bind:value={filter}>
        <option value="">{labels.pageFilter} · {$shared.all}</option>
        {#each ['student','teacher','admin','banned'] as key}<option value={key}>{labels[key as keyof typeof labels]}</option>{/each}
      </select>
    </form>
  {/if}
  <button class="site-btn sm" disabled={busy} onclick={() => load()}>{busy ? $s.loading : $shared.refresh}</button>
</div>
{#if error}<div class="site-alert error" role="alert">{error}</div>{/if}
{#if notice}<div class="site-alert info" role="status">{notice}</div>{/if}

{#if records && stats && authorized}
  {#if section === 'users'}
    {#if credit}
      <form class="site-panel credit" onsubmit={(event) => { event.preventDefault(); adjust(); }}>
        <strong>{credit.name} · {$s.adjustAt}</strong>
        <label class="site-field"><span>{$s.adjustmentAmount}</span>
          <input type="number" step="1" required bind:value={credit.amount} disabled={busy} />
        </label>
        <label class="site-field"><span>{labels.reason} · {size(credit.reason)}/500 {$shared.byte}</span>
          <input required maxlength="500" bind:value={credit.reason} disabled={busy} />
        </label>
        <button type="submit" class="site-btn primary sm" disabled={busy || !credit.reason.trim() || size(credit.reason) > 500}>{labels.confirm}</button>
        <button type="button" class="site-btn sm" disabled={busy} onclick={() => credit = undefined}>{$s.cancel}</button>
      </form>
    {/if}
    <div class="site-table-wrap">
      <table class="site-table">
        <thead><tr><th>{labels.name}</th><th>{labels.role}</th><th>{labels.status}</th><th>AT</th><th>{labels.actions}</th></tr></thead>
        <tbody>
          {#each visibleUsers as user (user.id)}
            <tr>
              <td><strong>{user.username}</strong></td>
              <td><span class="site-pill blue">{labels[user.role]}</span></td>
              <td><span class="site-pill" class:red={user.banned} class:green={!user.banned}>{user.banned ? labels.banned : labels.active}</span></td>
              <td>{formatNumber(user.atBalance, $localeStore)}</td>
              <td>
                <div class="site-row">
                  {#if !user.self}
                    <button class="site-btn sm" disabled={busy}
                      onclick={() => ask(user.banned ? labels.enable : labels.ban, user.username,
                        { action: user.banned ? 'enable' : 'disable', id: user.id })}>
                      {user.banned ? labels.enable : labels.ban}
                    </button>
                  {/if}
                  {#if user.role !== 'admin'}
                    <button class="site-btn sm" disabled={busy}
                      onclick={() => ask(user.role === 'teacher' ? labels.revoke : labels.grant, user.username,
                        { action: user.role === 'teacher' ? 'revoke' : 'grant', id: user.id })}>
                      {user.role === 'teacher' ? labels.revoke : labels.grant}
                    </button>
                  {/if}
                  <button class="site-btn sm" disabled={busy || !!credit}
                    onclick={() => credit = { id: user.id, name: user.username, key: crypto.randomUUID(), reason: '', amount: 0 }}>
                    {$s.adjustAt}
                  </button>
                </div>
              </td>
            </tr>
          {:else}
            <tr><td colspan="5" class="site-empty">{$s.noData}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="site-row foot">
      <span class="site-note">{labels.users} · {directory?.total ?? users.length}</span>
      {#if pages > 1}
        <button class="site-btn sm" disabled={busy || page <= 1} onclick={() => load(undefined, page - 1)}>{$shared.previous}</button>
        <input class="number" aria-label={labels.page} type="number" value={page} min="1" max={pages} disabled={busy}
          onchange={(event) => { const n = event.currentTarget.valueAsNumber; if (Number.isInteger(n) && n >= 1 && n <= pages) void load(undefined, n); }} />
        <span>/ {pages}</span>
        <button class="site-btn sm" disabled={busy || page >= pages} onclick={() => load(undefined, page + 1)}>{$shared.next}</button>
      {/if}
      {#if owner}<a class="site-btn sm" href="/admin/users">{labels.tools}</a>{/if}
    </div>
  {:else if section === 'ips'}
    <form class="site-row ban" onsubmit={(event) => { event.preventDefault(); ban(); }}>
      <input aria-label={labels.ip} placeholder={labels.placeholder} required maxlength="45" bind:value={banIp} disabled={busy} />
      <input aria-label={labels.reason} placeholder={labels.reason} required maxlength="500" bind:value={reason} disabled={busy} />
      <button class="site-btn danger sm" type="submit" disabled={busy || !banIp.trim() || !reason.trim() || size(reason) > 500}>{$s.addBanIp}</button>
      {#if size(reason) > 500}<span class="site-note">{labels.reasonTooLong}</span>{/if}
    </form>
    <div class="site-list">
      {#each records.bannedIps ?? [] as entry (entry.id)}
        <div class="site-list-row">
          <div><strong>{entry.ip}</strong> · {entry.reason}
            <p class="site-note">{formatDateTime(new Date(entry.createdAt), $localeStore, $timeZoneStore)}</p>
          </div>
          <button class="site-btn sm" disabled={busy}
            onclick={() => ask(labels.unban, entry.ip, { action: 'unban', id: entry.id })}>{labels.unban}</button>
        </div>
      {:else}
        <div class="site-empty">{$s.noData}</div>
      {/each}
    </div>
  {:else if section === 'feedback'}
    <FeedbackRecords data={records} {busy} resolve={(id) => void load({ action: 'resolve', id })}
      remove={(action, id, title) => ask($s.delete, title, { action, id })} />
  {:else if section === 'usage'}
    {#if owner && platform}
      {@const zh = $localeStore.startsWith('zh')}
      <div class="site-stat-bar">
        <div class="site-stat"><span>{zh ? '出题、批改与对话调用' : 'Model calls'}</span><strong>{platform.stats.modelCalls}</strong></div>
        <div class="site-stat"><span>{zh ? '服务商报告的令牌数' : 'Reported tokens'}</span><strong>{platform.stats.tokens}</strong></div>
        <div class="site-stat"><span>{zh ? '调用失败' : 'Failed calls'}</span><strong>{platform.stats.modelFailures}</strong></div>
        <div class="site-stat"><span>{zh ? '旧版调用记录' : 'Legacy call records'}</span><strong>{platform.stats.legacyCalls}</strong></div>
        <div class="site-stat"><span>{zh ? '待投递班级事件' : 'Pending classroom events'}</span><strong>{platform.stats.pendingDeliveries}</strong></div>
      </div>
    {/if}
    <div class="site-stat-bar">
      <div class="site-stat"><span>{labels.users}</span><strong>{stats.users}</strong></div>
      <div class="site-stat"><span>{labels.classes}</span><strong>{stats.classrooms}</strong></div>
      <div class="site-stat"><span>{labels.tasks}</span><strong>{stats.assignments}</strong></div>
      <div class="site-stat"><span>{labels.submissions}</span><strong>{stats.submissions}</strong></div>
    </div>
    <div class="site-stat-bar">
      <div class="site-stat"><span>{labels.registered}</span><strong>{owner ? platform?.instructors?.length ?? 0 : users.filter((user) => user.role === 'teacher').length}</strong></div>
      <div class="site-stat"><span>{labels.pending}</span><strong>{records.feedbacks?.filter((record) => record.status !== 'resolved').length ?? 0}</strong></div>
      <div class="site-stat"><span>{$s.surveyTab}</span><strong>{records.surveys?.length ?? 0}</strong></div>
      <div class="site-stat"><span>{$s.addBanIp}</span><strong>{records.bannedIps?.length ?? 0}</strong></div>
    </div>
  {:else if section === 'routes'}
    <h2>{labels.route} · {routes.length}</h2>
    <div class="site-table-wrap">
      <table class="site-table"><tbody>
        {#each routes as [key, path]}<tr><td><code>{key}</code></td><td><code>{path}</code></td></tr>{/each}
      </tbody></table>
    </div>
  {:else if owner && health && platform}
    <div class="site-stat-bar">
      <div class="site-stat"><span>{labels.database}</span><strong>{labels[health.database]}</strong></div>
      <div class="site-stat"><span>{labels.schema}</span><strong>{health.schema_version ?? '—'}</strong></div>
      <div class="site-stat"><span>{labels.media}</span><strong>{health.media_truncated ? labels.mediaLimit : ''} {formatBytes(health.media_bytes, $localeStore)}</strong></div>
      <div class="site-stat"><span>{labels.due}</span><strong>{health.due ?? '—'}</strong></div>
      <div class="site-stat"><span>{labels.model}</span><strong>{platform.modelConfigured ? labels.configured : labels.unavailable}</strong></div>
    </div>
    <a class="site-btn sm" href="/admin/health">{labels.health}</a>
  {:else if !owner}
    <p class="site-note">{labels.demoHealth}</p>
  {/if}
{/if}

<style>
  .top, .ban { margin: 0 0 16px; justify-content: space-between; }
  .foot { margin: 15px 0; font-size: 13px; }
  .credit { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; margin: 0 0 16px; }
  .credit label, .ban input { flex: 1 1 180px; }
  input, select { border: 1px solid #d9dce2; border-radius: 8px; padding: 8px 10px; font-size: 13.5px; background: #fff; max-width: 100%; }
  .number { width: 74px; }
  h2 { font-size: 17px; font-weight: 650; margin-bottom: 12px; }
  .site-list-row { overflow-wrap: anywhere; }
</style>
