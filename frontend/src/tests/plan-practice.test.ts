import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNewFsrsState } from '../lib/site/fsrs';
import { copyProgress, finishPractice, generatePassage, normalizeCopy, passagePages, planPath,
  practiceWords, scanPassage, sessionWords, studiedIds, validTargets } from '../lib/site/planPractice';
import type { LearningPlan } from '../lib/site/types';

const today = '2026-06-02';
const now = new Date(today + 'T12:00:00').getTime();
const settings = { signal: new AbortController().signal, csrfToken: null, maxRetries: 0, onUpdate: () => {} };

function plan(): LearningPlan {
  return {
    id: 'A+B', name: 'Plan', dailyCount: 2, lockedDay: null, studiedTodayIds: [], favorite: false, createdAt: now,
    articleCopyDraft: '', articleCopyDone: false, storyModeStage: 0, storyModeDone: false,
    words: ['City', 'train', 'light rail'].map((word) => ({
      id: word, word, meaning: word, phonetic: '', example: '', fsrs: createNewFsrsState(word, now),
    })),
  };
}

describe('learning plans', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('routes the exact plan through details, cards, copying and stories', () => {
    expect(planPath('A+B')).toBe('/vocabulary/plans/A%2BB');
    expect(planPath('A+B', 'cards')).toBe('/vocabulary/flashcard/doing?planId=A%2BB');
    expect(planPath('A+B', 'article')).toBe('/vocabulary/plans/A%2BB/article-copy');
    expect(planPath('A+B', 'story')).toBe('/vocabulary/plans/A%2BB/story');
  });

  it('prioritizes due words and applies only the current day’s quota', () => {
    const item = plan();
    item.words[2]!.fsrs.state = 2;
    item.lockedDay = today;
    item.studiedTodayIds = ['City', 'City', 'deleted'];
    expect(studiedIds(item, today).size).toBe(1);
    expect(sessionWords(item, today, now).map((entry) => entry.word)).toEqual(['light rail']);
    expect(sessionWords(item, '2026-06-03', now).map((entry) => entry.word)).toEqual(['light rail', 'City']);
    item.studiedTodayIds.push('train');
    expect(practiceWords(item, today).map((entry) => entry.word)).toEqual(['City', 'train']);
  });

  it('normalizes punctuation while keeping the original length threshold and reporting accuracy', () => {
    const text = normalizeCopy('“Hi” — A…');
    expect(copyProgress(text, '"Hi" - A...')).toMatchObject({ complete: true, accuracy: 100 });
    expect(copyProgress('abcd', 'Abcd')).toMatchObject({ complete: true, accuracy: 75 });
    expect(copyProgress('abc', 'a')).toMatchObject({ complete: false });
    expect(copyProgress('', '')).toMatchObject({ complete: false });
  });

  it('parses imported bilingual pills, multiword phrases and punctuation across pages', () => {
    const result = scanPassage('[[City|城市]] and Light Rail. More city, C++ and trains.', ['city', 'light rail', 'train', 'C++'], true);
    expect(result.found).toEqual(['city', 'light rail', 'c++']);
    expect(result.missing).toEqual(['train']);
    expect(result.meanings.get('city')).toBe('城市');
    const pages = passagePages(result.segments, 10);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat().map((segment) => segment.text).join('')).toBe(result.text);
    for (const segment of pages.flat()) expect(result.text.slice(segment.start, segment.end)).toBe(segment.text);
  });

  it('settles the original target set only once and preserves unrelated progress', () => {
    const item = plan();
    item.articleReviewDays = 5;
    finishPractice(item, 'article', ['city', 'light rail'], today, now);
    finishPractice(item, 'article', ['city', 'light rail'], today, now);
    expect(item.studiedTodayIds).toEqual(['City', 'light rail']);
    expect(item.words[0]!.fsrs).toMatchObject({ state: 2, reps: 1, dueAt: new Date('2026-06-07T00:00:00').getTime() });
    expect(item.words[1]!.fsrs.reps).toBe(0);
    expect(item.articleCopyDone).toBe(true);
    expect(item.storyModeDone).toBe(false);
  });

  it('rejects empty, oversized and overlong target sets before submitting', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(validTargets([])).toBe(false);
    expect(validTargets(['词'.repeat(167)])).toBe(false);
    expect(validTargets(['a'.repeat(500)])).toBe(true);
    const result = await generatePassage('story', 'Study', Array(501).fill('word'), settings);
    expect(result.ok).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports omitted words without accepting a replacement and preserves valid article translation', async () => {
    const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
      prompt: 'City trip', passage: 'We took the Train.', explanation: '我们坐火车。',
    }));
    vi.stubGlobal('fetch', request);
    const bad = await generatePassage('story', 'Study', ['train', 'city'], settings);
    expect(bad.ok).toBe(false);
    expect(bad.missing).toEqual(['city']);
    const good = await generatePassage('article', 'Study', ['train'], settings);
    expect(good.data?.translation).toBe('我们坐火车。');
    expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toEqual({
      skill: 'article', topic: 'Study', config: { words: ['train'] },
    });
  });
});
