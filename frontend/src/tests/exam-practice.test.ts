import { describe, expect, it } from 'vitest';
import { copyPaper, practiceParts, resetPractice } from '../lib/site/bank';
import { elapsedTime, estimatedBand, locateSource, matchesAnswer, samplePractice } from '../lib/site/examReview';
import { listeningTypes, parsePaper, readingGroups, validWordRange } from '../lib/site/paperWorkflow';
import { papers } from '../lib/site/papers';
import { createInitialExtendedState } from '../lib/site/seed';

describe('Reading and listening practice', () => {
  it('creates isolated complete papers and resets only the current attempt', () => {
    const state = createInitialExtendedState();
    state.readingConfig.mode = 'full';
    state.listeningConfig.mode = 'full';
    for (const skill of ['reading', 'listening'] as const) {
      const path = samplePractice(state, skill)!;
      const bankId = path.split('=')[1]!;
      const parts = skill === 'reading' ? practiceParts(state.readingPassages, { bankId })
        : practiceParts(state.listeningSections, { bankId });
      expect(parts.reduce((sum, part) => sum + part.questions.length, 0)).toBe(40);
      const original = parts[0]!;
      original.elapsedSeconds = 60;
      original.submitted = true;
      const copy = copyPaper<typeof original>(parts);
      expect(copy[0]!.paperId).not.toBe(bankId);
      expect(copy[0]!.paperId).toBe(copy[1]!.paperId);
      expect(copy[0]!.questions[0]!.id).not.toBe(original.questions[0]!.id);
      expect(copy[0]!.elapsedSeconds).toBeUndefined();
      expect(copy[0]!.submitted).toBe(false);
      expect(original.elapsedSeconds).toBe(60);
      expect(original.submitted).toBe(true);
      resetPractice(original, state);
      expect(original.elapsedSeconds).toBeUndefined();
    }
  });

  it('keeps selected section and passage positions and numbers', () => {
    const state = createInitialExtendedState();
    Object.assign(state.readingConfig, { mode: 'full', fullScope: 'single', passageNum: 3 });
    Object.assign(state.listeningConfig, { mode: 'full', fullScope: 'single', sectionNum: 2 });
    samplePractice(state, 'reading');
    samplePractice(state, 'listening');
    expect(state.readingPassages[0]!.questions[0]!.number).toBe(27);
    expect(state.listeningSections[0]!.number).toBe(2);
    expect(state.listeningSections[0]!.questions[0]!.number).toBe(11);
  });

  it('has local practice for each selectable question type', () => {
    const state = createInitialExtendedState();
    for (const type of Object.values(readingGroups).flat()) {
      state.readingConfig.questionType = type;
      expect(samplePractice(state, 'reading')).toBeTruthy();
      expect([...new Set(state.readingPassages[0]!.questions.map((q) => q.type))]).toEqual([type]);
    }
    for (const type of listeningTypes) {
      state.listeningConfig.practiceType = type;
      expect(samplePractice(state, 'listening')).toBeTruthy();
      expect([...new Set(state.listeningSections[0]!.questions.map((q) => q.type))]).toEqual([type]);
    }
  });

  it('validates Workflow scope, types, word ranges, and replaces supplied identities', () => {
    const { readingConfig, listeningConfig } = createInitialExtendedState();
    expect(validWordRange({ ...readingConfig, wordCountMax: 4 })).toBe(true);
    expect(validWordRange({ ...listeningConfig, wordCountMax: 4 })).toBe(false);
    expect(validWordRange({ ...readingConfig, wordCountMin: 3, wordCountMax: 2 })).toBe(false);
    expect(parsePaper(papers.reading, readingConfig)).toBeNull();
    const reading = { ...readingConfig, mode: 'full' as const };
    const parsed = parsePaper(papers.reading, reading)!;
    expect(parsed).toHaveLength(3);
    expect(parsed[0]!.questions[0]!.id).not.toBe(papers.reading.parts[0]!.questions[0]!.id);
    expect(parsePaper(papers.listening, { ...listeningConfig, mode: 'full' })).toHaveLength(4);
    const truncated = structuredClone(papers.reading);
    truncated.parts[1]!.questions.pop();
    expect(parsePaper(truncated, reading)).toBeNull();
    expect(parsePaper({ parts: [papers.listening.parts[0]] }, readingConfig)).toBeNull();
  });

  it('preserves custom paper settings and rejects the wrong question mix', () => {
    const { readingConfig } = createInitialExtendedState();
    const config = {
      ...readingConfig, mode: 'full' as const, fullScope: 'single' as const,
      customName: 'Paper 1', customVocab: 'orbit - path',
    };
    const input = { parts: [papers.reading.parts[0]] };
    const reading = parsePaper<typeof config>(input, { ...config, questionTypes: ['true_false', 'note_completion'] });
    expect(reading?.[0]?.customName).toBe(config.customName);
    expect(reading?.[0]?.targetVocab).toBe(config.customVocab);
    expect(parsePaper<typeof config>(input, { ...config, questionTypes: ['multiple_choice'] })).toBeNull();
  });

  it('only estimates bands for complete papers and supports older full tests', () => {
    expect(estimatedBand('reading', 32, 40)).toBe(7);
    expect(estimatedBand('listening', 32, 40)).toBe(7.5);
    expect(estimatedBand('reading', 30, 39)).toBe(7);
    expect(estimatedBand('listening', 10, 10)).toBeNull();
    expect(elapsedTime(3612)).toBe('01:00:12');
  });

  it('handles choice labels, alternative responses and literal evidence', () => {
    const q = { id: 'item', type: 'multiple_choice' as const, prompt: 'Choose', answer: 'A', options: ['A. Oak', 'B. Pine'] };
    expect(matchesAnswer(q, 'A. Oak')).toBe(true);
    expect(matchesAnswer(q, 'B. Pine')).toBe(false);
    expect(matchesAnswer({ ...q, type: 'short_answer', options: undefined, answer: 'colour/color' }, 'Color')).toBe(true);
    expect(locateSource({ ...q, expected: q.answer, evidence: 'tree [a]' }, [{ key: 'B', text: 'Tree [A]' }]))
      .toEqual({ key: 'B', text: 'tree [a]' });
  });
});
