import { signal } from '@preact/signals-react';
import type { SpeakingSessionRecord } from '../../../site/types';
import { dimensions, oralReport } from './SpeakingSession';

export type SpeakingTurn = SpeakingSessionRecord['turns'][number];
export type VoiceScore = NonNullable<SpeakingTurn['pronunciation']>;
export const voiceKeys = ['accuracy', 'pronunciation', 'fluency', 'completeness'] as const;
export const scoreKeys = [...voiceKeys, ...dimensions];
export type ScoreKey = typeof scoreKeys[number];
export type ScoreRow = Partial<Record<ScoreKey, number>>;

const pending = new WeakSet<SpeakingTurn>();
const revision = signal(0);
let workerAvailable = Promise.resolve();

export function evaluating(turn: SpeakingTurn) {
  revision.value;
  return pending.has(turn);
}

export function validScore(value: VoiceScore | undefined | null): value is VoiceScore {
  return Boolean(value && voiceKeys.every((key) => Number.isFinite(value[key]) && value[key] >= 0 && value[key] <= 100));
}

// The task follows the saved turn across the answer and report pages. No recording
// or pending state is serialized. A failed evaluation never invents a zero score.
export async function scoreRecording(turn: SpeakingTurn, blob: Blob) {
  if (pending.has(turn)) return;
  pending.add(turn);
  revision.value++;
  const transcript = turn.text;
  turn.pronunciation = null;
  // Only one large WASM model should occupy this tab at a time.
  const previous = workerAvailable;
  let release!: () => void;
  workerAvailable = new Promise<void>((resolve) => { release = resolve; });
  try {
    await previous;
    const signal = AbortSignal.timeout(240000);
    const { assessPronunciation } = await import('../../../site/pronunciation');
    const result = await assessPronunciation(blob, transcript, signal);
    signal.throwIfAborted();
    if (turn.text === transcript && validScore(result)) {
      const { accuracy, pronunciation, fluency, completeness } = result;
      turn.pronunciation = { accuracy, pronunciation, fluency, completeness };
    }
  } catch {
    // Leave the text and explicit unavailable state intact.
  } finally {
    release();
    pending.delete(turn);
    revision.value++;
  }
}

export function rowFor(turn: SpeakingTurn): ScoreRow {
  const row: ScoreRow = {};
  const audio = turn.pronunciation;
  if (validScore(audio)) {
    for (const key of voiceKeys) row[key] = Math.round(audio[key] * 18 / 100) / 2;
  }
  const report = oralReport(turn.feedback ?? '');
  if (report.band !== null) dimensions.forEach((key, index) => { row[key] = report.scores[index]; });
  return row;
}

export function average(values: (number | undefined)[]) {
  const numbers = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  if (!numbers.length) return;
  return Math.round(numbers.reduce((sum, value) => sum + value, 0) * 2 / numbers.length) / 2;
}

export function summaryScores(turns: SpeakingTurn[], feedback = '') {
  const rows = turns.map(rowFor);
  const summary: ScoreRow = {};
  for (const key of scoreKeys) summary[key] = average(rows.map((row) => row[key]));
  const full = oralReport(feedback);
  if (full.band !== null) dimensions.forEach((key, i) => { summary[key] = full.scores[i]; });
  return summary;
}

export function displayBand(value: number | undefined) {
  return value === undefined ? '—' : value.toFixed(1);
}
