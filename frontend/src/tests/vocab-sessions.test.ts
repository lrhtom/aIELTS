import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNewFsrsState } from '../lib/site/fsrs';
import type { CustomDeck } from '../lib/site/types';
import {
  createDeckSession, gradeWord, loadDeckSession, loadTrainingSession, readEntries,
  reviewCard, saveSession, sessionKey, trainingSession, undoCard,
} from '../lib/site/vocabSessions';

function deck(): CustomDeck {
  return {
    id: 'deck', title: 'Test', dailyCount: 2, createdAt: 1, description: '', favorite: false,
    cards: ['a', 'b', 'c'].map((id) => ({
      id, front: id, back: id.toUpperCase(), hint: '', fsrs: createNewFsrsState(id),
    })),
  };
}

function mockTab() {
  const data = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  return data;
}

afterEach(() => vi.unstubAllGlobals());

describe('vocabulary training', () => {
  const input = 'climate - 气候\non-site: 现场\npeace和平\nday off - 休息日';
  const entries = readEntries(input);

  it('keeps phrases, hyphens and legacy pasted formats', () => {
    expect(entries.map((entry) => entry.word)).toEqual(['climate', 'on-site', 'peace', 'day off']);
    expect(readEntries('no meaning')).toHaveLength(0);
    expect(readEntries('free\twithout charge')).toEqual([{ word: 'free', meaning: 'without charge' }]);
  });

  it('does not double grade or lose distractors on a one-word retry', () => {
    const start = trainingSession('mcq', entries, false)!;
    const first = start.questions[0]!;
    expect(new Set(first.options).size).toBe(4);
    const wrong = gradeWord(start, 'wrong');
    expect(gradeWord(wrong, first.meaning)).toBe(wrong);
    expect(wrong.answers[0]?.ok).toBe(false);
    const retry = trainingSession('mcq', [first], false, start.questions)!;
    expect(retry.questions).toHaveLength(1);
    expect(gradeWord(retry, first.meaning).answers[0]?.ok).toBe(true);
  });

  it('preserves punctuation and first letter, leaving at least one blank', () => {
    const start = trainingSession('complete', entries, false)!;
    const mask = start.questions[1]!.mask!;
    expect(mask.startsWith('o')).toBe(true);
    expect(mask[2]).toBe('-');
    expect(mask).toContain('_');
    expect(gradeWord(start, ' CLIMATE ').answers[0]?.ok).toBe(true);
  });

  it('restores drafts only under their own account and mode', () => {
    const tab = mockTab();
    const key = sessionKey(1, 'words:dictation');
    const session = trainingSession('dictation', entries, false)!;
    session.draft = 'cli';
    expect(saveSession(key, session)).toBe(true);
    expect(loadTrainingSession(key, 'dictation')).toEqual(session);
    expect(loadTrainingSession(key, 'mcq')).toBeNull();
    expect(loadTrainingSession(sessionKey(2, 'words:dictation'), 'dictation')).toBeNull();
    tab.set(key, 'broken');
    expect(loadTrainingSession(key, 'dictation')).toBeNull();
  });
});

describe('custom memory cards', () => {
  it('limits the current attempt, restores it on refresh and never includes old ratings', () => {
    mockTab();
    const cards = deck();
    cards.cards[0]!.fsrs.state = 2;
    cards.cards[0]!.fsrs.dueAt = Date.now() + 5 * 86_400_000;
    const run = createDeckSession(cards, true);
    expect(run.queue.map((item) => item.id)).toEqual(['b', 'c']);
    expect(reviewCard(run, cards, 4)).toBe(true);
    expect(run.ratings[0]?.intervalMs).toBeGreaterThan(0);
    const key = sessionKey('a', 'deck:' + cards.id);
    expect(saveSession(key, run)).toBe(true);
    expect(loadDeckSession(key, cards.id)).toEqual(run);
    expect(loadDeckSession(key, 'another')).toBeNull();
    expect(createDeckSession(cards, false).ratings).toEqual([]);
  });

  it('undoes only this attempt and rejects stale versions or deleted cards', () => {
    const cards = deck();
    const run = createDeckSession(cards, false);
    const before = { ...cards.cards[0]!.fsrs };
    expect(reviewCard(run, cards, 3)).toBe(true);
    expect(undoCard(run, cards)).toBe(true);
    expect(cards.cards[0]!.fsrs).toEqual(before);
    expect(run.ratings).toEqual([]);
    cards.cards[0]!.fsrs.version++;
    expect(reviewCard(run, cards, 1)).toBe(false);
    cards.cards.shift();
    expect(reviewCard(run, cards, 4)).toBe(false);
  });
});
