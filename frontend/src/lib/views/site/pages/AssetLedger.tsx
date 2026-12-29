import { useSignals } from '@preact/signals-react/runtime';
import { useState } from 'react';
import { ChartColumn, ChartLine, ReceiptText } from 'lucide-react';
import { assetText as a } from '../../../i18n/assetHistory';
import { platformText as t } from '../../../i18n/platform';
import { siteText as s } from '../../../i18n/site';
import { localeStore } from '../../../i18n';
import {
  spendingSeries,
  statementPage,
  statementRows,
  type ActivityArchive,
} from '../../../site/assetHistory';
import { ledger } from '../../../site/platformStats';
import type { ExtendedSiteState } from '../../../site/types';

function money(value: number, cash: boolean) {
  if (!cash) return value.toLocaleString() + ' AT';
  return (value / 100).toLocaleString(localeStore.value, { style: 'currency', currency: 'CNY' });
}

function SpendingChart({ daily, total, cash }: ReturnType<typeof spendingSeries> & { cash: boolean }) {
  useSignals();
  const [bars, setBars] = useState(true);
  const [highlight, setHighlight] = useState(daily.length - 1);
  const peak = Math.max(...daily.map((entry) => entry.value));
  const points = daily.map(({ value }, i) => [i * 10 + 5, 100 - (value * 100) / (peak || 1)].join(','));
  const selected = daily[highlight]!;
  return (
    <section className="site-panel asset-spend">
      <div className="asset-title">
        <h2>
          {a.value.spending} · {money(total, cash)}
        </h2>
        {cash && <span className="site-note">{a.value.cash}</span>}
      </div>
      <div className="asset-title">
        <strong>{a.value.lastMonth}</strong>
        <div className="site-row">
          <button className="site-tab" aria-pressed={bars} onClick={() => setBars(true)}>
            <ChartColumn size={14} /> {a.value.bar}
          </button>
          <button className="site-tab" aria-pressed={!bars} onClick={() => setBars(false)}>
            <ChartLine size={14} /> {a.value.line}
          </button>
        </div>
      </div>
      {peak === 0 ? (
        <div className="site-empty">{a.value.noSpending}</div>
      ) : (
        <>
          <div className="asset-title site-note">
            <span>{money(peak, cash)}</span>
            <output>
              {selected.date} · {money(selected.value, cash)}
            </output>
          </div>
          <div className="asset-plot">
            {!bars && (
              <svg aria-hidden="true" viewBox="0 0 300 100" preserveAspectRatio="none">
                <polyline
                  points={points.join(' ')}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
            {daily.map(({ date, value }, i) => {
              const amount = (value * 100) / peak + '%';
              return (
                <button
                  key={date}
                  onClick={() => setHighlight(i)}
                  onMouseEnter={() => setHighlight(i)}
                  aria-pressed={i === highlight}
                  onFocus={() => setHighlight(i)}
                  aria-label={date + ' · ' + money(value, cash)}
                >
                  {bars ? <span style={{ height: amount }} /> : <i style={{ bottom: amount }} />}
                </button>
              );
            })}
          </div>
          <div className="asset-title site-note">
            {[0, 7, 14, 21, 29].map((index) => (
              <span key={index}>{daily[index]!.date.slice(5)}</span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function transactionTime(zone?: string) {
  const format = (timeZone?: string) =>
    new Intl.DateTimeFormat(localeStore.value, {
      timeZone,
      dateStyle: 'medium',
      timeStyle: 'medium',
    });
  try {
    return format(zone === undefined ? undefined : zone || 'UTC');
  } catch {
    return format('UTC');
  }
}

export default function AssetLedger({
  today,
  timezone,
  ext,
  archive,
}: {
  archive?: ActivityArchive;
  today: string;
  timezone?: string;
  ext: ExtendedSiteState;
}) {
  useSignals();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const invalid = !!to && from > to;
  const [cash, setCash] = useState(false);
  const currency = cash ? 'CNY' : 'AT_COIN';
  const rows = statementRows(archive, ext.transactions, cash);
  const balance = cash ? (rows[0]?.balanceAfter ?? 0) : ext.atBalance;
  const series = spendingSeries(rows, today, timezone, currency);
  const totals = ledger(balance, rows, from, to, timezone, currency);
  const { current, pages, entries } = statementPage(totals.rows, totals.closing, page);
  const time = transactionTime(timezone);
  function filter(start: string, end: string) {
    setFrom(start);
    setTo(end);
    setPage(1);
  }
  return (
    <>
      <SpendingChart {...series} cash={cash} />
      <section className="site-panel asset-statement">
        <div className="asset-title">
          <h2>
            <ReceiptText size={18} />
            {s.value.txHistory}
          </h2>
          <span className="site-note">
            {t.value.ledger} {time.resolvedOptions().timeZone}
          </span>
        </div>
        <div className="site-row">
          <label className="site-field">
            {t.value.currency}
            <select
              value={cash ? 'CNY' : 'AT'}
              onChange={(event) => {
                setCash(event.currentTarget.value === 'CNY');
                setPage(1);
              }}
            >
              <option>AT</option>
              <option>CNY</option>
            </select>
          </label>
          <label className="site-field">
            {t.value.from}
            <input type="date" value={from} onChange={(event) => filter(event.currentTarget.value, to)} />
          </label>
          <label className="site-field">
            {t.value.to}
            <input type="date" value={to} onChange={(event) => filter(from, event.currentTarget.value)} />
          </label>
          <button className="site-btn sm" onClick={() => filter(series.daily[0]!.date, today)}>
            {a.value.recent}
          </button>
          <button className="site-btn sm" onClick={() => filter('', '')}>
            {a.value.clear}
          </button>
        </div>
        {invalid ? (
          <p className="site-alert error" role="alert">
            {t.value.invalid}
          </p>
        ) : (
          <>
            <div className="site-stat-bar">
              {(['opening', 'income', 'expense', 'closing'] as const).map((key) => (
                <div key={key} className="site-stat">
                  <span>{t.value[key]}</span>
                  <strong>{cash && !rows.length ? '—' : money(totals[key], cash)}</strong>
                </div>
              ))}
            </div>
            <div className="site-table-wrap">
              <table className="site-table">
                <thead>
                  <tr>
                    <th>{a.value.time}</th>
                    <th>{a.value.reason}</th>
                    <th>{a.value.delta}</th>
                    <th>{a.value.after}</th>
                    <th>{a.value.source}</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map(({ tx, balance }) => (
                    <tr key={tx.id}>
                      <td>{time.format(tx.createdAt)}</td>
                      <td>{tx.reason}</td>
                      <td>
                        <span className={tx.delta < 0 ? 'site-pill red' : 'site-pill green'}>
                          {tx.delta > 0 && '+'}
                          {money(tx.delta, cash)}
                        </span>
                      </td>
                      <td>
                        {tx.balanceAfter == null && '≈ '}
                        {money(balance, cash)}
                      </td>
                      <td>{tx.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {entries.length === 0 ? (
              <div className="site-empty">{s.value.noData}</div>
            ) : (
              <>
                {entries.some(({ tx }) => tx.balanceAfter == null) && (
                  <p className="site-note">{a.value.afterHelp}</p>
                )}
                <div className="asset-title">
                  <span>
                    {totals.rows.length} {a.value.count}
                  </span>
                  <div className="site-row">
                    <button
                      className="site-btn sm"
                      disabled={current === 1}
                      onClick={() => setPage(current - 1)}
                    >
                      {s.value.prevPage}
                    </button>
                    <span>
                      {current} / {pages}
                    </span>
                    <button
                      className="site-btn sm"
                      disabled={current === pages}
                      onClick={() => setPage(current + 1)}
                    >
                      {s.value.nextPage}
                    </button>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </section>
    </>
  );
}
