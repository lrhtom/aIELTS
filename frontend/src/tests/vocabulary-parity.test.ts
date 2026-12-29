import { describe, expect, it, vi, afterEach } from 'vitest';
import { createInitialExtendedState, VOCAB_BOOKS } from '../lib/site/seed';
import { createDeckSession, deckQuota, reviewCard, undoCard } from '../lib/site/vocabSessions';
import { favoriteFirst, includesWord, makeCards, parseCardBatch, selectWords, sortedWords,
  toggleFavorite, transferWords } from '../lib/site/vocabulary';
import { finishPractice, openMaterial, rateWord, sessionWords, undoWord } from '../lib/site/planPractice';

const day = '2026-08-01';
const tomorrow = '2026-08-02';
const now = new Date(day + 'T23:50:00').getTime();
afterEach(() => vi.useRealTimers());

describe('daily custom cards', () => {
  it('counts a reviewed card only once, blocks stale attempts and keeps free practice unscheduled', () => {
    vi.useFakeTimers().setSystemTime(now);
    const deck = createInitialExtendedState(now).customDecks[0]!;
    deck.dailyCount = 1;
    const session = createDeckSession(deck, false);
    const stale = createDeckSession(deck, false);
    stale.queue[0]!.id = deck.cards[1]!.id;
    expect(reviewCard(session, deck, 3)).toBe(true);
    expect(reviewCard(stale, deck, 3)).toBe(false);
    expect(deckQuota(deck).left).toBe(0);
    expect(createDeckSession(deck, false).queue).toEqual([]);
    const free = createDeckSession(deck, false, true);
    const before = structuredClone(deck);
    expect(reviewCard(free, deck, 1)).toBe(true);
    expect(undoCard(free, deck)).toBe(true);
    expect(deck).toEqual(before);
    expect(deckQuota(deck, now + 600000).left).toBe(1);
    expect(undoCard(session, deck)).toBe(true);
    expect(deckQuota(deck).left).toBe(1);
  });

  it('orders overdue cards stably, admits the five-minute card only on time and respects midnight', () => {
    const deck = createInitialExtendedState(now).customDecks[0]!;
    deck.cards = makeCards(parseCardBatch('later\nyesterday\noldest\nmidnight\ntied'));
    deck.cards.forEach(({ fsrs }, i) => {
      fsrs.state = 2;
      fsrs.dueAt = now + [300000, -1, -2, 600000, -1][i]!;
    });
    const list = (time: number) => createDeckSession(deck, true, false, time).queue.map(({ id }) =>
      deck.cards.find((card) => card.id === id)!.front);
    expect(list(now)).toEqual(['oldest', 'yesterday', 'tied']);
    expect(list(now + 300000)).toEqual(['oldest', 'yesterday', 'tied', 'later']);
    expect(list(now + 600000).at(-1)).toBe('midnight');
  });

  it('supports six separators, standalone fronts, de-duplication within a batch and a hard 300-card limit', () => {
    const input = ' A - B\nA | B\n C\tD \nE:F\nG：H\nI — J\nplain\n\n:invalid';
    const batch = parseCardBatch(input);
    expect(batch.skipped).toBe(2);
    expect(batch.pairs.map((row) => row.back)).toEqual(['B', 'D', 'F', 'H', 'J', '']);
    const text = Array.from({ length: 300 }, (_, i) => String(i)).join('\n');
    expect(makeCards(parseCardBatch(text + '\n0'))).toHaveLength(300);
    expect(makeCards(parseCardBatch(text + '\n300'))).toHaveLength(0);
    expect(makeCards(batch)[0]!.id).not.toBe(makeCards(batch)[0]!.id);
  });
});

