import type { FSRSCardState, ReviewUndoSnapshot } from './types';

export type Rating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

const MINUTE = 60_000;
const DAY = 86_400_000;

export function createNewFsrsState(cardId: string, now = Date.now()): FSRSCardState {
  return {
    cardId,
    reps: 0,
    lapses: 0,
    stability: 0,
    difficulty: 5,
    state: 0,
    dueAt: now,
    lastReviewAt: null,
    version: 1,
  };
}

/**
 * Deterministic local scheduling helper for browser-only study previews.
 * Authenticated accounts still rely on Engram's Go go-fsrs/v4 backend at /review.
 */
export function scheduleLocalFsrs(
  current: FSRSCardState,
  rating: Rating,
  now = Date.now(),
): FSRSCardState {
  const next = { ...current };
  next.reps += 1;
  next.lastReviewAt = now;
  next.version += 1;

  if (rating === 1) {
    next.lapses += 1;
    next.difficulty = Math.min(10, Number((next.difficulty + 0.8).toFixed(2)));
    next.stability = Math.max(0.2, Number((current.stability * 0.4 || 0.25).toFixed(2)));
    next.state = current.state === 0 ? 1 : 3;
    next.dueAt = now + 5 * MINUTE;
    return next;
  }

  if (current.state === 0) {
    if (rating === 2) {
      next.difficulty = Math.min(10, Number((next.difficulty + 0.2).toFixed(2)));
      next.stability = 0.5;
      next.state = 1;
      next.dueAt = now + 10 * MINUTE;
    } else if (rating === 3) {
      next.stability = 1;
      next.state = 1;
      next.dueAt = nextUtcMidnight(now);
    } else {
      next.difficulty = Math.max(1, Number((next.difficulty - 0.5).toFixed(2)));
      next.stability = 4;
      next.state = 2;
      next.dueAt = now + 4 * DAY;
    }
    return next;
  }

  const multiplier = rating === 2 ? 1.2 : rating === 3 ? 2.1 : 3.2;
  const deltaDiff = rating === 2 ? 0.15 : rating === 3 ? -0.05 : -0.35;
  next.difficulty = Math.min(10, Math.max(1, Number((next.difficulty + deltaDiff).toFixed(2))));
  next.stability = Math.max(1, Number((Math.max(current.stability, 1) * multiplier).toFixed(2)));
  next.state = 2;
  next.dueAt = now + Math.round(next.stability) * DAY;
  return next;
}

export function previewIntervals(
  current: FSRSCardState,
  now = Date.now(),
): Record<Rating, string> {
  return {
    1: formatDelta(scheduleLocalFsrs(current, 1, now).dueAt - now),
    2: formatDelta(scheduleLocalFsrs(current, 2, now).dueAt - now),
    3: formatDelta(scheduleLocalFsrs(current, 3, now).dueAt - now),
    4: formatDelta(scheduleLocalFsrs(current, 4, now).dueAt - now),
  };
}

export function nextUtcMidnight(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

export function isDueToday(state: FSRSCardState, now = Date.now()): boolean {
  const end = nextUtcMidnight(now);
  if (state.state === 0) return true;
  return state.dueAt < end;
}

export function formatDelta(ms: number): string {
  if (ms < MINUTE) return '1m';
  const mins = Math.round(ms / MINUTE);
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(ms / (60 * MINUTE));
  if (hours < 24) return `${hours}h`;
  const days = Math.round(ms / DAY);
  return `${days}d`;
}

export function canUndoFor(snapshot: ReviewUndoSnapshot | null, scope: 'plan' | 'deck', ownerId: string): boolean {
  return Boolean(snapshot && snapshot.scope === scope && snapshot.ownerId === ownerId);
}
