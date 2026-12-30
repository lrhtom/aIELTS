import * as View from '../../react/view';
import './PlatformConsole.css';
import PlatformInspection from './PlatformInspection';
import { platformText as t } from '../../i18n/platform';
import { onMount } from '../../react/view';
import { apiClient, type AdminUsersResponse, type AdminHealth } from '../../api';
import { authStore, timeZoneStore } from '../../auth';
import { formatNumber, formatBytes, formatDateTime } from '../../format';
import { localeStore } from '../../i18n';
import { siteText as s } from '../../i18n/site';
import { siteRequest } from '../../site/backend';
import { links } from '../../site/navigation';
import { extendedStorageKey, loadExtendedState, saveExtendedState } from '../../site/storage';
import type { ExtendedSiteState, BannedIpEntry } from '../../site/types';
import FeedbackRecords, { feedbackError, feedbackText as shared, size, type FeedbackData } from './FeedbackRecords';

type Section = 'users' | 'ips' | 'feedback' | 'usage' | 'health' | 'routes';

type Platform = FeedbackData & {
  instructors: string[];
  balances: Record<string, number>;
  bannedIps: BannedIpEntry[];
  stats: {
    users: number;
    classrooms: number;
    assignments: number;
    submissions: number;
    modelCalls: number;
    tokens: number;
    modelFailures: number;
    legacyCalls: number;
    pendingDeliveries: number;
  };
  modelConfigured: boolean;
};

type Command =
  | {
      action:
        | 'grant'
        | 'revoke'
        | 'enable'
        | 'disable'
        | 'resolve'
        | 'review'
        | 'reopen'
        | 'unban'
        | 'delete_feedback'
        | 'delete_survey';
      id: string;
    }
  | { action: 'ban'; ip: string; reason: string }
  | {
      action: 'credit';
      id: string;
      reason: string;
      key: string;
      amount: number;
    };
