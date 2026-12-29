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

// Preserve the legacy FSRS-4.5 weights and UTC calendar-day boundaries.
const initialStability = [0.4072, 1.1829, 3.1262, 15.4722];
const clampDifficulty = (d: number) => Math.max(1, Math.min(10, d));
const initialDifficulty = (rating: Rating) => clampDifficulty(8.2102 - Math.exp(0.5316 * (rating - 1)));

function intervalDays(value: number) {
  // Python's round resolves exact half-day ties to the nearest even day.
  const floor = Math.floor(value);
  return Math.max(1, value - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(value));
}

export function scheduleLocalFsrs(current: FSRSCardState, rating: Rating, now = Date.now()): FSRSCardState {
  const s = Math.max(0, current.stability);
  const d = current.difficulty > 0 ? current.difficulty : initialDifficulty(3);
  let state = current.state;
  let lapses = current.lapses;
  let stability = initialStability[rating - 1]!;
  let difficulty = clampDifficulty(0.0589 * initialDifficulty(4) + (1 - 0.0589) * (d - 1.0651 * (rating - 3)));
  if (state === 0) {
    difficulty = initialDifficulty(rating);
    state = rating === 4 ? 2 : 1;
  } else if (state === 1 || state === 3) {
    if (rating !== 1) stability = Math.max(0.1, (s || stability) * Math.exp(0.51 * (rating - 3)));
    if (rating === 4) state = 2;
  } else {
    const elapsed = current.lastReviewAt == null ? 0 : Math.max(0, Math.floor(now / DAY) - Math.floor(current.lastReviewAt / DAY));
    const recall = s > 0 ? (1 + (0.9 ** -2 - 1) * elapsed / s) ** -0.5 : 0;
    if (rating === 1) {
      stability = Math.max(0.1, 1.9741 * d ** -0.1 * ((s + 1) ** 0.2975 - 1) * Math.exp((1 - recall) * 0.2414));
      state = 3;
      lapses++;
    } else {
      const base = Math.max(0.1, s);
      const factor = rating === 2 ? 0.2047 : rating === 4 ? 2.9898 : 1;
      const gain = Math.exp(1.433) * (11 - d) * base ** -0.1544 * Math.expm1((1 - recall) * 1.007) * factor;
      stability = Math.max(0.1, base * (1 + gain));
    }
  }
  const days = state === 2 ? intervalDays(stability) : 1;
  const dueAt = current.state === 2 && rating === 1 ? now + 5 * MINUTE : nextUtcMidnight(now) + (days - 1) * DAY;
  return { ...current, state, lapses, reps: current.reps + 1, lastReviewAt: now, dueAt,
    version: current.version + 1, stability: Number(stability.toFixed(4)), difficulty: Number(difficulty.toFixed(4)) };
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
