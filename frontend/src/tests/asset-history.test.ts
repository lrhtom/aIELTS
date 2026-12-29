import { statementRows } from '../lib/site/assetHistory';
import { describe, expect, it } from 'vitest';
import {
  activityCalendar,
  activityLevel,
  makeupDates,
  shiftDate,
  spendingSeries,
  statementPage,
} from '../lib/site/assetHistory';
import { ledger } from '../lib/site/platformStats';
import type { AssetTransaction } from '../lib/site/types';

function transaction(time: string, delta: number): AssetTransaction {
  return {
    id: time,
    createdAt: Date.parse(time),
    delta,
    currency: 'AT_COIN',
    reason: time,
    source: 'legacy',
    idempotencyKey: time,
  };
}

describe('Wallet activity', () => {
  it('limits makeup to seven past dates, excluding existing check-ins and pre-registration dates', () => {
    const checked = new Set(['2024-02-29']);
    expect(makeupDates('2024-03-02', checked, '2024-02-28')).toEqual(['2024-03-01', '2024-02-28']);
    expect(makeupDates('2024-03-02', checked, '')).toEqual([]);
    expect(makeupDates('2024-03-02', checked, '2024-03-02')).toEqual([]);
    expect(makeupDates('2025-01-02', new Set())).toEqual([
      '2025-01-01',
      '2024-12-31',
      '2024-12-30',
      '2024-12-29',
      '2024-12-28',
      '2024-12-27',
      '2024-12-26',
    ]);
  });

  it('counts real study separately from makeup and check-in status, across year boundaries', () => {
    const check = { date: '2024-12-31', makeup: true, bonus: 1000 };
    const time = { '2024-12-29': 20, '2024-12-30': 20, '2025-01-01': 300, '2025-01-02': 15 };
    const { months, active, streak } = activityCalendar('2025-01-02', '2024-12-30', time, [check]);
    expect(months.map(([month, days]) => [month, days.length])).toEqual([
      ['2024-12', 2],
      ['2025-01', 2],
    ]);
    expect(months[0]![1][1]!.check).toEqual(check);
    expect(active).toBe(3);
    expect(streak).toBe(2);
    expect([0, 1, 299, 300, 600, 1800].map(activityLevel)).toEqual([0, 1, 1, 2, 3, 4]);
    expect(activityCalendar('2024-03-01', undefined, {}, []).months.flatMap(([, days]) => days)).toHaveLength(
      365,
    );
  });

  it('accounts for timezone boundaries and excludes income from the 30-day expense series', () => {
    const rows = [
      transaction('2024-01-01T15:59:59Z', -5),
      transaction('2024-01-01T16:00:00Z', -6),
      transaction('2024-01-31T12:00:00Z', -10),
      transaction('2024-01-31T12:01:00Z', 100),
      transaction('2024-01-31T14:00:00Z', -15),
    ];
    const { total, daily } = spendingSeries(rows, '2024-01-31', 'Asia/Shanghai');
    expect(total).toBe(36);
    expect(daily).toHaveLength(30);
    expect(daily[0]).toEqual({ date: '2024-01-02', value: 6 });
    expect(daily[29]).toEqual({ date: '2024-01-31', value: 25 });
  });

  it('calculates each balance from the filtered closing balance including previous pages', () => {
    const rows = Array.from({ length: 23 }, (_, i) =>
      transaction(shiftDate('2025-01-01', i) + 'T12:00:00Z', -2),
    );
    const filtered = ledger(54, rows, '2025-01-02', '2025-01-22', 'UTC');
    expect(filtered.closing).toBe(56);
    const first = statementPage(filtered.rows, filtered.closing, 1);
    const last = statementPage(filtered.rows, filtered.closing, 99);
    expect(first.entries).toHaveLength(20);
    expect(first.entries[0]).toEqual({ tx: rows[21], balance: 56 });
    expect(last.current).toBe(2);
    expect(last.entries).toEqual([{ tx: rows[1], balance: 96 }]);
    expect(filtered.rows[0]).toBe(rows[1]);
  });
});

it('keeps historical cents separate from AT and uses recorded balances when available', () => {
  const transactions = [transaction('2026-01-01T12:00:00Z', 50)];
  const archive = {
    days: {},
    after: { [transactions[0]!.id]: 100 },
    cash: [
      {
        id: 'id',
        createdAt: Date.parse('2026-01-02T12:00:00Z'),
        reason: 'Test',
        deltaCents: -125,
        balanceCents: 875,
      },
    ],
  };
  const cash = statementRows(archive, transactions, true);
  expect(ledger(875, cash, '', '', 'UTC', 'CNY')).toMatchObject({ opening: 1000, expense: 125 });
  expect(spendingSeries(cash, '2026-01-03', 'UTC', 'CNY').total).toBe(125);
  expect(spendingSeries(cash, '2026-01-03', 'UTC').total).toBe(0);
  const rows = statementRows(archive, transactions, false);
  expect(statementPage(rows, 500, 1).entries[0]?.balance).toBe(100);
  expect(transactions[0]?.balanceAfter).toBeUndefined();
});
