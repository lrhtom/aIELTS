import { describe, expect, it } from 'vitest';
import { countCopies, rateWord, spellingOutcome, undoWord } from '../lib/site/planPractice';
import { createInitialExtendedState } from '../lib/site/seed';
import { matchesMeaning, matchesWord } from '../lib/components/site/VocabReadAloud';

describe('plan word exercises', () => {
  it('counts complete words and phrases, without accepting substrings or regular expression syntax', () => {
    expect(countCopies('forest ForeST\nforest forests reforest', 'forest')).toBe(3);
    expect(countCopies('A lot of\na  lot of a lot', 'a lot of')).toBe(2);
    expect(countCopies('c++ c++ cat', 'c++')).toBe(2);
    expect(countCopies('cat', '')).toBe(0);
  });

  it('requires an exact assisted spelling but keeps its rating as a miss', () => {
    expect(spellingOutcome('   ', 'forest', true)).toBe('idle');
    expect(spellingOutcome('forests', 'forest', true)).toBe('retry');
    expect(spellingOutcome('Forest', 'forest', true)).toBe('bad');
    expect(spellingOutcome('forests', 'forest', false)).toBe('bad');
    expect(spellingOutcome(' Forest ', 'forest', false)).toBe('ok');
  });

  it('schedules once after the whole batch, rejects stale or invalid attempts and preserves plan settings', () => {
    const now = new Date(2026, 11, 1, 9).getTime();
    const plan = createInitialExtendedState(now).plans[0]!;
    plan.studyMode = 'copy';
    plan.copyRepetitions = 3;
    plan.copyReviewDays = 7;
    const word = plan.words[0]!;
    const initial = structuredClone(word.fsrs);
    const day = '2026-12-01';
    const input = [word.word, word.word, word.word].join(' ');
    const submit = (text: string, days: number) => rateWord(plan, word.id, initial.version, 3, day, false, now, {input:text, days});
    expect(submit(word.word, 2)).toBeNull();
    for (const days of [-1, 0.5, NaN, 366]) expect(submit(input, days)).toBeNull();
    expect(word.fsrs).toEqual(initial);
    const snapshot = submit(input, 2)!;
    expect(word.fsrs.reps).toBe(initial.reps + 1);
    expect(word.fsrs.dueAt).toBe(new Date(2026, 11, 3).getTime());
    expect(plan.copyReviewDays).toBe(7);
    expect(submit(input, 2)).toBeNull();
    expect(undoWord(plan, snapshot, day)).toBe(true);
    expect(word.fsrs).toEqual(initial);
  });

  it('matches a phrase in order and accepts an alternate meaning', () => {
    expect(matchesWord('Take a little care', 'take care')).toBe(true);
    expect(matchesWord('care take', 'take care')).toBe(false);
    expect(matchesWord('concatenate', 'cat')).toBe(false);
    expect(matchesWord('forrest', 'forest')).toBe(true);
    expect(matchesMeaning('一片树林', 'n. 森林；树林')).toBe(true);
    expect(matchesMeaning('林', 'n. 森林；树林')).toBe(true);
    expect(matchesMeaning('苹果', 'n. 森林；树林')).toBe(false);
    expect(matchesMeaning('a woodland', 'n. woodland')).toBe(true);
  });
});