describe('vocabulary collections', () => {
  it('preserves favorite order across reload and does not reorder the underlying collections', () => {
    const items = [1, 2, 3].map((createdAt) => ({ createdAt, favorite: false }));
    vi.useFakeTimers().setSystemTime(now);
    toggleFavorite(items[1]!);
    vi.setSystemTime(now + 1);
    toggleFavorite(items[0]!);
    expect(favoriteFirst(structuredClone(items)).map((i) => i.createdAt)).toEqual([1, 2, 3]);
    toggleFavorite(items[0]!);
    expect(favoriteFirst(items).map((i) => i.createdAt)).toEqual([2, 3, 1]);
    const words = createInitialExtendedState().plans[0]!.words;
    words[1]!.fsrs.state = 2;
    expect(sortedWords(words, 'mastery', true, [words[1]!.id, words[2]!.id])[0]).toBe(words[2]);
    expect(sortedWords(words, 'mastery', true)[0]).toBe(words[1]);
    expect(sortedWords(words, 'word', false).reverse()).toEqual(sortedWords(words, 'word', true));
  });

  it('imports exact ranges and selections, preserving destinations and checking existing words per notebook', () => {
    const state = createInitialExtendedState();
    const book = state.notebooks[0]!;
    const plan = state.plans[0]!;
    plan.words = [];
    book.entries = [];
    const source = Array.from({ length: 42 }, (_, i) => ({ ...VOCAB_BOOKS[0]!.words[0]!, word: 'Word' + (i + 1) }));
    const range = selectWords(source, 'range', 2, 5, []);
    expect(transferWords(range, book, true)).toHaveLength(4);
    expect(includesWord(book.entries, '  WORD2 ')).toBe(true);
    expect(transferWords([{ ...source[1]!, word: ' word2 ' }], book, true)).toHaveLength(0);
    expect(transferWords(range, { ...book, entries: [] }, true)).toHaveLength(4);
    const selected = selectWords(source, 'checked', 0, 0, [source[41]!, source[0]!]);
    expect(transferWords(selected, plan, true).map((row) => row.term)).toEqual(['Word1', 'Word42']);
    expect(transferWords(book.entries, plan, true)).toHaveLength(4);
    expect(transferWords(range, plan, true)).toHaveLength(0);
    expect(selectWords(source, 'range', 2, 43, [])).toEqual([]);
  });
});

describe('plan progression', () => {
  it('requires consecutive spelling answers, rejects stale ratings and restores progress on undo', () => {
    const plan = createInitialExtendedState(now).plans[0]!;
    plan.dailyCount = 1;
    plan.studyMode = 'spelling';
    const word = plan.words[0]!;
    const answer = (rating: 1 | 3) => rateWord(plan, word.id, word.fsrs.version, rating, day, false, now)!;
    const first = answer(3);
    expect(plan.studiedTodayIds).toEqual([]);
    expect(rateWord(plan, word.id, first.previous.version, 3, day, false, now)).toBeNull();
    answer(1);
    answer(3);
    expect(plan.studiedTodayIds).toEqual([]);
    const last = answer(3);
    expect(plan.studiedTodayIds).toEqual([word.id]);
    expect(undoWord(plan, first, day)).toBe(false);
    expect(undoWord(plan, last, day)).toBe(true);
    expect(word.progress?.correct).toBe(1);
    plan.studyMode = 'flashcard';
    answer(3);
    expect(plan.studiedTodayIds).toEqual([word.id]);
  });

  it('keeps copying separate from spelling, article intervals and next-day review', () => {
    const plan = createInitialExtendedState(now).plans[0]!;
    plan.dailyCount = 1;
    plan.studyMode = 'spelling';
    plan.copyRepetitions = 2;
    plan.copyReviewDays = 1;
    const word = plan.words[0]!;
    const answer = () => rateWord(plan, word.id, word.fsrs.version, 3, day, false, now);
    answer();
    plan.studyMode = 'copy';
    answer();
    expect(plan.studiedTodayIds).toEqual([]);
    answer();
    expect(word.fsrs.dueAt).toBe(now + 600000);
    expect(sessionWords(plan, tomorrow, now + 600000)[0]).toBe(word);
  });

  it.each(['article', 'story'] as const)('restores %s by date and prevents replay from advancing twice', (mode) => {
    const plan = createInitialExtendedState(now).plans[0]!;
    const word = plan.words[0]!.word;
    openMaterial(plan, mode, day, day);
    plan.articleText = plan.storyText = word;
    plan.articleTargets = plan.storyTargets = [word];
    plan.articleCopyDraft = 'draft';
    plan.storyClicked = [word];
    openMaterial(plan, mode, tomorrow, tomorrow);
    expect(mode === 'article' ? plan.articleText : plan.storyText).toBe('');
    openMaterial(plan, mode, day, tomorrow);
    expect(mode === 'article' ? plan.articleCopyDraft : plan.storyClicked?.[0]).toBe(mode === 'article' ? 'draft' : word);
    finishPractice(plan, mode, [word.toLowerCase()], tomorrow, now + 600000);
    openMaterial(plan, mode, tomorrow, tomorrow);
    openMaterial(plan, mode, day, tomorrow);
    finishPractice(plan, mode, [word.toLowerCase()], tomorrow, now + 600000);
    expect(plan.words[0]!.fsrs.reps).toBe(1);
  });
});
