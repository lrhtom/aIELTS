import { describe, expect, it } from 'vitest';
import { copyPractice, normalizePractice, practiceId, practiceParts, practicePath, resetPractice, writingPath } from '../lib/site/bank';
import { loadBook, loadTopics, selectPrompts } from '../lib/site/catalog';
import { createInitialExtendedState, STORE_PRODUCTS } from '../lib/site/seed';
import { importTutorLibrary } from '../lib/site/storage';
import { blankStudy } from '../lib/views/teacher/study';
import { papers, startPaper } from '../lib/site/papers';
import type { ListeningQuestion, ReadingSubQuestion } from '../lib/site/types';
import { sitePage } from '../lib/site/navigation';

describe('legacy question bank', () => {
  it('recognizes direct links to mock attempts and their reports', () => {
    for (const path of ['/mock/abc', '/mock/abc/doing', '/mock/abc/result']) {
      expect(sitePage(path)).toBe('mock');
    }
  });

  it('retains old answers without submitting unrelated passages', () => {
    const state = createInitialExtendedState();
    state.readingSubmitted = true;
    const [first, second] = state.readingPassages;
    state.readingAnswers[first!.questions[0]!.id] = 'answer';
    normalizePractice(state);
    normalizePractice(state);
    expect(first!.submitted).toBe(true);
    expect(second!.submitted).toBe(false);
    expect(practiceParts(state.readingPassages, { bankId: 'missing' })).toEqual([]);
    expect(practiceParts(state.readingPassages, { mode: 'single', type: 'matching_features' })).toEqual([second]);
  });

  it('keeps section numbers separate from record identity and isolates retries', () => {
    const state = createInitialExtendedState();
    const original = state.listeningSections[0]!;
    original.submitted = true;
    const copy = copyPractice(original);
    state.listeningSections.unshift(copy);
    expect(copy.number).toBe(original.number);
    expect(copy.questions[0]!.id).not.toBe(original.questions[0]!.id);
    expect(practiceParts(state.listeningSections, { bankId: practiceId(copy) })).toEqual([copy]);
    expect(practiceParts(state.listeningSections, { mode: 'full' })).toHaveLength(4);
    state.listeningAnswers[original.questions[0]!.id] = 'first';
    state.listeningAnswers[copy.questions[0]!.id] = 'second';
    resetPractice(copy, state);
    expect(state.listeningAnswers).toEqual({ [original.questions[0]!.id]: 'first' });
    expect(original.submitted).toBe(true);
    expect(copy.submitted).toBe(false);
  });

  it('retains the bank id when switching between editor and review', () => {
    const draft = createInitialExtendedState().writingDrafts[0]!;
    draft.id = 'a+b';
    draft.feedback = 'review';
    expect(writingPath(draft)).toBe('/writing/correction?bankId=a%2Bb');
    expect(writingPath(draft, true)).toContain('/writing/chart/doing?bankId=a%2Bb&type=');
    expect(practicePath('/reading/result', { bankId: 'a+b' })).toBe('/reading/result?bankId=a%2Bb');
  });

  it('does not reimport deleted words or overwrite edited tutor notes', () => {
    const site = createInitialExtendedState();
    const study = blankStudy();
    site.notebooks = [];
    site.markdownNotes = [];
    study.words.push({ term: 'sample', meaning: 'example' });
    study.notes.push('note');
    importTutorLibrary(site, study, 'Notebook');
    expect(site.notebooks[0]!.entries[0]!.word).toBe('sample');
    expect(site.notebooks[0]!.isPublic).toBe(false);
    site.notebooks[0]!.entries = [];
    site.markdownNotes[0]!.content = 'edited';
    study.notes.unshift('new');
    importTutorLibrary(site, study, 'Notebook');
    expect(site.notebooks[0]!.entries).toHaveLength(0);
    expect(site.markdownNotes.map((note) => note.content)).toEqual(['new', 'edited']);
  });
});

describe('migrated catalog', () => {
  it('creates separate copies of both full tests without modifying the templates', () => {
    const site = createInitialExtendedState();
    for (const skill of ['reading', 'listening'] as const) {
      const first = startPaper(site, skill).split('=')[1]!;
      const second = startPaper(site, skill).split('=')[1]!;
      const parts = skill === 'reading' ? site.readingPassages : site.listeningSections;
      const groups = [first, second].map((id) => parts.filter((p) => p.paperId === id));
      const ids = new Set<string>();
      for (const group of groups) {
        expect(group).toHaveLength(papers[skill].parts.length);
        const questions = group.flatMap<ReadingSubQuestion | ListeningQuestion>((p) => p.questions);
        expect(questions.map((q) => q.number)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
        for (const q of questions) {
          expect(q.answer).toBeTruthy();
          if (q.options) expect(q.options).toContain(q.answer);
          ids.add(q.id);
        }
      }
      expect(ids.size).toBe(80);
      expect(papers[skill].parts[0]!.paperId).toBeUndefined();
    }
  });

  it('retains book membership and original store pricing', async () => {
    const words = await loadBook();
    expect(new Set(words.map((word) => word.word.toLowerCase())).size).toBe(3629);
    expect(words.every((word) => word.meaningZh.trim())).toBe(true);
    expect(STORE_PRODUCTS.map((p) => p.priceAmount)).toEqual([1, 9, 85, 800, 10000, 50000]);
  });

  it('pairs each Part 2 cue with the corresponding Part 3 questions', async () => {
    const topics = await loadTopics();
    expect(topics).toHaveLength(328);
    for (const cue of topics.filter((t) => t.part === 2)) {
      const prompts = selectPrompts(topics, 'full', cue.id);
      expect(prompts.some((q) => q.includes(cue.cue))).toBe(true);
      const followUp = topics.filter((t) => t.part === 3 && t.title === cue.title);
      expect(followUp.some((t) => prompts.includes('Part 3 · ' + t.questions[0]))).toBe(true);
    }
  });
});
