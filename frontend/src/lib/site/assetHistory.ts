import type { AssetTransaction, CheckinRecord } from './types';
import { accountDate } from './platformStats';

export type ActivityCounts = {
  practice_count: number;
  speaking_count: number;
  listening_count: number;
  reading_count: number;
  writing_count: number;
  vocab_count: number;
};
export type ActivityArchive = {
  days: Record<string, ActivityCounts>;
  cash: { id: string; createdAt: number; deltaCents: number; balanceCents: number; reason: string }[];
  after: Record<string, number>;
};
export type StatementRow = Omit<AssetTransaction, 'currency'> & { currency: 'AT_COIN' | 'CNY' };

// Cash remains in integer cents throughout filtering and aggregation. These
// display rows must never be written back to the AT wallet or learning data.
export function statementRows(
  archive: ActivityArchive | undefined,
  at: AssetTransaction[],
  cash: boolean,
): StatementRow[] {
  if (!cash) return at.map((tx) => ({ ...tx, balanceAfter: tx.balanceAfter ?? archive?.after[tx.id] }));
  return (archive?.cash ?? [])
    .map(({ id, createdAt, deltaCents, balanceCents, reason }) => ({
      id,
      createdAt,
      reason,
      delta: deltaCents,
      balanceAfter: balanceCents,
      source: 'legacy' as const,
      currency: 'CNY' as const,
      idempotencyKey: id,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

// Calendar keys are already in the account's local date. Shift complete days in UTC
// to avoid local daylight-saving transitions changing the date a second time.
export function shiftDate(day: string, days: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function makeupDates(today: string, checked: Set<string>, registered?: string) {
  const missed: string[] = [];
  for (let offset = 1; offset <= 7; offset++) {
    const day = shiftDate(today, -offset);
    if (registered !== undefined && (!registered || day < registered)) break;
    if (!checked.has(day)) missed.push(day);
  }
  return missed;
}

export function activityLevel(seconds: number) {
  if (seconds >= 1800) return 4;
  if (seconds >= 600) return 3;
  if (seconds >= 300) return 2;
  return seconds > 0 ? 1 : 0;
}

export type ActivityDay = { date: string; seconds: number; check?: CheckinRecord; weekday: number };
export function activityCalendar(
  today: string,
  registered: string | undefined,
  times: Record<string, number>,
  checks: CheckinRecord[],
) {
  const checked = new Map(checks.map((item) => [item.date, item]));
  const months = new Map<string, ActivityDay[]>();
  let active = 0;
  let streak = 0;
  for (let i = 364; i >= 0; i--) {
    const date = shiftDate(today, -i);
    if (registered && date < registered) continue;
    const month = date.slice(0, 7);
    const seconds = Math.max(0, times[date] || 0);
    const days = months.get(month) ?? [];
    days.push({
      date,
      seconds,
      check: checked.get(date),
      weekday: new Date(date + 'T00:00:00Z').getUTCDay(),
    });
    months.set(month, days);
    if (seconds > 0) active++;
    streak = seconds > 0 ? streak + 1 : 0;
  }
  return { months: Array.from(months), active, streak };
}

export function spendingSeries(
  rows: StatementRow[],
  today: string,
  zone?: string,
  currency: StatementRow['currency'] = 'AT_COIN',
) {
  const days = new Map<string, number>();
  for (let i = 29; i >= 0; i--) days.set(shiftDate(today, -i), 0);
  let total = 0;
  for (const row of rows) {
    if (row.currency !== currency || row.delta >= 0) continue;
    const date = accountDate(new Date(row.createdAt), zone);
    total -= row.delta;
    const previous = days.get(date);
    if (previous !== undefined) days.set(date, previous - row.delta);
  }
  return { total, daily: Array.from(days, ([date, value]) => ({ date, value })) };
}

export function statementPage(rows: StatementRow[], closing: number, page: number) {
  const pages = Math.max(1, Math.ceil(rows.length / 20));
  const current = Math.min(Math.max(1, page), pages);
  const offset = (current - 1) * 20;
  const sorted = [...rows].sort((a, b) => b.createdAt - a.createdAt);
  let balance = closing;
  const entries = [];
  for (let i = 0; i < Math.min(sorted.length, offset + 20); i++) {
    const tx = sorted[i]!;
    balance = tx.balanceAfter ?? balance;
    if (i >= offset) entries.push({ tx, balance });
    balance -= tx.delta;
  }
  return { pages, current, entries };
}
