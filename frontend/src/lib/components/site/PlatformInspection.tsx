import * as View from '../../react/view';
import { apiClient, type AdminUsersResponse } from '../../api';
import { siteText as s } from '../../i18n/site';
import { platformText as t } from '../../i18n/platform';
import { siteRequest } from '../../site/backend';
type HealthState = 'ok' | 'missing' | 'failed' | 'untested' | 'stale';
type Health = {
  model: HealthState;
  cache: HealthState;
  mail: HealthState;
  tokens: number;
  at: number;
};
type Routes = {
  modules: number;
  handlers: number;
  routes: { method: string; path: string; handler: string }[];
};
type Insight = {
  Completed: Record<string, number> | null;
  Calls: number;
  Tokens: number;
  Failures: number;
  Usage: {
    RequestID: string;
    CreatedAt: string;
    Success: boolean;
    Failure: string;
    Tokens: number;
    Operation: string;
    ElapsedMS: number;
  }[];
};
type Address = { ip: string; loginAt: number };
export type AddressBan = Address & {
  id: string;
  reason: string;
  action: 'ban';
};
type Props = {
  section: string;
  ban: (command: AddressBan) => void;
  busy: boolean;
};
export default View.component<Props>(function PlatformInspection(input) {
  const section = View.prop(input, 'section'),
    ban = View.prop(input, 'ban'),
    saving = View.prop(input, 'busy');
  const busy = View.state(false),
    error = View.state(''),
    query = View.state(''),
    user = View.state(''),
    name = View.state(''),
    reason = View.state('');
  const from = View.state(''),
    to = View.state(''),
    offset = View.state(0);
  const directory = View.state<AdminUsersResponse>(),
    health = View.state<Health>(),
    routes = View.state<Routes>(),
    report = View.state<Insight>(),
    address = View.state<Address>();
  const controller = new AbortController();
  async function run(fn: () => Promise<void>) {
    if (busy.value) return;
    busy.value = true;
    error.value = '';
    try {
      await fn();
    } catch {
      error.value = s.value.failed;
    } finally {
      busy.value = false;
    }
  }
  function inspect<T>(kind: string, params: Record<string, string> = {}) {
    return siteRequest<T>(
      'platform?' + new URLSearchParams({ inspect: kind, ...params }),
      undefined,
      'GET',
      controller.signal,
    );
  }
  function load(page = 1) {
    return run(async () => {
      report.value = address.value = undefined;
      reason.value = '';
      if (section.value === 'routes') routes.value = await inspect<Routes>('routes');
      else if (section.value === 'health') health.value = await inspect<Health>('health');
      else
        directory.value = await apiClient.getAdminUsers({
          page,
          q: query.value.trim(),
        });
    });
  }
  function select(id: string, username: string, start = 0) {
    return run(async () => {
      user.value = id;
      name.value = username;
      offset.value = start;
      address.value = report.value = undefined;
      reason.value = '';
      if (section.value === 'ips') address.value = await inspect<Address>('address', { user: id });
      else
        report.value = await inspect<Insight>('insights', {
          user: id,
          from: from.value,
          to: to.value,
          offset: String(start),
        });
    });
  }
  View.onMount(() => {
    void load();
    return () => controller.abort();
  });
  return () => (
    <section className="site-section">
      {error.value ? <p role="alert">{error.value}</p> : null}
      {busy.value ? <p role="status">{s.value.loading}</p> : null}
      {health.value ? (
        <>
          <div className="site-stat-bar">
            {(['cache', 'mail', 'model'] as const).map((k) => (
              <div key={k} className="site-stat">
                <span>{t.value[k]}</span>
                <strong>{t.value[health.value![k]]}</strong>
              </div>
            ))}
          </div>
          {health.value.at > 0 ? (
            <p>
              {t.value.last} · {new Date(health.value.at).toLocaleString()} · {health.value.tokens} tokens
            </p>
          ) : null}
          <button
            className="site-btn"
            disabled={busy.value || health.value.model === 'missing'}
            onClick={() => {
              if (!window.confirm(t.value.probeConfirm)) return;
              void run(async () => {
                const probe = await siteRequest<{
                  success: boolean;
                  tokens: number;
                  at: number;
                }>('platform', { action: 'probe', key: 'confirm-probe' }, 'POST', controller.signal);
                health.value = {
                  ...health.value!,
                  model: probe.success ? 'ok' : 'failed',
                  tokens: probe.tokens,
                  at: probe.at,
                };
              });
            }}
          >
            {t.value.probe}
          </button>
        </>
      ) : null}
      {routes.value ? (
        <>
          <h2>
            {t.value.routes} · {routes.value.routes.length}
          </h2>
          <p>
            {t.value.handlers} · {routes.value.handlers}　{t.value.modules} · {routes.value.modules || '—'}
          </p>
          <div className="site-table-wrap">
            <table className="site-table">
              <tbody>
                {routes.value.routes.map((r) => (
                  <tr key={r.method + r.path}>
                    <td>{r.method}</td>
                    <td>{r.path}</td>
                    <td>{r.handler}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      {directory.value ? (
        <>
          <h2>{section.value === 'ips' ? t.value.address : t.value.detail}</h2>
          <form
            className="site-row"
            onSubmit={(e) => {
              e.preventDefault();
              void load();
            }}
          >
            <label className="site-field">
              {s.value.search}
              <input type="search" value={query.value} onChange={(e) => (query.value = e.currentTarget.value)} />
            </label>
            {section.value === 'usage' ? (
              <>
                <label className="site-field">
                  {t.value.from} (UTC)
                  <input
                    type="date"
                    value={from.value}
                    onChange={(e) => {
                      report.value = undefined;
                      from.value = e.currentTarget.value;
                    }}
                  />
                </label>
                <label className="site-field">
                  {t.value.to} (UTC)
                  <input
                    type="date"
                    value={to.value}
                    onChange={(e) => {
                      report.value = undefined;
                      to.value = e.currentTarget.value;
                    }}
                  />
                </label>
              </>
            ) : null}
            <button className="site-btn sm" disabled={busy.value}>
              {s.value.search}
            </button>
          </form>
          <div className="site-row">
            {directory.value.users.map((u) => (
              <button
                key={u.id}
                disabled={busy.value || (section.value === 'ips' && u.is_self)}
                aria-pressed={u.id === user.value}
                className="site-btn sm"
                onClick={() => select(u.id, u.username)}
              >
                {u.username}
              </button>
            ))}
            <button
              className="site-btn sm"
              disabled={busy.value || directory.value.page <= 1}
              onClick={() => load(directory.value!.page - 1)}
            >
              ‹
            </button>
            {directory.value.page} / {Math.max(1, directory.value.pages)}
            <button
              className="site-btn sm"
              disabled={busy.value || directory.value.page >= directory.value.pages}
              onClick={() => load(directory.value!.page + 1)}
            >
              ›
            </button>
          </div>
          {address.value ? (
            address.value.ip ? (
              <div className="site-panel">
                <p>
                  {name.value} · {address.value.ip} · {new Date(address.value.loginAt).toLocaleString()}
                </p>
                <p>{t.value.warning}</p>
                <label className="site-field">
                  {s.value.addBanIp}
                  <input
                    value={reason.value}
                    maxLength={150}
                    onChange={(e) => (reason.value = e.currentTarget.value)}
                  />
                </label>
                <button
                  className="site-btn"
                  disabled={saving.value || !reason.value.trim()}
                  onClick={() => {
                    if (!window.confirm(t.value.warning + ' ' + address.value!.ip + '?')) return;
                    ban.value({
                      action: 'ban',
                      ...address.value!,
                      id: user.value,
                      reason: reason.value.trim(),
                    });
                    address.value = undefined;
                  }}
                >
                  {t.value.ban}
                </button>
              </div>
            ) : (
              <p>{t.value.noAddress}</p>
            )
          ) : null}
          {report.value ? (
            <>
              <h3>{name.value}</h3>
              <p className="site-note">{t.value.coverage}</p>
              {report.value.Completed ? (
                <div className="site-row">
                  {(['reading', 'listening', 'speaking', 'writing', 'mock', 'vocab'] as const).map((k) => (
                    <span className="site-pill" key={k}>
                      {k === 'vocab' ? s.value.groupVocab : s.value[k]} · {report.value!.Completed![k]}
                    </span>
                  ))}
                </div>
              ) : (
                <p>{s.value.noData}</p>
              )}
              <h3>
                {t.value.calls} · {report.value.Calls}　{t.value.failures} · {report.value.Failures}　
                {report.value.Tokens} tokens
              </h3>
              <div className="site-table-wrap">
                <table className="site-table">
                  <tbody>
                    {report.value.Usage.map((r) => (
                      <tr key={r.RequestID}>
                        <td>{new Date(r.CreatedAt).toISOString()}</td>
                        <td>{r.Operation}</td>
                        <td>{r.Success ? t.value.ok : r.Failure || t.value.failed}</td>
                        <td>{r.Tokens} tokens</td>
                        <td>{r.ElapsedMS} ms</td>
                        <td>{r.RequestID}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.value.Calls > 50 ? (
                <div className="site-row">
                  {[-50, 50].map((d) => (
                    <button
                      key={d}
                      className="site-btn sm"
                      disabled={busy.value || offset.value + d < 0 || offset.value + d >= report.value!.Calls}
                      onClick={() => select(user.value, name.value, offset.value + d)}
                    >
                      {d < 0 ? '‹' : '›'}
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </section>
  );
});