type ViewProps = { section: Section; owner: string | null };
const PlatformConsole = View.component<ViewProps>(function PlatformConsole(__input) {
  const section = View.prop(__input, 'section');
  const owner = View.prop(__input, 'owner');

  const zh = {
    users: '注册用户',
    name: '用户',
    role: '角色',
    status: '账号状态',
    actions: '操作',
    teacher: '教师',
    student: '学生',
    admin: '管理员',
    active: '正常',
    banned: '已停用',
    ban: '停用',
    enable: '启用',
    unban: '解除封禁',
    grant: '授予教师',
    revoke: '撤销教师',
    reason: '操作原因（必填）',
    confirm: '确认执行',
    pageFilter: '筛选本页',
    ip: 'IP 地址',
    model: '模型配置',
    configured: '已配置',
    unavailable: '未配置',
    classes: '班级',
    tasks: '作业',
    submissions: '提交次数',
    database: '数据库',
    schema: '数据库版本',
    due: '待复习',
    media: '媒体占用',
    registered: '授课教师',
    pending: '待处理反馈',
    page: '页码',
    search: '按用户名或邮箱搜索',
    tools: '高级账号管理',
    route: '站点路由',
    health: '服务详情',
    placeholder: '请填写 IP 地址',
    ok: '正常',
    error: '异常',
    mediaLimit: '至少',
    saving: '处理中…',
    demoHealth: '访客演示不读取服务器健康数据。',
    invalidIp: '请输入有效的 IPv4 或 IPv6 地址。',
    reasonTooLong: '操作原因最多 500 字节。',
    duplicate: '该地址已封禁。',
  };
  const en: typeof zh = {
    users: 'Users',
    name: 'User',
    role: 'Role',
    status: 'Status',
    actions: 'Actions',
    teacher: 'Teacher',
    student: 'Student',
    admin: 'Admin',
    active: 'Active',
    banned: 'Disabled',
    ban: 'Disable',
    enable: 'Enable',
    unban: 'Unban',
    grant: 'Grant teaching',
    revoke: 'Revoke teaching',
    reason: 'Reason (required)',
    confirm: 'Confirm',
    pageFilter: 'Filter this page',
    ip: 'IP address',
    model: 'Model configuration',
    configured: 'Configured',
    unavailable: 'Not configured',
    classes: 'Classrooms',
    tasks: 'Assignments',
    submissions: 'Submissions',
    database: 'Database',
    schema: 'Schema version',
    due: 'Due',
    media: 'Media storage',
    registered: 'Instructors',
    pending: 'Unresolved feedback',
    page: 'Page',
    search: 'Search by username or email',
    tools: 'Advanced user management',
    route: 'Routes',
    health: 'Service details',
    placeholder: 'Enter an IP address',
    ok: 'Healthy',
    error: 'Error',
    mediaLimit: 'At least',
    saving: 'Processing…',
    demoHealth: 'No server health data is loaded in the guest demo.',
    invalidIp: 'Enter a valid IPv4 or IPv6 address.',
    reasonTooLong: 'Reason limited to 500 bytes.',
    duplicate: 'This address is already banned.',
  };
  const labels = View.computed(() => (localeStore.value.startsWith('zh') ? zh : en));
  const authorized = View.computed(
    () =>
      authStore.value.initialized &&
      !authStore.value.loading &&
      (owner.value
        ? authStore.value.authenticated &&
          authStore.value.user?.id === owner.value &&
          authStore.value.user?.role === 'admin'
        : !authStore.value.authenticated && !authStore.value.user && !authStore.value.error),
  );
  const controller = new AbortController();
  const routes = Object.entries({
    ...links,
    teacherPortal: '/teacher-portal/*',
    adminPortal: '/admin-portal/*',
  });

  const demo = View.state<ExtendedSiteState>();
  const platform = View.state<Platform>();
  const directory = View.state<AdminUsersResponse>();
  const health = View.state<AdminHealth>();
  const busy = View.state(false);
  const notice = View.state('');
  const error = View.state('');
  const filter = View.state('');
  const keyword = View.state('');
  const query = View.state('');
  const page = View.state(1);
  const banIp = View.state('');
  const reason = View.state('');
  const credit = View.state<{
    id: string;
    name: string;
    key: string;
    reason: string;
    amount: number;
  }>();

  const users = View.computed(() => {
    if (!owner.value)
      return (demo.value?.adminUsers ?? [])
        .map((user) => ({ ...user, self: false }))
        .filter((user) => user.username.toLowerCase().includes(query.value.toLowerCase()));
    return (directory.value?.users ?? []).map((user) => ({
      id: user.id,
      username: user.username,
      self: user.is_self,
      role:
        user.role === 'admin'
          ? ('admin' as const)
          : platform.value?.instructors?.includes(user.id)
            ? ('teacher' as const)
            : ('student' as const),
      banned: user.status === 'disabled',
      atBalance: platform.value?.balances?.[user.id] ?? 0,
    }));
  });
  const visibleUsers = View.computed(() =>
    users.value.filter((user) =>
      filter.value === 'banned' ? user.banned : !filter.value || user.role === filter.value,
    ),
  );
  const stats = View.computed(() => {
    if (owner.value) return platform.value?.stats;
    if (!demo.value) return;
    const tasks = demo.value.classrooms.flatMap((room) => room.assignments);
    return {
      users: demo.value.adminUsers.length,
      classrooms: demo.value.classrooms.length,
      assignments: tasks.length,
      submissions: tasks.reduce((sum, task) => sum + task.submissions.length, 0),
    };
  });
  const records = View.computed(() => (owner.value ? platform.value : demo.value));
  const pages = View.computed(() => Math.max(1, directory.value?.pages ?? 1));

  function validIp(ip: string) {
    if (ip.includes(':')) {
      if (!/^[a-fA-F0-9:.]+$/.test(ip)) return false;
      try {
        return Boolean(new URL('http://[' + ip + ']/').hostname);
      } catch {
        return false;
      }
    }
    const octets = ip.split('.');
    return octets.length === 4 && octets.every((item) => /^(0|[1-9]\d{0,2})$/.test(item) && Number(item) < 256);
  }

  function applyDemo(action: Command) {
    if (!demo.value || owner.value || !authorized.value) return;
    const state = View.snapshot(demo.value);
    if (action.action === 'ban') {
      if (state.bannedIps.some((row) => row.ip === action.ip)) {
        error.value = labels.value.duplicate;
        return;
      }
      state.bannedIps.unshift({
        id: crypto.randomUUID(),
        ip: action.ip,
        reason: action.reason,
        createdAt: Date.now(),
      });
    } else if (action.action === 'unban') {
      state.bannedIps = state.bannedIps.filter((row) => row.id !== action.id);
    } else if (action.action === 'delete_feedback') {
      state.feedbacks = state.feedbacks.filter((row) => row.id !== action.id);
    } else if (action.action === 'delete_survey') {
      state.surveys = state.surveys.filter((row) => row.id !== action.id);
    } else if (action.action === 'resolve' || action.action === 'reopen' || action.action === 'review') {
      const item = state.feedbacks.find((row) => row.id === action.id);
      if (item)
        item.status = action.action === 'review' ? 'reviewing' : action.action === 'reopen' ? 'open' : 'resolved';
    } else {
      const user = state.adminUsers.find((row) => row.id === action.id);
      if (!user) return;
      if (action.action === 'credit') user.atBalance = Math.max(0, user.atBalance + action.amount);
      else if (action.action === 'grant' || action.action === 'revoke')
        user.role = action.action === 'grant' ? 'teacher' : 'student';
      else user.banned = action.action === 'disable';
    }
    if (!saveExtendedState(extendedStorageKey(), state)) {
      error.value = shared.value.failedSave;
      return;
    }
    demo.value = state;
  }

  async function load(command?: Command, requestedPage = page.value, requestedQuery = query.value) {
    if (!authorized.value || busy.value) return;
    busy.value = true;
    error.value = notice.value = '';
    const signal = controller.signal;
    try {
      if (!owner.value) {
        if (command) applyDemo(command);
        else demo.value = loadExtendedState(extendedStorageKey(), () => (error.value = shared.value.failedSave));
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
          if (!authorized.value || signal.aborted) return;
        }
        const [info, list, checks] = await Promise.all([
          response ?? siteRequest<Platform>('platform', undefined, 'GET', signal),
          section.value === 'users'
            ? apiClient.getAdminUsers({
                page: requestedPage,
                q: requestedQuery,
              })
            : undefined,
          section.value === 'health' ? apiClient.getAdminHealth() : undefined,
        ]);
        if (!authorized.value || signal.aborted) return;
        platform.value = info;
        directory.value = list;
        health.value = checks;
      }
      if (error.value) return;
      query.value = requestedQuery;
      page.value = directory.value?.page ?? 1;
      if (command?.action === 'credit') credit.value = undefined;
      if (command?.action === 'ban') banIp.value = reason.value = '';
      if (command) notice.value = s.value.saved;
    } catch (failure) {
      if (signal.aborted) return;
      const key = feedbackError(failure);
      if (key === 'denied') {
        platform.value = directory.value = health.value = credit.value = undefined;
      }
      error.value = shared.value[key];
    } finally {
      busy.value = false;
    }
  }

  function ban() {
    const ip = banIp.value.trim();
    if (!validIp(ip)) {
      error.value = labels.value.invalidIp;
      return;
    }
    if (!reason.value.trim() || size(reason.value) > 500) {
      error.value = shared.value.invalid;
      return;
    }
    ask(t.value.warning, ip, {
      action: 'ban',
      ip,
      reason: reason.value.trim(),
    });
  }

  function adjust() {
    if (!credit.value || !credit.value.reason.trim() || size(credit.value.reason) > 500) return;
    if (!Number.isSafeInteger(credit.value.amount) || !credit.value.amount) return;
    ask(s.value.adjustAt, credit.value.name + ' · ' + credit.value.amount, {
      action: 'credit',
      id: credit.value.id,
      key: credit.value.key,
      reason: credit.value.reason.trim(),
      amount: credit.value.amount,
    });
  }

  function ask(label: string, target: string, command: Command) {
    if (window.confirm(label + ' · ' + target + '?')) void load(command);
  }

  onMount(() => {
    void load();
    return () => controller.abort();
  });
  return () => (
    <>
      {owner.value && authorized.value && platform.value && !['feedback', 'users'].includes(section.value) ? (
        <PlatformInspection
          key={section.value}
          section={section.value}
          busy={busy.value}
          ban={(cmd) => void load(cmd)}
        />
      ) : null}
      {!owner.value ? (
        <div className={View.classes('site-alert info', 'view-platformconsole')}>{shared.value.demo}</div>
      ) : null}
      <div className={View.classes('site-row top', 'view-platformconsole')}>
        {section.value === 'users' ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void load(undefined, 1, keyword.value.trim());
            }}
            className={View.classes('site-row', 'view-platformconsole')}
          >
            <input
              type="search"
              aria-label={labels.value.search}
              placeholder={labels.value.search}
              className="view-platformconsole"
              value={keyword.value ?? ''}
              onInput={(__event) => {
                keyword.value = View.inputValue(__event.currentTarget, keyword.value);
              }}
            />
            <button type="submit" disabled={busy.value} className={View.classes('site-btn sm', 'view-platformconsole')}>
              {s.value.search}
            </button>
            <select
              aria-label={labels.value.pageFilter}
              className="view-platformconsole"
              value={filter.value ?? ''}
              onChange={(__event) => {
                filter.value = View.inputValue(__event.currentTarget, filter.value);
              }}
            >
              <option value="" className="view-platformconsole">
                {labels.value.pageFilter}
                {' · '}
                {shared.value.all}
              </option>
              {View.items(['student', 'teacher', 'admin', 'banned']).map((key, __index) => (
                <View.Fragment key={View.keyFor(__index)}>
                  {
                    <option value={key} className="view-platformconsole">
                      {labels.value[key as keyof typeof labels.value]}
                    </option>
                  }
                </View.Fragment>
              ))}
            </select>
          </form>
        ) : null}
        <button
          disabled={busy.value}
          onClick={() => load()}
          className={View.classes('site-btn sm', 'view-platformconsole')}
        >
          {busy.value ? s.value.loading : shared.value.refresh}
        </button>
      </div>
      {error.value ? (
        <div role="alert" className={View.classes('site-alert error', 'view-platformconsole')}>
          {error.value}
        </div>
      ) : null}
      {notice.value ? (
        <div role="status" className={View.classes('site-alert info', 'view-platformconsole')}>
          {notice.value}
        </div>
      ) : null}
      {records.value && stats.value && authorized.value ? (
        <>
          {section.value === 'users' ? (
            <>
              {credit.value ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    adjust();
                  }}
                  className={View.classes('site-panel credit', 'view-platformconsole')}
                >
                  <strong className="view-platformconsole">
                    {credit.value.name}
                    {' · '}
                    {s.value.adjustAt}
                  </strong>
                  <label className={View.classes('site-field', 'view-platformconsole')}>
                    <span className="view-platformconsole">{s.value.adjustmentAmount}</span>
                    <input
                      type="number"
                      step="1"
                      required={true}
                      disabled={busy.value}
                      className="view-platformconsole"
                      value={credit.value.amount ?? ''}
                      onInput={(__event) => {
                        if (!credit.value) return;
                        credit.value.amount = View.inputValue(__event.currentTarget, credit.value.amount);
                      }}
                    />
                  </label>
                  <label className={View.classes('site-field', 'view-platformconsole')}>
                    <span className="view-platformconsole">
                      {labels.value.reason}
                      {' · '}
                      {size(credit.value.reason)}
                      {'/500 '}
                      {shared.value.byte}
                    </span>
                    <input
                      required={true}
                      maxLength={500}
                      disabled={busy.value}
                      className="view-platformconsole"
                      value={credit.value.reason ?? ''}
                      onInput={(__event) => {
                        if (!credit.value) return;
                        credit.value.reason = View.inputValue(__event.currentTarget, credit.value.reason);
                      }}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={busy.value || !credit.value.reason.trim() || size(credit.value.reason) > 500}
                    className={View.classes('site-btn primary sm', 'view-platformconsole')}
                  >
                    {labels.value.confirm}
                  </button>
                  <button
                    type="button"
                    disabled={busy.value}
                    onClick={() => (credit.value = undefined)}
                    className={View.classes('site-btn sm', 'view-platformconsole')}
                  >
                    {s.value.cancel}
                  </button>
                </form>
              ) : null}
              <div className={View.classes('site-table-wrap user-directory', 'view-platformconsole')}>
                <table className={View.classes('site-table', 'view-platformconsole')}>
                  <thead className="view-platformconsole">
                    <tr className="view-platformconsole">
                      <th className="view-platformconsole">{labels.value.name}</th>
                      <th className="view-platformconsole">{labels.value.role}</th>
                      <th className="view-platformconsole">{labels.value.status}</th>
                      <th className="view-platformconsole">{'AT'}</th>
                      <th className="view-platformconsole">{labels.value.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="view-platformconsole">
                    {View.items(visibleUsers.value).length ? (
                      View.items(visibleUsers.value).map((user, __index) => (
                        <View.Fragment key={View.keyFor(user.id)}>
                          {
                            <tr className="view-platformconsole">
                              <td className="view-platformconsole">
                                <strong className="view-platformconsole">{user.username}</strong>
                              </td>
                              <td className="view-platformconsole">
                                <span className={View.classes('site-pill blue', 'view-platformconsole')}>
                                  {labels.value[user.role]}
                                </span>
                              </td>
                              <td className="view-platformconsole">
                                <span
                                  className={View.classes(
                                    'site-pill',
                                    user.banned && 'red',
                                    !user.banned && 'green',
                                    'view-platformconsole',
                                  )}
                                >
                                  {user.banned ? labels.value.banned : labels.value.active}
                                </span>
                              </td>
                              <td className="view-platformconsole">
                                {formatNumber(user.atBalance, localeStore.value)}
                              </td>
                              <td className="view-platformconsole">
                                <div className={View.classes('site-row', 'view-platformconsole')}>
                                  {!user.self ? (
                                    <button
                                      disabled={busy.value}
                                      onClick={() =>
                                        ask(user.banned ? labels.value.enable : labels.value.ban, user.username, {
                                          action: user.banned ? 'enable' : 'disable',
                                          id: user.id,
                                        })
                                      }
                                      className={View.classes('site-btn sm', 'view-platformconsole')}
                                    >
                                      {user.banned ? labels.value.enable : labels.value.ban}
                                    </button>
                                  ) : null}
                                  {user.role !== 'admin' ? (
                                    <button
                                      disabled={busy.value}
                                      onClick={() =>
                                        ask(
                                          user.role === 'teacher' ? labels.value.revoke : labels.value.grant,
                                          user.username,
                                          {
                                            action: user.role === 'teacher' ? 'revoke' : 'grant',
                                            id: user.id,
                                          },
                                        )
                                      }
                                      className={View.classes('site-btn sm', 'view-platformconsole')}
                                    >
                                      {user.role === 'teacher' ? labels.value.revoke : labels.value.grant}
                                    </button>
                                  ) : null}
                                  <button
                                    disabled={busy.value || !!credit.value}
                                    onClick={() =>
                                      (credit.value = {
                                        id: user.id,
                                        name: user.username,
                                        key: crypto.randomUUID(),
                                        reason: '',
                                        amount: 0,
                                      })
                                    }
                                    className={View.classes('site-btn sm', 'view-platformconsole')}
                                  >
                                    {s.value.adjustAt}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          }
                        </View.Fragment>
                      ))
                    ) : (
                      <tr className="view-platformconsole">
                        <td colSpan={5} className={View.classes('site-empty', 'view-platformconsole')}>
                          {s.value.noData}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className={View.classes('site-row foot', 'view-platformconsole')}>
                <span className={View.classes('site-note', 'view-platformconsole')}>
                  {labels.value.users}
                  {' · '}
                  {directory.value?.total ?? users.value.length}
                </span>
                {pages.value > 1 ? (
                  <>
                    <button
                      disabled={busy.value || page.value <= 1}
                      onClick={() => load(undefined, page.value - 1)}
                      className={View.classes('site-btn sm', 'view-platformconsole')}
                    >
                      {shared.value.previous}
                    </button>
                    <input
                      aria-label={labels.value.page}
                      type="number"
                      value={page.value}
                      min="1"
                      max={pages.value}
                      disabled={busy.value}
                      onChange={(event) => {
                        const n = event.currentTarget.valueAsNumber;
                        if (Number.isInteger(n) && n >= 1 && n <= pages.value) void load(undefined, n);
                      }}
                      className={View.classes('number', 'view-platformconsole')}
                    />
                    <span className="view-platformconsole">
                      {'/ '}
                      {pages.value}
                    </span>
                    <button
                      disabled={busy.value || page.value >= pages.value}
                      onClick={() => load(undefined, page.value + 1)}
                      className={View.classes('site-btn sm', 'view-platformconsole')}
                    >
                      {shared.value.next}
                    </button>
                  </>
                ) : null}
                {owner.value ? (
                  <a href="/admin/users" className={View.classes('site-btn sm', 'view-platformconsole')}>
                    {labels.value.tools}
                  </a>
                ) : null}
              </div>
            </>
          ) : (
            <>
              {section.value === 'ips' ? (
                <>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      ban();
                    }}
                    className={View.classes('site-row ban', 'view-platformconsole')}
                  >
                    <input
                      aria-label={labels.value.ip}
                      placeholder={labels.value.placeholder}
                      required={true}
                      maxLength={45}
                      disabled={busy.value}
                      className="view-platformconsole"
                      value={banIp.value ?? ''}
                      onInput={(__event) => {
                        banIp.value = View.inputValue(__event.currentTarget, banIp.value);
                      }}
                    />
                    <input
                      aria-label={labels.value.reason}
                      placeholder={labels.value.reason}
                      required={true}
                      maxLength={500}
                      disabled={busy.value}
                      className="view-platformconsole"
                      value={reason.value ?? ''}
                      onInput={(__event) => {
                        reason.value = View.inputValue(__event.currentTarget, reason.value);
                      }}
                    />
                    <button
                      type="submit"
                      disabled={busy.value || !banIp.value.trim() || !reason.value.trim() || size(reason.value) > 500}
                      className={View.classes('site-btn danger sm', 'view-platformconsole')}
                    >
                      {s.value.addBanIp}
                    </button>
                    {size(reason.value) > 500 ? (
                      <span className={View.classes('site-note', 'view-platformconsole')}>
                        {labels.value.reasonTooLong}
                      </span>
                    ) : null}
                  </form>
                  <div className={View.classes('site-list', 'view-platformconsole')}>
                    {View.items(records.value.bannedIps ?? []).length ? (
                      View.items(records.value.bannedIps ?? []).map((entry, __index) => (
                        <View.Fragment key={View.keyFor(entry.id)}>
                          {
                            <div className={View.classes('site-list-row', 'view-platformconsole')}>
                              <div className="view-platformconsole">
                                <strong className="view-platformconsole">{entry.ip}</strong>
                                {' · '}
                                {entry.reason}{' '}
                                <p className={View.classes('site-note', 'view-platformconsole')}>
                                  {formatDateTime(new Date(entry.createdAt), localeStore.value, timeZoneStore.value)}
                                </p>
                              </div>
                              <button
                                disabled={busy.value}
                                onClick={() =>
                                  ask(labels.value.unban, entry.ip, {
                                    action: 'unban',
                                    id: entry.id,
                                  })
                                }
                                className={View.classes('site-btn sm', 'view-platformconsole')}
                              >
                                {labels.value.unban}
                              </button>
                            </div>
                          }
                        </View.Fragment>
                      ))
                    ) : (
                      <div className={View.classes('site-empty', 'view-platformconsole')}>{s.value.noData}</div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {section.value === 'feedback' ? (
                    <FeedbackRecords
                      data={records.value}
                      busy={busy.value}
                      resolve={(id, action = 'resolve') => void load({ action, id })}
                      remove={(action, id, title) => ask(s.value.delete, title, { action, id })}
                    />
                  ) : (
                    <>
                      {section.value === 'usage' ? (
                        <>
                          {owner.value && platform.value
                            ? (() => {
                                const zh = localeStore.value.startsWith('zh');
                                return (
                                  <div className={View.classes('site-stat-bar', 'view-platformconsole')}>
                                    <div className={View.classes('site-stat', 'view-platformconsole')}>
                                      <span className="view-platformconsole">
                                        {zh ? '出题、批改与对话调用' : 'Model calls'}
                                      </span>
                                      <strong className="view-platformconsole">
                                        {platform.value.stats.modelCalls}
                                      </strong>
                                    </div>
                                    <div className={View.classes('site-stat', 'view-platformconsole')}>
                                      <span className="view-platformconsole">
                                        {zh ? '服务商报告的令牌数' : 'Reported tokens'}
                                      </span>
                                      <strong className="view-platformconsole">{platform.value.stats.tokens}</strong>
                                    </div>
                                    <div className={View.classes('site-stat', 'view-platformconsole')}>
                                      <span className="view-platformconsole">{zh ? '调用失败' : 'Failed calls'}</span>
                                      <strong className="view-platformconsole">
                                        {platform.value.stats.modelFailures}
                                      </strong>
                                    </div>
                                    <div className={View.classes('site-stat', 'view-platformconsole')}>
                                      <span className="view-platformconsole">
                                        {zh ? '旧版调用记录' : 'Legacy call records'}
                                      </span>
                                      <strong className="view-platformconsole">
                                        {platform.value.stats.legacyCalls}
                                      </strong>
                                    </div>
                                    <div className={View.classes('site-stat', 'view-platformconsole')}>
                                      <span className="view-platformconsole">
                                        {zh ? '待投递班级事件' : 'Pending classroom events'}
                                      </span>
                                      <strong className="view-platformconsole">
                                        {platform.value.stats.pendingDeliveries}
                                      </strong>
                                    </div>
                                  </div>
                                );
                              })()
                            : null}
                          <div className={View.classes('site-stat-bar', 'view-platformconsole')}>
                            <div className={View.classes('site-stat', 'view-platformconsole')}>
                              <span className="view-platformconsole">{labels.value.users}</span>
                              <strong className="view-platformconsole">{stats.value.users}</strong>
                            </div>
                            <div className={View.classes('site-stat', 'view-platformconsole')}>
                              <span className="view-platformconsole">{labels.value.classes}</span>
                              <strong className="view-platformconsole">{stats.value.classrooms}</strong>
                            </div>
                            <div className={View.classes('site-stat', 'view-platformconsole')}>
                              <span className="view-platformconsole">{labels.value.tasks}</span>
                              <strong className="view-platformconsole">{stats.value.assignments}</strong>
                            </div>
                            <div className={View.classes('site-stat', 'view-platformconsole')}>
                              <span className="view-platformconsole">{labels.value.submissions}</span>
                              <strong className="view-platformconsole">{stats.value.submissions}</strong>
                            </div>
                          </div>
                          <div className={View.classes('site-stat-bar', 'view-platformconsole')}>
                            <div className={View.classes('site-stat', 'view-platformconsole')}>
                              <span className="view-platformconsole">{labels.value.registered}</span>
                              <strong className="view-platformconsole">
                                {owner.value
                                  ? (platform.value?.instructors?.length ?? 0)
                                  : users.value.filter((user) => user.role === 'teacher').length}
                              </strong>
                            </div>
                            <div className={View.classes('site-stat', 'view-platformconsole')}>
                              <span className="view-platformconsole">{labels.value.pending}</span>
                              <strong className="view-platformconsole">
                                {records.value.feedbacks?.filter((record) => record.status !== 'resolved').length ?? 0}
                              </strong>
                            </div>
                            <div className={View.classes('site-stat', 'view-platformconsole')}>
                              <span className="view-platformconsole">{s.value.surveyTab}</span>
                              <strong className="view-platformconsole">{records.value.surveys?.length ?? 0}</strong>
                            </div>
                            <div className={View.classes('site-stat', 'view-platformconsole')}>
                              <span className="view-platformconsole">{s.value.addBanIp}</span>
                              <strong className="view-platformconsole">{records.value.bannedIps?.length ?? 0}</strong>
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          {section.value === 'routes' ? (
                            <>
                              <h2 className="view-platformconsole">
                                {t.value.pages}
                                {' · '}
                                {routes.length}
                              </h2>
                              <div className={View.classes('site-table-wrap', 'view-platformconsole')}>
                                <table className={View.classes('site-table', 'view-platformconsole')}>
                                  <tbody className="view-platformconsole">
                                    {View.items(routes).map(([key, path], __index) => (
                                      <View.Fragment key={View.keyFor(__index)}>
                                        {
                                          <tr className="view-platformconsole">
                                            <td className="view-platformconsole">
                                              <code className="view-platformconsole">{key}</code>
                                            </td>
                                            <td className="view-platformconsole">
                                              <code className="view-platformconsole">{path}</code>
                                            </td>
                                          </tr>
                                        }
                                      </View.Fragment>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </>
                          ) : (
                            <>
                              {owner.value && health.value && platform.value ? (
                                <>
                                  <div className={View.classes('site-stat-bar', 'view-platformconsole')}>
                                    <div className={View.classes('site-stat', 'view-platformconsole')}>
                                      <span className="view-platformconsole">{labels.value.database}</span>
                                      <strong className="view-platformconsole">
                                        {labels.value[health.value.database]}
                                      </strong>
                                    </div>
                                    <div className={View.classes('site-stat', 'view-platformconsole')}>
                                      <span className="view-platformconsole">{labels.value.schema}</span>
                                      <strong className="view-platformconsole">
                                        {health.value.schema_version ?? '—'}
                                      </strong>
                                    </div>
                                    <div className={View.classes('site-stat', 'view-platformconsole')}>
                                      <span className="view-platformconsole">{labels.value.media}</span>
                                      <strong className="view-platformconsole">
                                        {health.value.media_truncated ? labels.value.mediaLimit : ''}{' '}
                                        {formatBytes(health.value.media_bytes, localeStore.value)}
                                      </strong>
                                    </div>
                                    <div className={View.classes('site-stat', 'view-platformconsole')}>
                                      <span className="view-platformconsole">{labels.value.due}</span>
                                      <strong className="view-platformconsole">{health.value.due ?? '—'}</strong>
                                    </div>
                                    <div className={View.classes('site-stat', 'view-platformconsole')}>
                                      <span className="view-platformconsole">{labels.value.model}</span>
                                      <strong className="view-platformconsole">
                                        {platform.value.modelConfigured
                                          ? labels.value.configured
                                          : labels.value.unavailable}
                                      </strong>
                                    </div>
                                  </div>
                                  <a
                                    href="/admin/health"
                                    className={View.classes('site-btn sm', 'view-platformconsole')}
                                  >
                                    {labels.value.health}
                                  </a>
                                </>
                              ) : (
                                <>
                                  {!owner.value ? (
                                    <p className={View.classes('site-note', 'view-platformconsole')}>
                                      {labels.value.demoHealth}
                                    </p>
                                  ) : null}
                                </>
                              )}
                            </>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </>
      ) : null}
    </>
  );
});
export default PlatformConsole;
